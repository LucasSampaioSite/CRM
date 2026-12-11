const db = require('../../db/connection');
const domain = require('../../config/domain');
const { nowLocal } = require('../../core/dates');
const { periodClause } = require('../../core/period');
const demoValidity = require('../demos/validity');

// Campos editáveis diretamente na tabela leads
const COLUMNS = [
  'business_name', 'niche_id', 'city', 'whatsapp', 'instagram', 'email', 'source', 'source_detail',
  'has_site', 'site_url', 'proposed_value_cents', 'status', 'notes',
  'folder_path', 'site_type', 'repo_url', 'thumbnail_path', 'learnings', 'learnings_required', 'archived',
  'drive_path', 'drive_saved_at', 'address',
];

// Data do último contato, calculada a partir do histórico
const contactStatusList = domain.contactStatuses.map((s) => `'${s}'`).join(',');
const contactEventList = domain.contactEventTypes.map((t) => `'${t}'`).join(',');
const LAST_CONTACT_SQL = `(
  SELECT MAX(e.occurred_at) FROM lead_events e
  WHERE e.lead_id = l.id AND (
    e.type IN (${contactEventList})
    OR (e.type = 'status_change' AND e.from_status IS NOT NULL AND e.to_status IN (${contactStatusList}))
  )
)`;

// Data em que entrou no status atual
const STATUS_SINCE_SQL = `(
  SELECT MAX(e.occurred_at) FROM lead_events e
  WHERE e.lead_id = l.id AND e.type = 'status_change' AND e.to_status = l.status
)`;

// Fim do suporte: conta a partir da ENTREGA (deals.delivered_at) + dias de suporte.
// Sem entrega marcada: usa a data de conclusão; se nem isso, NULL (suporte não começou).
// Usado também em deals/index.js.
const SUPPORT_UNTIL_SQL = (a) => `date(COALESCE(${a}.delivered_at, ${a}.completed_at), '+' || ${a}.support_days || ' days')`;

// Inclui resumo do fechamento e da recusa ativa (para listas e kanban)
const SELECT = `
  SELECT l.*, n.name AS niche_name,
    ${LAST_CONTACT_SQL} AS last_contact_at,
    ${STATUS_SINCE_SQL} AS status_since,
    d.final_value_cents, d.closed_at, d.payment_status,
    ${SUPPORT_UNTIL_SQL('d')} AS support_until,
    r.reason AS refusal_reason, r.stage AS refusal_stage, r.recontact_date,
    (SELECT COUNT(*) FROM refusals rr WHERE rr.lead_id = l.id) AS refusal_count,
    dm.id AS demo_id, dm.url AS demo_url, dm.status AS demo_status,
    dm.validity_days AS demo_validity_days,
    ${demoValidity.startSql('dm')} AS demo_link_sent_at,
    ${demoValidity.expiresSql('dm')} AS demo_expires_at,
    (SELECT t.name FROM messages_sent ms JOIN message_templates t ON t.id = ms.template_id
      WHERE ms.lead_id = l.id ORDER BY ms.sent_at, ms.id LIMIT 1) AS first_template_name,
    (SELECT COUNT(*) FROM messages_sent ms WHERE ms.lead_id = l.id) AS messages_count
  FROM leads l
  LEFT JOIN niches n ON n.id = l.niche_id
  LEFT JOIN deals d ON d.lead_id = l.id
  LEFT JOIN refusals r ON r.id = (
    SELECT id FROM refusals WHERE lead_id = l.id AND active = 1 ORDER BY id DESC LIMIT 1
  )
  LEFT JOIN demos dm ON dm.id = (
    SELECT id FROM demos WHERE lead_id = l.id ORDER BY published_at DESC, id DESC LIMIT 1
  )
`;

function buildWhere(f = {}) {
  const where = [];
  const params = [];
  if (!f.includeArchived) where.push('l.archived = 0');
  if (f.status) {
    const list = String(f.status).split(',').filter((s) => domain.statusKeys.includes(s));
    if (list.length) { where.push(`l.status IN (${list.map(() => '?').join(',')})`); params.push(...list); }
  }
  if (f.niche_id) { where.push('l.niche_id = ?'); params.push(Number(f.niche_id)); }
  if (f.city) { where.push('l.city = ? COLLATE NOCASE'); params.push(f.city); }
  if (f.source) { where.push('l.source = ?'); params.push(f.source); }
  if (f.q) {
    where.push(`(l.business_name LIKE ? OR l.city LIKE ? OR l.instagram LIKE ? OR l.email LIKE ? OR l.whatsapp LIKE ? OR l.notes LIKE ?)`);
    const like = `%${f.q}%`;
    const digits = String(f.q).replace(/\D/g, '');
    params.push(like, like, like, like, digits ? `%${digits}%` : like, like);
  }
  if (f.range) {
    const c = periodClause('l.created_at', f.range);
    if (c.sql) { where.push(c.sql); params.push(...c.params); }
  }
  return { sql: where.length ? `WHERE ${where.join(' AND ')}` : '', params };
}

function list(filters = {}) {
  const w = buildWhere(filters);
  return db.prepare(`${SELECT} ${w.sql} ORDER BY l.updated_at DESC`).all(...w.params);
}

// Contagem por status respeitando os demais filtros (para as abas da lista)
function countByStatus(filters = {}) {
  const w = buildWhere({ ...filters, status: null });
  const rows = db.prepare(`SELECT l.status, COUNT(*) AS n FROM leads l ${w.sql} GROUP BY l.status`).all(...w.params);
  return Object.fromEntries(rows.map((r) => [r.status, r.n]));
}

function get(id) {
  return db.prepare(`${SELECT} WHERE l.id = ?`).get(id);
}

function insert(data) {
  const now = nowLocal();
  const cols = COLUMNS.filter((c) => data[c] !== undefined);
  const info = db.prepare(`
    INSERT INTO leads (${cols.join(', ')}, created_at, updated_at)
    VALUES (${cols.map(() => '?').join(', ')}, ?, ?)
  `).run(...cols.map((c) => data[c]), data.created_at || now, now);
  return info.lastInsertRowid;
}

function update(id, data) {
  const cols = COLUMNS.filter((c) => data[c] !== undefined);
  if (!cols.length) return;
  db.prepare(`
    UPDATE leads SET ${cols.map((c) => `${c} = ?`).join(', ')}, updated_at = ? WHERE id = ?
  `).run(...cols.map((c) => data[c]), nowLocal(), id);
}

function touch(id) {
  db.prepare('UPDATE leads SET updated_at = ? WHERE id = ?').run(nowLocal(), id);
}

function remove(id) {
  return db.prepare('DELETE FROM leads WHERE id = ?').run(id).changes;
}

function distinctCities() {
  return db.prepare(`
    SELECT city FROM leads WHERE city IS NOT NULL AND city <> ''
    GROUP BY city COLLATE NOCASE ORDER BY city COLLATE NOCASE
  `).pluck().all();
}

module.exports = { SUPPORT_UNTIL_SQL, COLUMNS, list, countByStatus, get, insert, update, touch, remove, distinctCities };
