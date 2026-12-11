// Cálculos financeiros (sem rotas): faturamento, custos, lucro, ticket médio,
// horas, valor da hora, metas. Usado pela tela Financeiro e pelo Dashboard.
//
// Regras:
// - Faturamento: valor final dos fechamentos, pela DATA DE FECHAMENTO (closed_at).
// - Custos: avulsos pela data; recorrentes mensais geram uma ocorrência por mês a
//   partir da data inicial, até "recorrente até" (ou até hoje).
// - Lucro = faturamento - custos. Por projeto: só os custos ligados ao lead.
// - Valor da hora = lucro ÷ horas trabalhadas (todas as horas, inclusive de leads
//   que não fecharam, no geral; só as do projeto, por projeto).
// - Meta do mês: a definida para o mês ou, se não houver, a do último mês com meta.
const db = require('../../db/connection');
const { todayLocal, addMonths } = require('../../core/dates');

const inRange = (iso, r) => (!r.from || iso >= r.from.slice(0, iso.length)) && (!r.to || iso <= r.to.slice(0, iso.length));
const div = (a, b) => (b ? a / b : null);

// ---------- Custos ----------
// Expande custos recorrentes em ocorrências mensais (até hoje ou recurring_until)
function costOccurrences(range = {}, { leadId } = {}) {
  const today = todayLocal();
  const rows = db.prepare(`
    SELECT c.*, l.business_name, l.niche_id FROM costs c LEFT JOIN leads l ON l.id = c.lead_id
    ${leadId ? 'WHERE c.lead_id = ?' : ''}
  `).all(...(leadId ? [leadId] : []));
  const out = [];
  for (const c of rows) {
    if (!c.recurring_monthly) {
      if (inRange(c.date, range)) out.push({ ...c, occurrence: c.date });
      continue;
    }
    const until = [c.recurring_until || today, today, range.to ? range.to.slice(0, 10) : today].sort()[0];
    for (let i = 0; i < 600; i++) {
      const d = addMonths(c.date, i);
      if (d > until) break;
      if (inRange(d, range)) out.push({ ...c, occurrence: d });
    }
  }
  return out;
}

const sumCosts = (occ) => occ.reduce((s, c) => s + c.amount_cents, 0);

// ---------- Fechamentos ----------
function dealsIn(range = {}) {
  const where = [];
  const params = [];
  if (range.from) { where.push('d.closed_at >= ?'); params.push(range.from); }
  if (range.to) { where.push('d.closed_at <= ?'); params.push(range.to); }
  return db.prepare(`
    SELECT d.lead_id, d.closed_at, d.final_value_cents, d.payment_status, d.paid_at,
      l.business_name, l.niche_id, l.site_type, l.status, l.city, n.name AS niche_name,
      (SELECT COALESCE(SUM(w.duration_min), 0) FROM work_sessions w WHERE w.lead_id = d.lead_id AND w.ended_at IS NOT NULL) AS minutes
    FROM deals d JOIN leads l ON l.id = d.lead_id LEFT JOIN niches n ON n.id = l.niche_id
    ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
    ORDER BY d.closed_at DESC
  `).all(...params);
}

function workMinutes(range = {}) {
  const where = ['ended_at IS NOT NULL'];
  const params = [];
  if (range.from) { where.push('started_at >= ?'); params.push(range.from); }
  if (range.to) { where.push('started_at <= ?'); params.push(range.to); }
  return db.prepare(`SELECT COALESCE(SUM(duration_min), 0) FROM work_sessions WHERE ${where.join(' AND ')}`).pluck().get(...params);
}

function hoursByType(range = {}) {
  const where = ['ended_at IS NOT NULL'];
  const params = [];
  if (range.from) { where.push('started_at >= ?'); params.push(range.from); }
  if (range.to) { where.push('started_at <= ?'); params.push(range.to); }
  return db.prepare(`SELECT type, SUM(duration_min) AS minutes FROM work_sessions WHERE ${where.join(' AND ')} GROUP BY type ORDER BY minutes DESC`).all(...params);
}

// Totais de um intervalo
function totals(range = {}) {
  const deals = dealsIn(range);
  const revenue = deals.reduce((s, d) => s + d.final_value_cents, 0);
  const costs = sumCosts(costOccurrences(range));
  const minutes = workMinutes(range);
  return {
    revenue_cents: revenue,
    costs_cents: costs,
    profit_cents: revenue - costs,
    received_cents: deals.filter((d) => d.payment_status === 'pago').reduce((s, d) => s + d.final_value_cents, 0),
    pending_cents: deals.filter((d) => d.payment_status !== 'pago').reduce((s, d) => s + d.final_value_cents, 0),
    closings: deals.length,
    avg_ticket_cents: deals.length ? Math.round(revenue / deals.length) : null,
    minutes,
    hourly_cents: minutes ? Math.round((revenue - costs) / (minutes / 60)) : null,
  };
}

// Por projeto (fechamentos do intervalo): faturamento, custos do lead, lucro, horas, valor da hora
function projects(range = {}) {
  const leadCosts = new Map();
  for (const c of costOccurrences({})) if (c.lead_id) leadCosts.set(c.lead_id, (leadCosts.get(c.lead_id) || 0) + c.amount_cents);
  return dealsIn(range).map((d) => {
    const costs = leadCosts.get(d.lead_id) || 0;
    const profit = d.final_value_cents - costs;
    return {
      lead_id: d.lead_id, business_name: d.business_name, niche_name: d.niche_name, site_type: d.site_type,
      status: d.status, closed_at: d.closed_at, payment_status: d.payment_status,
      revenue_cents: d.final_value_cents, costs_cents: costs, profit_cents: profit,
      minutes: d.minutes, hourly_cents: d.minutes ? Math.round(profit / (d.minutes / 60)) : null,
    };
  });
}

