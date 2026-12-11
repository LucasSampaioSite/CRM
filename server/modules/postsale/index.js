// Pós-venda: depoimento (pedido, texto, autorização), "fecharia mais projetos?"
// e venda extra (data de lembrete, ideias). A data da venda extra é sugerida
// automaticamente ao concluir (padrão: 3 meses depois).
const express = require('express');
const db = require('../../db/connection');
const domain = require('../../config/domain');
const config = require('../../config/app');
const leadsRepo = require('../leads/repository');
const leadsService = require('../leads/service');
const { validate, parseId } = require('../../core/validate');
const { notFound } = require('../../core/errors');
const { addMonths } = require('../../core/dates');

const SPEC = {
  testimonial_requested_at: { type: 'date', label: 'Depoimento pedido em' },
  testimonial_text: { type: 'text', max: 5000, label: 'Depoimento' },
  testimonial_authorized: { type: 'bool', label: 'Autorizado no portfólio' },
  would_rehire: { type: 'enum', values: domain.rehireOptions.map((o) => o.key), label: 'Fecharia mais projetos?' },
  rehire_comment: { type: 'text', max: 2000, label: 'Comentário' },
  upsell_date: { type: 'date', label: 'Lembrete de venda extra' },
  upsell_ideas: { type: 'text', max: 5000, label: 'Ideias de melhoria' },
  upsell_done_at: { type: 'date', label: 'Venda extra oferecida em' },
};

const get = (leadId) => db.prepare('SELECT * FROM postsale WHERE lead_id = ?').get(leadId);

function upsert(leadId, data) {
  const cols = Object.keys(data);
  if (!get(leadId)) db.prepare('INSERT INTO postsale (lead_id) VALUES (?)').run(leadId);
  if (cols.length) db.prepare(`UPDATE postsale SET ${cols.map((c) => `${c} = ?`).join(', ')} WHERE lead_id = ?`).run(...cols.map((c) => data[c]), leadId);
}

// Ao concluir: sugere a data da venda extra se ainda não houver
leadsService.onStatusChange(({ lead, to, occurredAt }) => {
  if (to !== 'concluido') return;
  if (!get(lead.id)?.upsell_date) upsert(lead.id, { upsell_date: addMonths(occurredAt.slice(0, 10), config.defaults.upsellAfterMonths) });
});

const router = express.Router();

router.get('/leads/:id/postsale', (req, res) => {
  const leadId = parseId(req.params.id);
  if (!leadsRepo.get(leadId)) throw notFound('Lead não encontrado');
  res.json(get(leadId) || { lead_id: leadId });
});

router.put('/leads/:id/postsale', (req, res) => {
  const leadId = parseId(req.params.id);
  if (!leadsRepo.get(leadId)) throw notFound('Lead não encontrado');
  const data = validate(req.body, SPEC, { partial: true });
  // "Fecharia" sem valor: aceita limpar
  if (req.body.would_rehire === '' || req.body.would_rehire === null) data.would_rehire = null;
  upsert(leadId, data);
  res.json(get(leadId));
});

module.exports = { name: 'postsale', mount: '/api', router, get };
