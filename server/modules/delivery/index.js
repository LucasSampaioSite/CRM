// Projeto: pontos de mudança pedidos pelo cliente (em qualquer fase, inclusive na demo),
// checklist de entrega (com modelo editável) e marcação de "entregue".
// Pontos de mudança e entrega vão para a linha do tempo.
const express = require('express');
const db = require('../../db/connection');
const events = require('../timeline/repository');
const leadsRepo = require('../leads/repository');
const { validate, parseId } = require('../../core/validate');
const { badRequest, notFound } = require('../../core/errors');
const { nowLocal, todayLocal } = require('../../core/dates');

const leadOr404 = (id) => { const l = leadsRepo.get(id); if (!l) throw notFound('Lead não encontrado'); return l; };
const normalizeDt = (v) => (v && v.length === 16 ? `${v}:00` : v);

// Eventos ligados a um registro (pelo id guardado no meta)
const deleteEvents = (types, key, id) => db.prepare(
  `DELETE FROM lead_events WHERE type IN (${types.map(() => '?').join(',')}) AND json_extract(meta_json, '$.${key}') = ?`,
).run(...types, id);
const moveEvent = (type, key, id, at) => db.prepare(
  `UPDATE lead_events SET occurred_at = ? WHERE type = ? AND json_extract(meta_json, '$.${key}') = ?`,
).run(at, type, id);

// ---------- Pontos de mudança (tabela change_requests) ----------
const CHANGE_SPEC = {
  description: { type: 'text', required: true, max: 2000, label: 'Descrição' },
  requested_at: { type: 'datetime', label: 'Data do pedido' },
  due_date: { type: 'date', label: 'Prazo' },
};
const getChange = (id) => db.prepare('SELECT * FROM change_requests WHERE id = ?').get(id);
const listChanges = (leadId) => db.prepare(`
  SELECT * FROM change_requests WHERE lead_id = ?
  ORDER BY done, (due_date IS NULL), due_date, requested_at
`).all(leadId);

// ---------- Checklist ----------
const listChecklist = (leadId) => db.prepare('SELECT * FROM checklist_items WHERE lead_id = ? ORDER BY sort_order, id').all(leadId);
const getItem = (id) => db.prepare('SELECT * FROM checklist_items WHERE id = ?').get(id);

const router = express.Router();

router.get('/leads/:id/changes', (req, res) => res.json(listChanges(parseId(req.params.id))));

router.post('/leads/:id/changes', (req, res) => {
  const leadId = parseId(req.params.id);
  leadOr404(leadId);
  const d = validate(req.body, CHANGE_SPEC);
  const at = normalizeDt(d.requested_at) || nowLocal();
  const id = db.transaction(() => {
    const info = db.prepare('INSERT INTO change_requests (lead_id, description, requested_at, due_date) VALUES (?, ?, ?, ?)')
      .run(leadId, d.description, at, d.due_date ?? null);
    events.insert({ lead_id: leadId, type: 'change_requested', occurred_at: at, meta: { change_id: info.lastInsertRowid, text: d.description } });
    leadsRepo.touch(leadId);
    return info.lastInsertRowid;
  })();
  res.status(201).json(getChange(id));
});

