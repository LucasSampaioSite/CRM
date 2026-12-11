// Financeiro: custos (por projeto e gerais, com recorrência mensal), metas mensais
// e indicadores (faturamento, lucro, ticket médio, horas, valor da hora, nichos).
const express = require('express');
const db = require('../../db/connection');
const domain = require('../../config/domain');
const leadsRepo = require('../leads/repository');
const { validate, parseId } = require('../../core/validate');
const { badRequest, notFound } = require('../../core/errors');
const { resolvePeriod } = require('../../core/period');
const fin = require('./service');

const COST_SPEC = {
  lead_id: { type: 'int', label: 'Projeto' },
  category: { type: 'enum', values: domain.costCategories.map((c) => c.key), required: true, label: 'Categoria' },
  description: { type: 'string', max: 200, label: 'Descrição' },
  amount_cents: { type: 'int', min: 1, required: true, label: 'Valor' },
  date: { type: 'date', required: true, label: 'Data' },
  recurring_monthly: { type: 'bool' },
  recurring_until: { type: 'date', label: 'Recorrente até' },
};

const getCost = (id) => db.prepare('SELECT c.*, l.business_name FROM costs c LEFT JOIN leads l ON l.id = c.lead_id WHERE c.id = ?').get(id);

function checkCost(data, current = {}) {
  const merged = { ...current, ...data };
  if (merged.lead_id && !leadsRepo.get(merged.lead_id)) throw notFound('Projeto não encontrado');
  if (!merged.recurring_monthly) data.recurring_until = null;
  else if (merged.recurring_until && merged.recurring_until < merged.date) throw badRequest('"Recorrente até" não pode ser antes da data inicial');
  return data;
}

const router = express.Router();

// ---------- Indicadores ----------
router.get('/finance', (req, res) => {
  const range = resolvePeriod(req.query);
  const projects = fin.projects(range);
  res.json({
    period: range,
    totals: fin.totals(range),
    totals_all: fin.totals({}),
    hours: fin.hoursStats(range),
    hours_by_type: fin.hoursByType(range),
    projects,
    by_niche: fin.groupProjects(projects, (p) => p.niche_name, (p) => p.niche_name || 'Sem nicho'),
    by_site_type: fin.groupProjects(projects, (p) => p.site_type, (p) => p.site_type || 'Não informado'),
    ticket_by_month: fin.ticketByMonth(range),
    general_costs_cents: fin.sumCosts(fin.costOccurrences(range).filter((c) => !c.lead_id)),
    goal: fin.goalProgress(),
    goal_history: fin.goalHistory(),
  });
});

// ---------- Custos ----------
router.get('/costs', (req, res) => {
  const where = [];
  const params = [];
  if (req.query.lead_id) { where.push('c.lead_id = ?'); params.push(parseId(req.query.lead_id)); }
  if (req.query.general === '1') where.push('c.lead_id IS NULL');
  const rows = db.prepare(`
    SELECT c.*, l.business_name FROM costs c LEFT JOIN leads l ON l.id = c.lead_id
    ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY c.date DESC, c.id DESC
  `).all(...params);
  // Total já lançado de cada custo (recorrentes: soma das ocorrências até hoje)
  const occ = fin.costOccurrences({});
  const totalById = new Map();
  for (const o of occ) totalById.set(o.id, (totalById.get(o.id) || 0) + o.amount_cents);
  res.json(rows.map((c) => ({ ...c, total_cents: totalById.get(c.id) || 0 })));
});

router.post('/costs', (req, res) => {
  const data = checkCost(validate(req.body, COST_SPEC));
  const cols = Object.keys(data);
  const info = db.prepare(`INSERT INTO costs (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`).run(...cols.map((c) => data[c]));
  res.status(201).json(getCost(info.lastInsertRowid));
});

router.patch('/costs/:id', (req, res) => {
  const id = parseId(req.params.id);
  const current = getCost(id);
  if (!current) throw notFound('Custo não encontrado');
  const data = checkCost(validate(req.body, COST_SPEC, { partial: true }), current);
  const cols = Object.keys(data);
  if (cols.length) db.prepare(`UPDATE costs SET ${cols.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`).run(...cols.map((c) => data[c]), id);
  res.json(getCost(id));
});

router.delete('/costs/:id', (req, res) => {
  const id = parseId(req.params.id);
  if (!getCost(id)) throw notFound('Custo não encontrado');
  db.prepare('DELETE FROM costs WHERE id = ?').run(id);
  res.status(204).end();
});

// ---------- Metas ----------
const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

router.get('/goals', (req, res) => res.json({ current: fin.goalProgress(), history: fin.goalHistory() }));

router.put('/goals/:month', (req, res) => {
  const { month } = req.params;
  if (!MONTH_RE.test(month)) throw badRequest('Mês inválido');
  const { target_cents } = validate(req.body, { target_cents: { type: 'int', min: 0, required: true, label: 'Meta' } });
  db.prepare('INSERT INTO monthly_goals (month, target_cents) VALUES (?, ?) ON CONFLICT(month) DO UPDATE SET target_cents = excluded.target_cents').run(month, target_cents);
  res.json({ current: fin.goalProgress(), history: fin.goalHistory() });
});

router.delete('/goals/:month', (req, res) => {
  if (!MONTH_RE.test(req.params.month)) throw badRequest('Mês inválido');
  db.prepare('DELETE FROM monthly_goals WHERE month = ?').run(req.params.month);
  res.json({ current: fin.goalProgress(), history: fin.goalHistory() });
});

// Resumo financeiro de um projeto (aba Fechamento)
router.get('/leads/:id/finance', (req, res) => {
  const leadId = parseId(req.params.id);
  const p = fin.projects({}).find((x) => x.lead_id === leadId);
  res.json(p || null);
});

module.exports = { name: 'finance', mount: '/api', router };
