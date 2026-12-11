// Indicadores do funil para o Dashboard: funil com taxa de passagem, conversão por
// nicho/cidade/origem/tipo de site, recusas (motivo, antes/depois da demo, etapa do
// funil), tempos médios (resposta, fechamento, tempo em cada etapa), melhor modelo
// de mensagem e "fecharia de novo".
//
// Regras:
// - Coorte: leads que ENTRARAM no funil no período (created_at). Leads arquivados
//   contam (são histórico real).
// - Um lead "passou" por uma etapa se esteve nela ou em qualquer etapa posterior
//   (pular etapas, ex.: aguardando -> negociação, conta como tendo passado pelas do meio).
// - Conversão = fechados (fechado ou concluído) ÷ contatados.
// - Recusas e tempos usam a data do próprio acontecimento (recusa, saída da etapa).
const db = require('../../db/connection');
const domain = require('../../config/domain');
const { parseLocal } = require('../../core/dates');
const { templateStats } = require('../messages/stats');

const RANK = { nao_contatado: 0, aguardando_resposta: 1, vai_olhar_demo: 2, em_negociacao: 3, fechado: 4, concluido: 4 };
const FUNNEL = [
  { key: 'entrada', label: 'Entraram no funil', rank: 0 },
  { key: 'contatados', label: 'Contatados', rank: 1 },
  { key: 'vai_olhar_demo', label: 'Vão olhar a demo', rank: 2 },
  { key: 'em_negociacao', label: 'Em negociação', rank: 3 },
  { key: 'fechados', label: 'Fechados', rank: 4 },
];
// Etapas com tempo medido (do momento em que entrou até sair)
const TIMED_STAGES = ['nao_contatado', 'aguardando_resposta', 'vai_olhar_demo', 'em_negociacao', 'fechado'];

const inRange = (iso, r) => !!iso && (!r.from || iso >= r.from) && (!r.to || iso <= r.to);
const days = (a, b) => (parseLocal(b) - parseLocal(a)) / 86400000;
const avg = (arr) => (arr.length ? arr.reduce((s, x) => s + x, 0) / arr.length : null);
const statusLabel = (k) => domain.statuses.find((s) => s.key === k)?.label ?? k;

function loadLeads() {
  const leads = db.prepare(`
    SELECT l.id, l.business_name, l.status, l.created_at, l.niche_id, n.name AS niche_name, l.city, l.source, l.site_type,
      d.closed_at, d.final_value_cents
    FROM leads l LEFT JOIN niches n ON n.id = l.niche_id LEFT JOIN deals d ON d.lead_id = l.id
  `).all();
  const events = db.prepare(`
    SELECT lead_id, type, from_status, to_status, occurred_at FROM lead_events
    WHERE type IN ('status_change', 'client_response', 'message_sent') ORDER BY occurred_at, id
  `).all();
  const byId = new Map(leads.map((l) => [l.id, { ...l, statusEvents: [], responses: [], contacts: [] }]));
  const contactStatuses = new Set(domain.contactStatuses);
  for (const e of events) {
    const l = byId.get(e.lead_id);
    if (!l) continue;
    if (e.type === 'status_change') {
      l.statusEvents.push(e);
      if (e.from_status && contactStatuses.has(e.to_status)) l.contacts.push(e.occurred_at);
    } else if (e.type === 'client_response') l.responses.push(e.occurred_at);
    else l.contacts.push(e.occurred_at);
  }
  for (const l of byId.values()) {
    const ranks = [l.status, ...l.statusEvents.map((e) => e.to_status)].map((s) => RANK[s] ?? -1);
    l.reached = Math.max(...ranks);
    l.closed = l.reached >= 4;
    l.firstContact = l.contacts.sort()[0] || null;
  }
  return [...byId.values()];
}

function funnel(cohort) {
  const counts = FUNNEL.map((s) => cohort.filter((l) => l.reached >= s.rank).length);
  return FUNNEL.map((s, i) => ({
    key: s.key, label: s.label, count: counts[i],
    pass_rate: i === 0 ? null : (counts[i - 1] ? counts[i] / counts[i - 1] : null),
  }));
}

