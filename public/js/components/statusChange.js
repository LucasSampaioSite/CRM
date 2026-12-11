// Diálogo de mudança de status.
// - Data/hora editável (para registrar depois do acontecido)
// - Fechado: valor final, pagamento, suporte
// - Recusado: etapa, motivo, recontato futuro (sugere +3 meses para preço / "agora não")
// - Fechado/Recusado: lembrete para preencher os aprendizados
import { api } from '../api.js';
import { esc, h, nowLocalIso, moneyInput, parseMoney, parseLocal, fmtDate } from '../util.js';
import { domain, statusOf, state } from '../state.js';
import { options } from './status.js';
import { openModal } from './modal.js';
import { toast } from './toast.js';

const pad = (n) => String(n).padStart(2, '0');
const isoDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

function addToDate(dateTimeIso, { days = 0, months = 0 }) {
  const d = parseLocal(dateTimeIso) || new Date();
  d.setMonth(d.getMonth() + months);
  d.setDate(d.getDate() + days);
  return isoDate(d);
}

export function changeStatusDialog(lead, targetStatus) {
  const d = domain();
  const defaults = state.meta.defaults;
  const statuses = d.statuses.filter((s) => s.key !== lead.status);
  const initial = targetStatus && targetStatus !== lead.status ? targetStatus : statuses[0].key;
  const suggestedStage = d.refusalStageByStatus[lead.status] || 'antes_demo';
  const reasonsWithSuggestion = d.refusalReasons.filter((r) => r.suggestRecontact).map((r) => r.key);

  const body = h(`
    <div class="stack">
      <div class="form-grid">
        <div class="field">
          <label>Novo status</label>
          <select class="select" name="status">
            ${statuses.map((s) => `<option value="${s.key}" ${s.key === initial ? 'selected' : ''}>${esc(s.label)}</option>`).join('')}
          </select>
        </div>
        <div class="field">
          <label>Data e hora</label>
          <input class="input" type="datetime-local" name="occurred_at" value="${nowLocalIso()}">
        </div>
      </div>

      <section class="stack" data-section="fechado">
        <div class="divider" style="margin:4px 0"></div>
        <h3 class="section-title">Fechamento</h3>
        <div class="form-grid">
          <div class="field">
            <label class="req">Valor final</label>
            <div class="input-group"><span class="addon">R$</span>
              <input class="input num" name="final_value" inputmode="decimal" value="${esc(moneyInput(lead.final_value_cents ?? lead.proposed_value_cents))}">
            </div>
          </div>
          <div class="field">
            <label>Forma de pagamento</label>
            <select class="select" name="payment_method">${options(d.paymentMethods, 'pix')}</select>
          </div>
          <div class="field" data-installments>
            <label>Nº de parcelas</label>
            <input class="input num" type="number" min="1" max="24" name="installments" value="1">
          </div>
          <div class="field">
            <label>Situação do pagamento</label>
            <select class="select" name="payment_status">${options(d.paymentStatuses, 'pendente')}</select>
          </div>
          <div class="field">
            <label>Dias de suporte</label>
            <input class="input num" type="number" min="0" name="support_days" value="${defaults.supportDays}">
            <span class="hint" data-support-until></span>
          </div>
        </div>
      </section>

      <section class="stack" data-section="recusado">
        <div class="divider" style="margin:4px 0"></div>
        <h3 class="section-title">Recusa</h3>
        <div class="form-grid">
          <div class="field">
            <label>Etapa da recusa</label>
            <select class="select" name="stage">${options(d.refusalStages, suggestedStage)}</select>
          </div>
          <div class="field">
            <label class="req">Motivo</label>
            <select class="select" name="reason">${options(d.refusalReasons, '', { empty: 'Selecione…' })}</select>
          </div>
          <div class="field span-2" data-reason-other>
            <label class="req">Qual motivo?</label>
            <input class="input" name="reason_other" maxlength="300">
          </div>
          <div class="field">
            <label>Recontato futuro (opcional)</label>
            <input class="input" type="date" name="recontact_date">
            <span class="hint" data-recontact-hint></span>
          </div>
        </div>
      </section>

      <section class="stack" data-section="learnings">
        <div class="divider" style="margin:4px 0"></div>
        <h3 class="section-title">Aprendizados</h3>
        <div class="field">
          <textarea class="textarea" name="learnings" rows="4" placeholder="O que o cliente gostou, o que criticou, o que replicar nos próximos…">${esc(lead.learnings)}</textarea>
          <span class="hint">Se deixar em branco agora, fica um lembrete pendente para preencher depois.</span>
        </div>
      </section>
    </div>`);

  const f = (name) => body.querySelector(`[name=${name}]`);
  const show = (sel, on) => body.querySelector(sel).classList.toggle('hidden', !on);
  let recontactTouched = false;

  function sync() {
    const st = f('status').value;
    show('[data-section=fechado]', st === 'fechado');
    show('[data-section=recusado]', st === 'recusado');
    show('[data-section=learnings]', st === 'fechado' || st === 'recusado');
    show('[data-installments]', f('payment_method').value === 'cartao');
    show('[data-reason-other]', f('reason').value === 'outro');

    const days = Number(f('support_days').value) || 0;
    body.querySelector('[data-support-until]').textContent = `${days} dia(s) a partir da entrega do projeto`;

    // Sugestão de recontato
    const suggest = reasonsWithSuggestion.includes(f('reason').value);
    if (!recontactTouched) {
      f('recontact_date').value = suggest ? addToDate(f('occurred_at').value, { months: defaults.recontactSuggestMonths }) : '';
    }
    body.querySelector('[data-recontact-hint]').textContent = suggest
      ? `Sugestão: ${defaults.recontactSuggestMonths} meses depois da recusa.`
      : '';
  }

  ['status', 'payment_method', 'reason', 'occurred_at', 'support_days'].forEach((n) => {
    f(n).addEventListener('change', sync);
    f(n).addEventListener('input', sync);
  });
  f('recontact_date').addEventListener('input', () => { recontactTouched = true; });
  sync();

  return openModal({
    title: 'Alterar status',
    description: `${lead.business_name} · atual: ${statusOf(lead.status)?.label}`,
    body,
    submitLabel: 'Confirmar',
    onSubmit: async () => {
      const status = f('status').value;
      const payload = { status, occurred_at: f('occurred_at').value };

      if (status === 'fechado') {
        const cents = parseMoney(f('final_value').value);
        if (cents === null || Number.isNaN(cents)) throw new Error('Informe um valor final válido');
        payload.deal = {
          final_value_cents: cents,
          payment_method: f('payment_method').value,
          installments: f('payment_method').value === 'cartao' ? Number(f('installments').value) || 1 : null,
          payment_status: f('payment_status').value,
          support_days: Number(f('support_days').value),
        };
      }
      if (status === 'recusado') {
        if (!f('reason').value) throw new Error('Selecione o motivo da recusa');
        payload.refusal = {
          stage: f('stage').value,
          reason: f('reason').value,
          reason_other: f('reason_other').value,
          recontact_date: f('recontact_date').value,
        };
      }
      if (status === 'fechado' || status === 'recusado') payload.learnings = f('learnings').value;

      const updated = await api.post(`/leads/${lead.id}/status`, payload);
      toast(`Status alterado para "${statusOf(updated.status).short}"`);
      return updated;
    },
  }).done;
}

// Mudança rápida (arrastar no funil): status simples mudam na hora, com a data atual;
// Fechado e Recusado abrem o diálogo, pois precisam de dados extras.
export async function quickChangeStatus(lead, targetStatus) {
  if (['fechado', 'recusado'].includes(targetStatus)) return changeStatusDialog(lead, targetStatus);
  const updated = await api.post(`/leads/${lead.id}/status`, { status: targetStatus });
  toast(`${lead.business_name}: "${statusOf(updated.status).short}". A data pode ser ajustada na linha do tempo.`);
  return updated;
}
