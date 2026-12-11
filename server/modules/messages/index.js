// Modelos de mensagem, registro de envios e desempenho por modelo.
// O texto final é montado no navegador (public/js/lib/template.js) e enviado pronto;
// aqui registramos qual modelo foi usado, quando, e o texto que saiu.
const express = require('express');
const db = require('../../db/connection');
const domain = require('../../config/domain');
const events = require('../timeline/repository');
const leadsRepo = require('../leads/repository');
const leadsService = require('../leads/service');
const { templateStats } = require('./stats');
const { validate, parseId } = require('../../core/validate');
const { notFound } = require('../../core/errors');
const { nowLocal } = require('../../core/dates');
const { resolvePeriod } = require('../../core/period');

const typeKeys = domain.templateTypes.map((t) => t.key);

const TEMPLATE_SPEC = {
  name: { type: 'string', required: true, max: 120, label: 'Nome' },
  type: { type: 'enum', values: typeKeys, required: true, label: 'Tipo' },
  body: { type: 'text', required: true, max: 5000, label: 'Texto' },
  active: { type: 'bool' },
};

const listTemplates = () => db.prepare(`
  SELECT t.*, (SELECT COUNT(*) FROM messages_sent m WHERE m.template_id = t.id) AS sent_count
  FROM message_templates t ORDER BY t.active DESC, t.type, t.name COLLATE NOCASE
`).all();
const getTemplate = (id) => db.prepare('SELECT * FROM message_templates WHERE id = ?').get(id);

const listSends = (leadId) => db.prepare(`
  SELECT m.*, t.name AS template_name
  FROM messages_sent m LEFT JOIN message_templates t ON t.id = m.template_id
  WHERE m.lead_id = ? ORDER BY m.sent_at DESC, m.id DESC
`).all(leadId);

const router = express.Router();

// ---------- Modelos ----------
router.get('/message-templates', (req, res) => res.json(listTemplates()));

router.post('/message-templates', (req, res) => {
  const d = validate(req.body, TEMPLATE_SPEC);
  const now = nowLocal();
  const info = db.prepare(`
    INSERT INTO message_templates (name, type, body, active, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)
  `).run(d.name, d.type, d.body, d.active ?? 1, now, now);
  res.status(201).json(getTemplate(info.lastInsertRowid));
});

router.patch('/message-templates/:id', (req, res) => {
  const id = parseId(req.params.id);
  if (!getTemplate(id)) throw notFound('Modelo não encontrado');
  const d = validate(req.body, TEMPLATE_SPEC, { partial: true });
  const cols = Object.keys(d);
  if (cols.length) {
    db.prepare(`UPDATE message_templates SET ${cols.map((c) => `${c} = ?`).join(', ')}, updated_at = ? WHERE id = ?`)
      .run(...cols.map((c) => d[c]), nowLocal(), id);
  }
  res.json(getTemplate(id));
});

// Modelos já usados não são excluídos (preserva o histórico de desempenho): só desativados
router.delete('/message-templates/:id', (req, res) => {
  const id = parseId(req.params.id);
  if (!getTemplate(id)) throw notFound('Modelo não encontrado');
  const used = db.prepare('SELECT COUNT(*) FROM messages_sent WHERE template_id = ?').pluck().get(id);
  if (used) {
    db.prepare('UPDATE message_templates SET active = 0, updated_at = ? WHERE id = ?').run(nowLocal(), id);
    return res.json({ deactivated: true, used });
  }
  db.prepare('DELETE FROM message_templates WHERE id = ?').run(id);
  res.status(204).end();
});

// ---------- Envios ----------
router.get('/leads/:id/messages', (req, res) => res.json(listSends(parseId(req.params.id))));

// Registra um envio. move_to_waiting: se o lead está "não contatado", passa para
// "aguardando resposta" na mesma data (primeiro contato).
router.post('/leads/:id/messages', (req, res) => {
  const leadId = parseId(req.params.id);
  const lead = leadsRepo.get(leadId);
  if (!lead) throw notFound('Lead não encontrado');
  const d = validate(req.body, {
    template_id: { type: 'int', label: 'Modelo' },
    rendered_text: { type: 'text', max: 10000, label: 'Texto' },
    sent_at: { type: 'datetime', label: 'Data do envio' },
    move_to_waiting: { type: 'bool' },
    channel: { type: 'enum', values: ['whatsapp', 'copiado', 'manual'] },
  });
  const tpl = d.template_id ? getTemplate(d.template_id) : null;
  if (d.template_id && !tpl) throw notFound('Modelo não encontrado');
  const sentAt = d.sent_at || nowLocal();

  const result = db.transaction(() => {
    const info = db.prepare(`
      INSERT INTO messages_sent (lead_id, template_id, template_type, rendered_text, sent_at) VALUES (?, ?, ?, ?, ?)
    `).run(leadId, tpl?.id ?? null, tpl?.type ?? null, d.rendered_text ?? null, sentAt);
    const ev = events.insert({
      lead_id: leadId,
      type: 'message_sent',
      occurred_at: sentAt,
      meta: { message_id: info.lastInsertRowid, template_name: tpl?.name ?? null, template_type: tpl?.type ?? null, channel: d.channel || 'manual' },
    });
    db.prepare('UPDATE messages_sent SET event_id = ? WHERE id = ?').run(ev.id, info.lastInsertRowid);
    if (d.move_to_waiting && lead.status === 'nao_contatado') {
      leadsService.changeStatus(leadId, { status: 'aguardando_resposta', occurred_at: sentAt });
    } else {
      leadsRepo.touch(leadId);
    }
    return info.lastInsertRowid;
  })();

  res.status(201).json({ message: listSends(leadId).find((m) => m.id === result), lead: leadsRepo.get(leadId) });
});

// Desfazer registro de envio (ex.: registrado por engano)
router.delete('/messages/:id', (req, res) => {
  const id = parseId(req.params.id);
  const msg = db.prepare('SELECT * FROM messages_sent WHERE id = ?').get(id);
  if (!msg) throw notFound('Envio não encontrado');
  db.transaction(() => {
    db.prepare('DELETE FROM messages_sent WHERE id = ?').run(id);
    if (msg.event_id) events.remove(msg.event_id);
  })();
  res.status(204).end();
});

// ---------- Desempenho ----------
router.get('/message-stats', (req, res) => {
  const range = resolvePeriod(req.query);
  const nicheId = req.query.niche_id ? Number(req.query.niche_id) : null;
  res.json(templateStats({ period: range, nicheId }));
});

module.exports = { name: 'messages', mount: '/api', router };