// Conversão agrupada por uma dimensão (apenas leads contatados)
function conversionBy(cohort, keyOf, labelOf, refusedIds) {
  const map = new Map();
  for (const l of cohort) {
    if (l.reached < 1 && !refusedIds.has(l.id)) continue;
    const k = keyOf(l) ?? '';
    if (!map.has(k)) map.set(k, { key: k, label: labelOf(l), contacted: 0, closed: 0, refused: 0, revenue_cents: 0 });
    const g = map.get(k);
    g.contacted++;
    if (l.closed) { g.closed++; g.revenue_cents += l.final_value_cents || 0; }
    if (refusedIds.has(l.id)) g.refused++;
  }
  return [...map.values()].map((g) => ({
    ...g,
    rate: g.contacted ? g.closed / g.contacted : null,
    avg_ticket_cents: g.closed ? Math.round(g.revenue_cents / g.closed) : null,
  })).sort((a, b) => b.closed - a.closed || (b.rate ?? 0) - (a.rate ?? 0) || b.contacted - a.contacted);
}

function refusals(range) {
  const rows = db.prepare(`
    SELECT r.lead_id, r.stage, r.reason, r.refused_at, n.name AS niche_name
    FROM refusals r JOIN leads l ON l.id = r.lead_id LEFT JOIN niches n ON n.id = l.niche_id
  `).all().filter((r) => inRange(r.refused_at, range));
  const count = (list, keyOf) => {
    const m = new Map();
    for (const x of list) { const k = keyOf(x); m.set(k, (m.get(k) || 0) + 1); }
    return m;
  };
  const reasons = count(rows, (r) => r.reason || 'outro');
  const stages = count(rows, (r) => r.stage || 'antes_demo');
  const niches = count(rows, (r) => r.niche_name || 'Sem nicho');

  // Etapa do funil de onde o lead saiu para "Recusado"
  const fromRows = db.prepare(`
    SELECT from_status, occurred_at FROM lead_events WHERE type = 'status_change' AND to_status = 'recusado'
  `).all().filter((e) => inRange(e.occurred_at, range));
  const from = count(fromRows, (e) => e.from_status || 'nao_contatado');

  const toList = (m, labelOf) => [...m].map(([key, n]) => ({ key, label: labelOf(key), count: n })).sort((a, b) => b.count - a.count);
  const label = (list) => (k) => domain[list].find((o) => o.key === k)?.label ?? k;
  return {
    total: rows.length,
    by_reason: toList(reasons, label('refusalReasons')),
    by_demo_stage: domain.refusalStages.map((s) => ({ key: s.key, label: s.label, count: stages.get(s.key) || 0 })),
    by_funnel_stage: domain.statuses.filter((s) => RANK[s.key] !== undefined && RANK[s.key] < 4)
      .map((s) => ({ key: s.key, label: s.label, count: from.get(s.key) || 0 })),
    by_niche: toList(niches, (k) => k),
  };
}

function times(leads, range) {
  // Primeiro contato -> primeira resposta; primeiro contato -> fechamento
  const toResponse = [];
  const toClose = [];
  for (const l of leads) {
    if (!l.firstContact || !inRange(l.firstContact, range)) continue;
    const resp = l.responses.find((r) => r >= l.firstContact);
    if (resp) toResponse.push(days(l.firstContact, resp));
    if (l.closed_at && l.closed_at >= l.firstContact) toClose.push(days(l.firstContact, l.closed_at));
  }

  // Tempo em cada etapa: entre entrar no status e a próxima mudança (saídas no período)
  const spent = Object.fromEntries(TIMED_STAGES.map((k) => [k, []]));
  const now = new Date();
  const current = Object.fromEntries(TIMED_STAGES.map((k) => [k, []]));
  for (const l of leads) {
    const ev = l.statusEvents;
    ev.forEach((e, i) => {
      const next = ev[i + 1];
      if (!spent[e.to_status]) return;
      if (next) {
        if (inRange(next.occurred_at, range)) spent[e.to_status].push(Math.max(0, days(e.occurred_at, next.occurred_at)));
      } else if (e.to_status === l.status) {
        current[e.to_status].push(Math.max(0, (now - parseLocal(e.occurred_at)) / 86400000));
      }
    });
  }
  return {
    first_contact_to_response: { avg_days: avg(toResponse), n: toResponse.length },
    first_contact_to_close: { avg_days: avg(toClose), n: toClose.length },
    by_stage: TIMED_STAGES.map((k) => ({
      key: k,
      label: k === 'fechado' ? 'Fechado (até concluir)' : statusLabel(k),
      avg_days: avg(spent[k]), n: spent[k].length,
      current_avg_days: avg(current[k]), current_n: current[k].length,
    })),
  };
}

