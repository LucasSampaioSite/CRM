// Horas trabalhadas por lead: registro manual e cronômetro (iniciar/parar).
// Só um cronômetro roda por vez (em todo o CRM), para não esquecer sessões abertas.
const express = require('express');
const db = require('../../db/connection');
const domain = require('../../config/domain');
const leadsRepo = require('../leads/repository');
const { validate, parseId } = require('../../core/validate');
const { badRequest, notFound, conflict } = require('../../core/errors');
const { nowLocal, parseLocal, toLocalIso } = require('../../core/dates');

const typeKeys = domain.workTypes.map((t) => t.key);

const SELECT = `
  SELECT w.*, l.business_name
  FROM work_sessions w JOIN leads l ON l.id = w.lead_id`;
const get = (id) => db.prepare(`${SELECT} WHERE w.id = ?`).get(id);
const running = () => db.prepare(`${SELECT} WHERE w.ended_at IS NULL ORDER BY w.started_at DESC LIMIT 1`).get();

const minutesBetween = (a, b) => Math.max(1, Math.round((parseLocal(b) - parseLocal(a)) / 60000));
const plusMinutes = (iso, min) => toLocalIso(new Date(parseLocal(iso).getTime() + min * 60000));
const normalizeDt = (v) => (v && v.length === 16 ? `${v}:00` : v);

function summary(leadId) {
  const rows = db.prepare(`
    SELECT type, SUM(duration_min) AS minutes, COUNT(*) AS sessions
    FROM work_sessions WHERE lead_id = ? AND ended_at IS NOT NULL GROUP BY type
  `).all(leadId);
  return { total_min: rows.reduce((s, r) => s + r.minutes, 0), by_type: rows };
}

const SPEC = {
  type: { type: 'enum', values: typeKeys, required: true, label: 'Tipo' },
  started_at: { type: 'datetime', required: true, label: 'Início' },
  duration_min: { type: 'int', min: 1, max: 24 * 60, required: true, label: 'Duração' },
  notes: { type: 'string', max: 500, label: 'Observação' },
};

const router = express.Router();

router.get('/leads/:id/work', (req, res) => {
  const leadId = parseId(req.params.id);
  const sessions = db.prepare(`${SELECT} WHERE w.lead_id = ? ORDER BY w.started_at DESC, w.id DESC`).all(leadId);
  res.json({ sessions, ...summary(leadId) });
});

// Registro manual: início + duração
router.post('/leads/:id/work', (req, res) => {
  const leadId = parseId(req.params.id);
  if (!leadsRepo.get(leadId)) throw notFound('Lead não encontrado');
  const d = validate(req.body, SPEC);
  const start = normalizeDt(d.started_at);
  const info = db.prepare('INSERT INTO work_sessions (lead_id, type, started_at, ended_at, duration_min, notes) VALUES (?, ?, ?, ?, ?, ?)')
    .run(leadId, d.type, start, plusMinutes(start, d.duration_min), d.duration_min, d.notes ?? null);
  res.status(201).json(get(info.lastInsertRowid));
});

// Cronômetro
router.get('/work/running', (req, res) => res.json(running() || null));

router.post('/leads/:id/work/start', (req, res) => {
  const leadId = parseId(req.params.id);
  if (!leadsRepo.get(leadId)) throw notFound('Lead não encontrado');
  const d = validate(req.body, { type: SPEC.type, notes: SPEC.notes });
  const open = running();
  if (open) throw conflict(`Já existe um cronômetro rodando em "${open.business_name}". Pare-o antes de iniciar outro.`);
  const info = db.prepare('INSERT INTO work_sessions (lead_id, type, started_at, notes) VALUES (?, ?, ?, ?)').run(leadId, d.type, nowLocal(), d.notes ?? null);
  res.status(201).json(get(info.lastInsertRowid));
});

router.post('/work/:id/stop', (req, res) => {
  const w = get(parseId(req.params.id));
  if (!w) throw notFound('Sessão não encontrada');
  if (w.ended_at) throw badRequest('Esta sessão já foi encerrada.');
  const { ended_at } = validate(req.body, { ended_at: { type: 'datetime', label: 'Fim' } });
  const end = normalizeDt(ended_at) || nowLocal();
  if (end < w.started_at) throw badRequest('O fim não pode ser antes do início.');
  db.prepare('UPDATE work_sessions SET ended_at = ?, duration_min = ? WHERE id = ?').run(end, minutesBetween(w.started_at, end), w.id);
  res.json(get(w.id));
});

router.patch('/work/:id', (req, res) => {
  const w = get(parseId(req.params.id));
  if (!w) throw notFound('Sessão não encontrada');
  const d = validate(req.body, SPEC, { partial: true });
  if (d.started_at) d.started_at = normalizeDt(d.started_at);
  if (w.ended_at && (d.started_at || d.duration_min)) {
    const start = d.started_at || w.started_at;
    const dur = d.duration_min || w.duration_min;
    d.ended_at = plusMinutes(start, dur);
  } else if (!w.ended_at) {
    delete d.duration_min; // cronômetro rodando: duração é calculada ao parar
  }
  const cols = Object.keys(d);
  if (cols.length) db.prepare(`UPDATE work_sessions SET ${cols.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`).run(...cols.map((c) => d[c]), w.id);
  res.json(get(w.id));
});

router.delete('/work/:id', (req, res) => {
  const id = parseId(req.params.id);
  if (!get(id)) throw notFound('Sessão não encontrada');
  db.prepare('DELETE FROM work_sessions WHERE id = ?').run(id);
  res.status(204).end();
});

module.exports = { name: 'work', mount: '/api', router, running, summary };