router.patch('/changes/:id', (req, res) => {
  const c = getChange(parseId(req.params.id));
  if (!c) throw notFound('Ponto de mudança não encontrado');
  const d = validate(req.body, { ...CHANGE_SPEC, description: { ...CHANGE_SPEC.description, required: false },
    done: { type: 'bool' }, delivered_at: { type: 'datetime', label: 'Data da entrega' } }, { partial: true });
  if (d.requested_at) d.requested_at = normalizeDt(d.requested_at);
  if (d.delivered_at) d.delivered_at = normalizeDt(d.delivered_at);
  db.transaction(() => {
    if (d.done === 1 && !c.done) {
      d.delivered_at = d.delivered_at || nowLocal();
      events.insert({ lead_id: c.lead_id, type: 'change_delivered', occurred_at: d.delivered_at, meta: { change_id: c.id, text: d.description || c.description } });
    } else if (d.done === 0 && c.done) {
      d.delivered_at = null;
      deleteEvents(['change_delivered'], 'change_id', c.id);
    } else if (d.delivered_at && c.done) {
      moveEvent('change_delivered', 'change_id', c.id, d.delivered_at);
    }
    if (d.requested_at) moveEvent('change_requested', 'change_id', c.id, d.requested_at);
    const cols = Object.keys(d);
    if (cols.length) db.prepare(`UPDATE change_requests SET ${cols.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).run(...cols.map((k) => d[k]), c.id);
  })();
  res.json(getChange(c.id));
});

router.delete('/changes/:id', (req, res) => {
  const c = getChange(parseId(req.params.id));
  if (!c) throw notFound('Ponto de mudança não encontrado');
  db.transaction(() => {
    deleteEvents(['change_requested', 'change_delivered'], 'change_id', c.id);
    db.prepare('DELETE FROM change_requests WHERE id = ?').run(c.id);
  })();
  res.status(204).end();
});

router.get('/leads/:id/checklist', (req, res) => res.json(listChecklist(parseId(req.params.id))));

router.post('/leads/:id/checklist', (req, res) => {
  const leadId = parseId(req.params.id);
  leadOr404(leadId);
  const { label } = validate(req.body, { label: { type: 'string', required: true, max: 200, label: 'Item' } });
  const max = db.prepare('SELECT COALESCE(MAX(sort_order), 0) FROM checklist_items WHERE lead_id = ?').pluck().get(leadId);
  const info = db.prepare('INSERT INTO checklist_items (lead_id, label, sort_order) VALUES (?, ?, ?)').run(leadId, label, max + 1);
  res.status(201).json(getItem(info.lastInsertRowid));
});

router.patch('/checklist/:id', (req, res) => {
  const it = getItem(parseId(req.params.id));
  if (!it) throw notFound('Item não encontrado');
  const d = validate(req.body, { label: { type: 'string', max: 200, label: 'Item' }, done: { type: 'bool' } }, { partial: true });
  if (d.label === null) throw badRequest('O item não pode ficar vazio');
  if (d.done !== undefined) d.done_at = d.done ? (it.done_at || nowLocal()) : null;
  const cols = Object.keys(d);
  if (cols.length) db.prepare(`UPDATE checklist_items SET ${cols.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).run(...cols.map((k) => d[k]), it.id);
  res.json(getItem(it.id));
});

router.delete('/checklist/:id', (req, res) => {
  const id = parseId(req.params.id);
  if (!getItem(id)) throw notFound('Item não encontrado');
  db.prepare('DELETE FROM checklist_items WHERE id = ?').run(id);
  res.status(204).end();
});

// Modelo padrão do checklist (usado ao fechar um lead)
router.get('/checklist-template', (req, res) => res.json(db.prepare('SELECT * FROM checklist_template ORDER BY sort_order, id').all()));

router.put('/checklist-template', (req, res) => {
  const items = Array.isArray(req.body?.items) ? req.body.items.map((s) => String(s ?? '').trim()).filter(Boolean) : null;
  if (!items) throw badRequest('Envie a lista de itens');
  if (items.some((s) => s.length > 200)) throw badRequest('Item longo demais');
  db.transaction(() => {
    db.prepare('DELETE FROM checklist_template').run();
    const ins = db.prepare('INSERT INTO checklist_template (label, sort_order) VALUES (?, ?)');
    items.forEach((label, i) => ins.run(label, i + 1));
  })();
  res.json(db.prepare('SELECT * FROM checklist_template ORDER BY sort_order, id').all());
});

// Entrega do projeto. Itens pendentes no checklist não impedem (o aviso é na tela).
router.post('/leads/:id/deliver', (req, res) => {
  const leadId = parseId(req.params.id);
  leadOr404(leadId);
  const deal = db.prepare('SELECT * FROM deals WHERE lead_id = ?').get(leadId);
  if (!deal) throw badRequest('Só é possível entregar um projeto fechado.');
  const { delivered_at } = validate(req.body, { delivered_at: { type: 'datetime', label: 'Data da entrega' } });
  const at = normalizeDt(delivered_at) || nowLocal();
  const pending = db.prepare('SELECT COUNT(*) FROM checklist_items WHERE lead_id = ? AND done = 0').pluck().get(leadId);
  db.transaction(() => {
    deleteEvents(['project_delivered'], 'lead_id', leadId);
    db.prepare('UPDATE deals SET delivered_at = ? WHERE lead_id = ?').run(at, leadId);
    events.insert({ lead_id: leadId, type: 'project_delivered', occurred_at: at, meta: { lead_id: leadId, pending_items: pending } });
    leadsRepo.touch(leadId);
  })();
  res.json({ delivered_at: at, pending_items: pending });
});

router.delete('/leads/:id/deliver', (req, res) => {
  const leadId = parseId(req.params.id);
  db.transaction(() => {
    db.prepare('UPDATE deals SET delivered_at = NULL WHERE lead_id = ?').run(leadId);
    deleteEvents(['project_delivered'], 'lead_id', leadId);
  })();
  res.status(204).end();
});

module.exports = { name: 'delivery', mount: '/api', router, listChanges, listChecklist, today: todayLocal };
