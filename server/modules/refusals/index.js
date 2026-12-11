// Recusas: etapa, motivo e recontato futuro. Histórico 1:N (o cliente pode voltar).
const express = require('express');
const db = require('../../db/connection');
const domain = require('../../config/domain');
const leadsService = require('../leads/service');
const { validate, parseId } = require('../../core/validate');
const { badRequest, notFound } = require('../../core/errors');
const { todayLocal } = require('../../core/dates');
const { resolvePeriod, periodClause } = require('../../core/period');

const keys = (list) => list.map((o) => o.key);

const SPEC = {
  stage: { type: 'enum', values: keys(domain.refusalStages), label: 'Etapa da recusa' },
  reason: { type: 'enum', values: keys(domain.refusalReasons), label: 'Motivo' },
  reason_other: { type: 'string', max: 300, label: 'Outro motivo' },
  recontact_date: { type: 'date', label: 'Data de recontato' },
  refused_at: { type: 'datetime', label: 'Data da recusa' },
};

function checkReason(data, current = {}) {
  const reason = data.reason ?? current.reason;
  if (reason !== 'outro') data.reason_other = null;
  else if (!(data.reason_other ?? current.reason_other)) throw badRequest('Descreva o motivo da recusa');
  return data;
}

const getById = (id) => db.prepare('SELECT * FROM refusals WHERE id = ?').get(id);
const listByLead = (leadId) => db.prepare('SELECT * FROM refusals WHERE lead_id = ? ORDER BY refused_at DESC, id DESC').all(leadId);
const activeOf = (leadId) => db.prepare('SELECT * FROM refusals WHERE lead_id = ? AND active = 1 ORDER BY id DESC LIMIT 1').get(leadId);

leadsService.onStatusChange(({ lead, from, to, body, occurredAt }) => {
  if (to === 'recusado') {
    const data = checkReason(validate(body.refusal || {}, SPEC));
    if (!data.reason) throw badRequest('Informe o motivo da recusa');
    db.prepare('UPDATE refusals SET active = 0 WHERE lead_id = ? AND active = 1').run(lead.id);
    db.prepare(`
      INSERT INTO refusals (lead_id, stage, reason, reason_other, refused_at, recontact_date, active)
      VALUES (?, ?, ?, ?, ?, ?, 1)
    `).run(lead.id, data.stage || domain.refusalStageByStatus[from] || 'antes_demo', data.reason, data.reason_other || null, occurredAt, data.recontact_date || null);
  }
  // Cliente voltou: a recusa fica no histórico e o recontato é marcado como feito
  if (from === 'recusado' && to !== 'recusado') {
    db.prepare(`
      UPDATE refusals SET active = 0, recontacted_at = COALESCE(recontacted_at, ?)
      WHERE lead_id = ? AND active = 1
    `).run(occurredAt, lead.id);
  }
});

const router = express.Router();

// Lista de leads recusados (recusa ativa) com filtros
router.get('/refusals', (req, res) => {
  const where = ["l.status = 'recusado'", 'r.active = 1'];
  const params = [];
  const q = req.query;
  if (q.reason) { where.push('r.reason = ?'); params.push(q.reason); }
  if (q.stage) { where.push('r.stage = ?'); params.push(q.stage); }
  if (q.niche_id) { where.push('l.niche_id = ?'); params.push(Number(q.niche_id)); }
  if (q.q) { where.push('(l.business_name LIKE ? OR l.city LIKE ?)'); params.push(`%${q.q}%`, `%${q.q}%`); }
  const c = periodClause('r.refused_at', resolvePeriod(q));
  if (c.sql) { where.push(c.sql); params.push(...c.params); }

  const rows = db.prepare(`
    SELECT r.*, l.business_name, l.city, l.whatsapp, l.niche_id, n.name AS niche_name,
           l.proposed_value_cents, l.learnings, l.learnings_required, l.archived, l.thumbnail_path
    FROM refusals r
    JOIN leads l ON l.id = r.lead_id
    LEFT JOIN niches n ON n.id = l.niche_id
    WHERE ${where.join(' AND ')}
    ORDER BY r.refused_at DESC
  `).all(...params);
  res.json(rows);
});

router.get('/leads/:id/refusals', (req, res) => res.json(listByLead(parseId(req.params.id))));

router.patch('/refusals/:id', (req, res) => {
  const id = parseId(req.params.id);
  const current = getById(id);
  if (!current) throw notFound('Recusa não encontrada');
  const data = checkReason(validate(req.body, SPEC, { partial: true }), current);
  if ('recontacted' in (req.body || {})) {
    data.recontacted_at = req.body.recontacted ? todayLocal() : null;
  }
  const cols = Object.keys(data);
  if (cols.length) {
    db.prepare(`UPDATE refusals SET ${cols.map((col) => `${col} = ?`).join(', ')} WHERE id = ?`).run(...cols.map((col) => data[col]), id);
  }
  res.json(getById(id));
});

module.exports = { name: 'refusals', mount: '/api', router, activeOf };
