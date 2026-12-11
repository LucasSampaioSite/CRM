// Fechamento: valor final, pagamento, suporte. Pontos de mudança, checklist e entrega: módulo delivery.
const express = require('express');
const db = require('../../db/connection');
const domain = require('../../config/domain');
const config = require('../../config/app');
const leadsService = require('../leads/service');
const { validate, parseId } = require('../../core/validate');
const { badRequest, notFound } = require('../../core/errors');
const { todayLocal } = require('../../core/dates');

const keys = (list) => list.map((o) => o.key);

const SPEC = {
  final_value_cents: { type: 'int', min: 0, label: 'Valor final' },
  payment_method: { type: 'enum', values: keys(domain.paymentMethods), label: 'Forma de pagamento' },
  installments: { type: 'int', min: 1, label: 'Parcelas' },
  payment_status: { type: 'enum', values: keys(domain.paymentStatuses), label: 'Situação do pagamento' },
  paid_at: { type: 'date', label: 'Data do pagamento' },
  support_days: { type: 'int', min: 0, label: 'Dias de suporte' },
  closed_at: { type: 'datetime', label: 'Data de fechamento' },
};

const get = (leadId) => db.prepare(`
  SELECT d.*,
    ${require('../leads/repository').SUPPORT_UNTIL_SQL('d')} AS support_until
  FROM deals d WHERE d.lead_id = ?
`).get(leadId);

function clean(data) {
  if (data.payment_method && data.payment_method !== 'cartao') data.installments = null;
  if (data.payment_status === 'pendente') data.paid_at = null;
  return data;
}

function upsert(leadId, data) {
  const cols = Object.keys(data);
  if (get(leadId)) {
    if (cols.length) db.prepare(`UPDATE deals SET ${cols.map((c) => `${c} = ?`).join(', ')} WHERE lead_id = ?`).run(...cols.map((c) => data[c]), leadId);
  } else {
    db.prepare(`INSERT INTO deals (lead_id, ${cols.join(', ')}) VALUES (?, ${cols.map(() => '?').join(', ')})`).run(leadId, ...cols.map((c) => data[c]));
  }
}

// Cria o checklist de entrega a partir do modelo, se o lead ainda não tiver
function ensureChecklist(leadId) {
  const has = db.prepare('SELECT COUNT(*) FROM checklist_items WHERE lead_id = ?').pluck().get(leadId);
  if (has) return;
  const items = db.prepare('SELECT label, sort_order FROM checklist_template ORDER BY sort_order').all();
  const ins = db.prepare('INSERT INTO checklist_items (lead_id, label, sort_order) VALUES (?, ?, ?)');
  for (const it of items) ins.run(leadId, it.label, it.sort_order);
}

leadsService.onStatusChange(({ lead, from, to, body, occurredAt }) => {
  if (to === 'fechado') {
    const data = clean(validate(body.deal || {}, SPEC));
    if (data.final_value_cents === undefined || data.final_value_cents === null) {
      throw badRequest('Informe o valor final do fechamento');
    }
    data.closed_at = occurredAt;
    data.payment_status = data.payment_status || 'pendente';
    if (data.payment_status === 'pago' && !data.paid_at) data.paid_at = occurredAt.slice(0, 10);
    if (data.support_days === undefined || data.support_days === null) data.support_days = config.defaults.supportDays;
    data.completed_at = null;
    upsert(lead.id, data);
    ensureChecklist(lead.id);
  }
  if (to === 'concluido') {
    if (!get(lead.id)) throw badRequest('Só é possível concluir um lead que foi fechado.');
    upsert(lead.id, { completed_at: occurredAt });
  }
  if (from === 'concluido' && to !== 'concluido' && get(lead.id)) {
    upsert(lead.id, { completed_at: null });
  }
});

const router = express.Router();

router.get('/leads/:id/deal', (req, res) => {
  const deal = get(parseId(req.params.id));
  if (!deal) throw notFound('Este lead não tem fechamento');
  res.json(deal);
});

router.patch('/leads/:id/deal', (req, res) => {
  const leadId = parseId(req.params.id);
  if (!get(leadId)) throw notFound('Este lead não tem fechamento');
  const data = clean(validate(req.body, SPEC, { partial: true }));
  if (data.payment_status === 'pago' && !data.paid_at && !get(leadId).paid_at) {
    data.paid_at = todayLocal();
  }
  upsert(leadId, data);
  res.json(get(leadId));
});

module.exports = { name: 'deals', mount: '/api', router, get };
