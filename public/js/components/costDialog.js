// Diálogo de custo (novo/editar). Usado no Financeiro e na aba Fechamento do lead.
// leadId fixo (aba do lead) ou escolha entre "Custo geral" e os projetos fechados.
import { api } from '../api.js';
import { esc, h, moneyInput, parseMoney } from '../util.js';
import { domain } from '../state.js';
import { options } from './status.js';
import { openModal } from './modal.js';
import { toast } from './toast.js';

const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export async function costDialog({ cost = null, leadId = null, leadName = '' } = {}) {
  const fixedLead = leadId !== null;
  const projects = fixedLead ? [] : (await api.get('/leads?status=fechado,concluido&archived=1')).items;
  const current = cost?.lead_id ?? (fixedLead ? leadId : '');
  const body = h(`
    <div class="form-grid">
      ${fixedLead ? '' : `
      <div class="field span-2">
        <label>Ligado a</label>
        <select class="select" name="lead_id">
          <option value="">Custo geral (não ligado a um cliente)</option>
          ${projects.map((p) => `<option value="${p.id}" ${p.id === current ? 'selected' : ''}>${esc(p.business_name)}</option>`).join('')}
        </select>
      </div>`}
      <div class="field">
        <label>Categoria</label>
        <select class="select" name="category">${options(domain().costCategories, cost?.category || 'dominio')}</select>
      </div>
      <div class="field">
        <label class="req">Valor</label>
        <div class="input-group"><span class="addon">R$</span><input class="input num" name="amount" inputmode="decimal" value="${esc(moneyInput(cost?.amount_cents))}"></div>
      </div>
      <div class="field span-2">
        <label>Descrição</label>
        <input class="input" name="description" maxlength="200" value="${esc(cost?.description || '')}" placeholder="Ex.: domínio .com.br, assinatura do Netlify">
      </div>
      <div class="field">
        <label data-date-label>Data</label>
        <input class="input" type="date" name="date" value="${esc(cost?.date || todayIso())}">
      </div>
      <div class="field" style="justify-content:flex-end">
        <label class="checkbox"><input type="checkbox" name="recurring_monthly" ${cost?.recurring_monthly ? 'checked' : ''}> Repete todo mês</label>
      </div>
      <div class="field" data-until>
        <label>Repete até <span class="faint">(opcional)</span></label>
        <input class="input" type="date" name="recurring_until" value="${esc(cost?.recurring_until || '')}">
        <span class="hint">Vazio = continua até você encerrar.</span>
      </div>
    </div>`);

  const f = (n) => body.querySelector(`[name="${n}"]`);
  const sync = () => {
    const rec = f('recurring_monthly').checked;
    body.querySelector('[data-until]').classList.toggle('hidden', !rec);
    body.querySelector('[data-date-label]').textContent = rec ? 'Primeira cobrança' : 'Data';
  };
  f('recurring_monthly').addEventListener('change', sync);
  sync();

  return openModal({
    title: cost ? 'Editar custo' : 'Novo custo',
    description: fixedLead ? leadName : '',
    body,
    onSubmit: async () => {
      const cents = parseMoney(f('amount').value);
      if (!cents || Number.isNaN(cents) || cents <= 0) throw new Error('Informe um valor maior que zero');
      const payload = {
        lead_id: fixedLead ? leadId : (f('lead_id').value ? Number(f('lead_id').value) : null),
        category: f('category').value,
        description: f('description').value.trim(),
        amount_cents: cents,
        date: f('date').value,
        recurring_monthly: f('recurring_monthly').checked,
        recurring_until: f('recurring_monthly').checked ? f('recurring_until').value : '',
      };
      if (cost) await api.patch(`/costs/${cost.id}`, payload);
      else await api.post('/costs', payload);
      toast('Custo salvo');
      return true;
    },
  }).done;
}