function bestTemplate(range) {
  const stats = templateStats({ period: range });
  const pick = (id) => {
    if (!id) return null;
    const row = stats.rows.find((r) => r.template_id === id);
    const name = db.prepare('SELECT name FROM message_templates WHERE id = ?').pluck().get(id);
    return { template_id: id, name, close_rate: row.close_rate, closings: row.closings, first_contact_leads: row.first_contact_leads, response_rate: row.response_rate, sends: row.sends };
  };
  return { min_sample: stats.min_sample, by_close: pick(stats.ranking.close.best), by_response: pick(stats.ranking.response.best) };
}

function rehire() {
  const rows = db.prepare(`SELECT would_rehire AS k, COUNT(*) AS n FROM postsale WHERE would_rehire IS NOT NULL GROUP BY would_rehire`).all();
  return domain.rehireOptions.map((o) => ({ key: o.key, label: o.label, count: rows.find((r) => r.k === o.key)?.n || 0 }));
}

function summaryCounts(range) {
  const c = Object.fromEntries(db.prepare('SELECT status, COUNT(*) AS n FROM leads WHERE archived = 0 GROUP BY status').all().map((r) => [r.status, r.n]));
  const sum = (keys) => keys.reduce((s, k) => s + (c[k] || 0), 0);
  const newLeads = db.prepare('SELECT created_at FROM leads').pluck().all().filter((d) => inRange(d, range)).length;
  return {
    open: sum(domain.openStatuses),
    in_progress: c.fechado || 0,
    completed: c.concluido || 0,
    refused: c.recusado || 0,
    new_in_period: newLeads,
  };
}

function dashboard(range) {
  const leads = loadLeads();
  const cohort = leads.filter((l) => inRange(l.created_at, range));
  const refusedIds = new Set(db.prepare('SELECT DISTINCT lead_id FROM refusals').pluck().all());
  const contacted = cohort.filter((l) => l.reached >= 1 || refusedIds.has(l.id));
  const closed = cohort.filter((l) => l.closed);
  const label = (list) => (l, k) => domain[list].find((o) => o.key === k)?.label ?? k;
  const byNiche = conversionBy(cohort, (l) => l.niche_name, (l) => l.niche_name || 'Sem nicho', refusedIds);
  const ref = refusals(range);
  return {
    counts: summaryCounts(range),
    funnel: funnel(cohort),
    conversion: {
      contacted: contacted.length,
      closed: closed.length,
      rate: contacted.length ? closed.length / contacted.length : null,
      by_niche: byNiche,
      by_city: conversionBy(cohort, (l) => (l.city || '').toLowerCase(), (l) => l.city || 'Sem cidade', refusedIds),
      by_source: conversionBy(cohort, (l) => l.source, (l) => label('sources')(l, l.source), refusedIds),
      by_site_type: conversionBy(cohort, (l) => l.site_type, (l) => l.site_type || 'Não informado', refusedIds),
    },
    top_niche_closing: byNiche.find((g) => g.closed > 0) || null,
    top_niche_refusing: ref.by_niche[0] || null,
    refusals: ref,
    times: times(leads, range),
    best_template: bestTemplate(range),
    rehire: rehire(),
  };
}

module.exports = { dashboard, RANK };