// Agrupa projetos por uma chave (nicho, tipo de site...)
function groupProjects(list, keyOf, labelOf) {
  const map = new Map();
  for (const p of list) {
    const k = keyOf(p) ?? '';
    if (!map.has(k)) map.set(k, { key: k, label: labelOf(p), closings: 0, revenue_cents: 0, profit_cents: 0, minutes: 0 });
    const g = map.get(k);
    g.closings++;
    g.revenue_cents += p.revenue_cents;
    g.profit_cents += p.profit_cents;
    g.minutes += p.minutes;
  }
  return [...map.values()].map((g) => ({
    ...g,
    avg_ticket_cents: Math.round(g.revenue_cents / g.closings),
    hourly_cents: g.minutes ? Math.round(g.profit_cents / (g.minutes / 60)) : null,
  })).sort((a, b) => b.revenue_cents - a.revenue_cents);
}

// Ticket médio por mês (fechamentos)
function ticketByMonth(range = {}) {
  const map = new Map();
  for (const d of dealsIn(range)) {
    const m = d.closed_at.slice(0, 7);
    if (!map.has(m)) map.set(m, { month: m, closings: 0, revenue_cents: 0 });
    const g = map.get(m);
    g.closings++;
    g.revenue_cents += d.final_value_cents;
  }
  return [...map.values()].map((g) => ({ ...g, avg_ticket_cents: Math.round(g.revenue_cents / g.closings) })).sort((a, b) => a.month.localeCompare(b.month));
}

// Média de horas por projeto fechado e horas totais (com leads perdidos) por fechamento
function hoursStats(range = {}) {
  const deals = dealsIn(range);
  const closedMinutes = deals.reduce((s, d) => s + d.minutes, 0);
  const all = workMinutes(range);
  return {
    avg_min_per_project: deals.length ? Math.round(closedMinutes / deals.length) : null,
    avg_min_per_closing_all: deals.length ? Math.round(all / deals.length) : null,
    total_min: all,
    lost_min: Math.max(0, all - closedMinutes),
  };
}

// ---------- Metas ----------
const monthOf = (iso) => iso.slice(0, 7);
const monthRange = (m) => ({ from: `${m}-01T00:00:00`, to: `${m}-31T23:59:59` });

// Meta efetiva de um mês: a do próprio mês ou a última anterior
function goalFor(month) {
  const row = db.prepare('SELECT month, target_cents FROM monthly_goals WHERE month <= ? ORDER BY month DESC LIMIT 1').get(month);
  return row ? { target_cents: row.target_cents, inherited: row.month !== month, from_month: row.month } : null;
}

// Mês atual: meta, faturado, quanto falta e quantos projetos (pelo ticket médio)
function goalProgress(month = monthOf(todayLocal())) {
  const goal = goalFor(month);
  const t = totals(monthRange(month));
  const overall = totals({});
  const ticket = overall.avg_ticket_cents;
  const remaining = goal ? Math.max(0, goal.target_cents - t.revenue_cents) : null;
  // Leads em negociação: o que já está "na mesa"
  const pipeline = db.prepare(`
    SELECT COUNT(*) AS n, COALESCE(SUM(proposed_value_cents), 0) AS total, SUM(proposed_value_cents IS NOT NULL) AS with_value
    FROM leads WHERE status = 'em_negociacao' AND archived = 0
  `).get();
  return {
    month,
    target_cents: goal?.target_cents ?? null,
    inherited: goal?.inherited ?? false,
    revenue_cents: t.revenue_cents,
    closings: t.closings,
    remaining_cents: remaining,
    pct: goal && goal.target_cents ? t.revenue_cents / goal.target_cents : null,
    ticket_cents: ticket,
    projects_needed: remaining !== null && ticket ? Math.ceil(remaining / ticket) : null,
    negotiating: pipeline.n,
    negotiating_cents: pipeline.total,
  };
}

// Histórico mês a mês (meta x realizado), do primeiro mês com dado até o atual
function goalHistory() {
  const current = monthOf(todayLocal());
  const firsts = [
    db.prepare('SELECT MIN(month) FROM monthly_goals').pluck().get(),
    db.prepare('SELECT substr(MIN(closed_at), 1, 7) FROM deals').pluck().get(),
  ].filter(Boolean).sort();
  const start = firsts[0] && firsts[0] < current ? firsts[0] : current;
  const out = [];
  for (let m = start; m <= current; m = addMonths(`${m}-01`, 1).slice(0, 7)) {
    const goal = goalFor(m);
    const t = totals(monthRange(m));
    out.push({
      month: m,
      target_cents: goal?.target_cents ?? null,
      inherited: goal?.inherited ?? false,
      revenue_cents: t.revenue_cents,
      costs_cents: t.costs_cents,
      profit_cents: t.profit_cents,
      closings: t.closings,
      pct: goal && goal.target_cents ? t.revenue_cents / goal.target_cents : null,
    });
  }
  return out.reverse();
}

module.exports = {
  div, costOccurrences, sumCosts, dealsIn, totals, projects, groupProjects, ticketByMonth,
  hoursStats, hoursByType, goalFor, goalProgress, goalHistory, monthOf,
};
