// Demos publicadas (Netlify etc.): link, publicação, validade e status.
// Um lead pode ter várias demos (republicações); a "atual" é a mais recente.
// Validade: conta a partir do envio do link (regra em ./validity.js).
const express = require('express');
const db = require('../../db/connection');
const config = require('../../config/app');
const domain = require('../../config/domain');
const events = require('../timeline/repository');
const leadsRepo = require('../leads/repository');
const { validate, parseId } = require('../../core/validate');
const { notFound } = require('../../core/errors');
const { nowLocal } = require('../../core/dates');
const validity = require('./validity');

const SELECT = `
  SELECT d.*,
    ${validity.startSql('d')} AS link_sent_start,
    ${validity.sourceSql('d')} AS link_sent_source,
    ${validity.expiresSql('d')} AS expires_at
  FROM demos d`;

const get = (id) => withState(db.prepare(`${SELECT} WHERE d.id = ?`).get(id));
const listByLead = (leadId) => db.prepare(`${SELECT} WHERE d.lead_id = ? ORDER BY d.published_at DESC, d.id DESC`).all(leadId).map(withState);

// Estado efetivo: "aguardando_envio" (link ainda não enviado) e "expirada" são calculados
function withState(d) {
  if (!d) return d;
  const today = nowLocal().slice(0, 10);
  const state = d.status === 'tirada' ? 'tirada'
    : !d.expires_at ? 'aguardando_envio'
    : d.expires_at < today ? 'expirada' : 'no_ar';
  return { ...d, state };
}

const SPEC = {
  url: { type: 'string', required: true, max: 500, label: 'Link da demo' },
  published_at: { type: 'datetime', label: 'Data de publicação' },
  validity_days: { type: 'int', min: 1, label: 'Validade (dias)' },
  link_sent_at: { type: 'datetime', label: 'Link enviado em' },
};

const router = express.Router();

router.get('/leads/:id/demos', (req, res) => res.json(listByLead(parseId(req.params.id))));

router.post('/leads/:id/demos', (req, res) => {
  const leadId = parseId(req.params.id);
  if (!leadsRepo.get(leadId)) throw notFound('Lead não encontrado');
  const data = validate(req.body, SPEC);
  const publishedAt = data.published_at || nowLocal();
  const create = db.transaction(() => {
    const info = db.prepare(`
      INSERT INTO demos (lead_id, url, published_at, validity_days, link_sent_at, status, created_at)
      VALUES (?, ?, ?, ?, ?, 'no_ar', ?)
    `).run(leadId, data.url, publishedAt, data.validity_days || config.defaults.demoValidityDays, data.link_sent_at || null, nowLocal());
    events.insert({ lead_id: leadId, type: 'demo_published', occurred_at: publishedAt, meta: { url: data.url, demo_id: info.lastInsertRowid } });
    leadsRepo.touch(leadId);
    return info.lastInsertRowid;
  });
  res.status(201).json(get(create()));
});

router.patch('/demos/:id', (req, res) => {
  const id = parseId(req.params.id);
  const demo = get(id);
  if (!demo) throw notFound('Demo não encontrada');
  const data = validate(req.body, {
    ...SPEC,
    url: { ...SPEC.url, required: false },
    final_message_sent_at: { type: 'datetime', label: 'Última mensagem' },
  }, { partial: true });
  const cols = Object.keys(data);
  if (cols.length) db.prepare(`UPDATE demos SET ${cols.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`).run(...cols.map((c) => data[c]), id);
  res.json(get(id));
});

// Tirar do ar / recolocar no ar
router.post('/demos/:id/take-down', (req, res) => {
  const id = parseId(req.params.id);
  const demo = get(id);
  if (!demo) throw notFound('Demo não encontrada');
  const { occurred_at } = validate(req.body, { occurred_at: { type: 'datetime' } });
  const at = occurred_at || nowLocal();
  db.transaction(() => {
    db.prepare("UPDATE demos SET status = 'tirada', taken_down_at = ? WHERE id = ?").run(at, id);
    events.insert({ lead_id: demo.lead_id, type: 'demo_taken_down', occurred_at: at, meta: { url: demo.url, demo_id: id } });
  })();
  res.json(get(id));
});

router.post('/demos/:id/restore', (req, res) => {
  const id = parseId(req.params.id);
  if (!get(id)) throw notFound('Demo não encontrada');
  db.prepare("UPDATE demos SET status = 'no_ar', taken_down_at = NULL WHERE id = ?").run(id);
  res.json(get(id));
});

router.delete('/demos/:id', (req, res) => {
  const id = parseId(req.params.id);
  const demo = get(id);
  if (!demo) throw notFound('Demo não encontrada');
  db.transaction(() => {
    db.prepare("DELETE FROM lead_events WHERE type IN ('demo_published','demo_taken_down') AND json_extract(meta_json, '$.demo_id') = ?").run(id);
    db.prepare('DELETE FROM demos WHERE id = ?').run(id);
  })();
  res.status(204).end();
});

module.exports = { name: 'demos', mount: '/api', router, statuses: domain.demoStatuses };
