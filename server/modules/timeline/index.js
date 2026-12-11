// Linha do tempo (histórico de datas) de cada lead.
const express = require('express');
const domain = require('../../config/domain');
const repo = require('./repository');
const leadsRepo = require('../leads/repository');
const { validate, parseId } = require('../../core/validate');
const { notFound, badRequest } = require('../../core/errors');

const router = express.Router();
const manualTypes = Object.entries(domain.eventTypes).filter(([, t]) => t.manual).map(([k]) => k);

router.get('/leads/:id/events', (req, res) => {
  const leadId = parseId(req.params.id);
  if (!leadsRepo.get(leadId)) throw notFound('Lead não encontrado');
  res.json(repo.listByLead(leadId));
});

// Registro manual: anotação, contato, resposta do cliente
router.post('/leads/:id/events', (req, res) => {
  const leadId = parseId(req.params.id);
  if (!leadsRepo.get(leadId)) throw notFound('Lead não encontrado');
  const data = validate(req.body, {
    type: { type: 'enum', values: manualTypes, required: true, label: 'Tipo' },
    occurred_at: { type: 'datetime', label: 'Data' },
    text: { type: 'text', max: 5000, label: 'Texto' },
  });
  const event = repo.insert({
    lead_id: leadId,
    type: data.type,
    occurred_at: data.occurred_at,
    meta: data.text ? { text: data.text } : null,
  });
  leadsRepo.touch(leadId);
  res.status(201).json(event);
});

// Editar data (e texto, quando houver) de qualquer evento
router.patch('/events/:id', (req, res) => {
  const id = parseId(req.params.id);
  const event = repo.get(id);
  if (!event) throw notFound('Evento não encontrado');
  const data = validate(req.body, {
    occurred_at: { type: 'datetime', label: 'Data' },
    text: { type: 'text', max: 5000, label: 'Texto' },
  }, { partial: true });
  const fields = { occurred_at: data.occurred_at };
  if (data.text !== undefined) fields.meta = { ...(event.meta || {}), text: data.text };
  res.json(repo.update(id, fields));
});

// Só eventos manuais podem ser excluídos (os automáticos sustentam as métricas)
router.delete('/events/:id', (req, res) => {
  const id = parseId(req.params.id);
  const event = repo.get(id);
  if (!event) throw notFound('Evento não encontrado');
  if (!manualTypes.includes(event.type)) {
    throw badRequest('Eventos automáticos não podem ser excluídos; edite a data se necessário.');
  }
  repo.remove(id);
  res.status(204).end();
});

module.exports = { name: 'timeline', mount: '/api', router };
