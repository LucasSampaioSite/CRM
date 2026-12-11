// Card da aba Fechamento: custos do projeto e resultado (faturamento, custos,
// lucro, horas e valor da hora).
import { api } from '../../api.js';
import { esc, h, fmtMoney, fmtDate } from '../../util.js';
import { labelOf } from '../../state.js';
import { icon } from '../../components/icons.js';
import { costDialog } from '../../components/costDialog.js';
import { confirmDialog } from '../../components/modal.js';
import { fmtDuration } from '../../components/timer.js';
import { toast } from '../../components/toast.js';

export async function renderCostsCard(body, ctx) {
  const lead = ctx.lead;
  const [costs, result] = await Promise.all([api.get(`/costs?lead_id=${lead.id}`), api.get(`/leads/${lead.id}/finance`)]);
  const r = result || { revenue_cents: lead.final_value_cents, costs_cents: 0, profit_cents: lead.final_value_cents, minutes: 0, hourly_cents: null };
  const stat = (label, value, cls = '') => `<div class="stat"><div class="label">${label}</div><div class="value ${cls}">${value}</div></div>`;

  const card = h(`
    <div class="card" style="margin-top:16px">
      <div class="card-header"><h3>Custos e resultado</h3>
        <button class="btn btn-sm" data-add>${icon('plus')} Novo custo</button>
      </div>
      <div class="card-body stat-grid">
        ${stat('Faturamento', fmtMoney(r.revenue_cents))}
        ${stat('Custos', fmtMoney(r.costs_cents))}
        ${stat('Lucro', fmtMoney(r.profit_cents), r.profit_cents < 0 ? 'neg' : '')}
        ${stat('Horas', r.minutes ? fmtDuration(r.minutes) : '—')}
        ${stat('Valor da hora', r.hourly_cents === null ? '—' : `${fmtMoney(r.hourly_cents)}/h`)}
      </div>
      ${costs.length ? `<ul class="list" style="border-top:1px solid var(--border)">${costs.map((c) => `
        <li class="list-item" data-id="${c.id}">
          <div class="grow">
            <div>${esc(c.description || labelOf('costCategories', c.category))}</div>
            <div class="small faint">${esc(labelOf('costCategories', c.category))} · ${fmtDate(c.date)}${c.recurring_monthly ? ` · todo mês${c.recurring_until ? ` até ${fmtDate(c.recurring_until)}` : ''}` : ''}</div>
          </div>
          <span class="num">${fmtMoney(c.amount_cents)}${c.recurring_monthly ? '<span class="faint">/mês</span>' : ''}</span>
          <button class="btn btn-ghost btn-icon btn-sm" data-edit title="Editar">${icon('edit')}</button>
          <button class="btn btn-ghost btn-icon btn-sm" data-del title="Excluir">${icon('trash')}</button>
        </li>`).join('')}</ul>` : '<div class="small faint" style="padding:0 16px 14px">Nenhum custo lançado (domínio, taxa do cartão/link, ferramentas…).</div>'}
    </div>`);
  body.appendChild(card);

  const byEl = (el) => costs.find((c) => c.id === Number(el.closest('[data-id]').dataset.id));
  card.querySelector('[data-add]').addEventListener('click', async () => {
    if (await costDialog({ leadId: lead.id, leadName: lead.business_name })) ctx.refreshAll();
  });
  card.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', async () => {
    if (await costDialog({ cost: byEl(b), leadId: lead.id, leadName: lead.business_name })) ctx.refreshAll();
  }));
  card.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', async () => {
    if (!(await confirmDialog({ title: 'Excluir custo', message: 'Excluir este custo?', confirmLabel: 'Excluir', danger: true }))) return;
    await api.del(`/costs/${byEl(b).id}`);
    toast('Custo excluído');
    ctx.refreshAll();
  }));
}
