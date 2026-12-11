// Aba "Checklist e entrega" do projeto (só para leads fechados): checklist de
// entrega com modelo padrão e marcação de "entregue" (avisa se houver pendências).
import { api } from '../../api.js';
import { esc, h, fmtDate } from '../../util.js';
import { icon } from '../../components/icons.js';
import { confirmDialog } from '../../components/modal.js';
import { toast, toastError } from '../../components/toast.js';

export async function renderDeliveryTab(body, ctx) {
  const lead = ctx.lead;
  if (!lead.closed_at) {
    body.appendChild(h('<div class="card"><div class="empty"><h3>Projeto ainda não fechado</h3><p>O checklist de entrega é criado quando o lead passa para Fechado.</p></div></div>'));
    return;
  }
  const [deal, changes, checklist] = await Promise.all([
    api.get(`/leads/${lead.id}/deal`), api.get(`/leads/${lead.id}/changes`), api.get(`/leads/${lead.id}/checklist`),
  ]);
  const pendingItems = checklist.filter((i) => !i.done);
  const pendingChanges = changes.filter((c) => !c.done);

  // ---------- Entrega ----------
  const delivery = h(`
    <div class="card">
      <div class="card-header"><h3>Entrega</h3>
        ${deal.delivered_at ? `<span class="badge ok">Entregue em ${fmtDate(deal.delivered_at)}</span>` : '<span class="badge">Não entregue</span>'}
      </div>
      <div class="card-body row wrap between">
        <div class="small muted">${[
          pendingItems.length ? `${pendingItems.length} item(ns) do checklist pendente(s)` : 'Checklist completo',
          pendingChanges.length ? `${pendingChanges.length} ponto(s) de mudança pendente(s)` : '',
        ].filter(Boolean).join(' · ')}.</div>
        <div class="row">
          ${deal.delivered_at
            ? '<button class="btn btn-sm btn-ghost" data-undeliver>Desfazer entrega</button>'
            : '<button class="btn btn-sm btn-primary" data-deliver>Marcar como entregue</button>'}
        </div>
      </div>
    </div>`);
  body.appendChild(delivery);
  delivery.querySelector('[data-deliver]')?.addEventListener('click', async () => {
    const missing = [
      ...pendingItems.map((i) => i.label),
      ...(pendingChanges.length ? [`${pendingChanges.length} ponto(s) de mudança`] : []),
    ];
    if (missing.length) {
      const ok = await confirmDialog({
        title: 'Há pendências',
        message: `Ainda faltam: ${missing.join('; ')}. Marcar como entregue mesmo assim?`,
        confirmLabel: 'Entregar mesmo assim',
        danger: true,
      });
      if (!ok) return;
    }
    await api.post(`/leads/${lead.id}/deliver`, {});
    toast('Projeto marcado como entregue');
    ctx.refreshAll();
  });
  delivery.querySelector('[data-undeliver]')?.addEventListener('click', async () => {
    await api.del(`/leads/${lead.id}/deliver`);
    toast('Entrega desfeita');
    ctx.refreshAll();
  });

  // ---------- Checklist ----------
  const done = checklist.length - pendingItems.length;
  const cl = h(`
    <div class="card" style="margin-top:16px">
      <div class="card-header"><h3>Checklist de entrega</h3><span class="small faint">${done}/${checklist.length}</span></div>
      <div class="progress" style="margin:0 16px"><div style="width:${checklist.length ? Math.round((done / checklist.length) * 100) : 0}%"></div></div>
      <ul class="list">${checklist.map((i) => `
        <li class="list-item" data-id="${i.id}">
          <label class="checkbox grow" style="color:var(--text)"><input type="checkbox" data-check ${i.done ? 'checked' : ''}> <span class="${i.done ? 'strike' : ''}">${esc(i.label)}</span></label>
          ${i.done_at ? `<span class="small faint">${fmtDate(i.done_at)}</span>` : ''}
          <button class="btn btn-ghost btn-icon btn-sm" data-del-item title="Remover item">${icon('x')}</button>
        </li>`).join('')}</ul>
      <form class="card-footer" data-add-item style="justify-content:flex-start">
        <input class="input grow" name="label" maxlength="200" placeholder="Adicionar item a este checklist">
        <button class="btn btn-sm" type="submit">${icon('plus')} Adicionar</button>
      </form>
    </div>`);
  body.appendChild(cl);
  const itemId = (el) => Number(el.closest('[data-id]').dataset.id);
  cl.querySelectorAll('[data-check]').forEach((b) => b.addEventListener('change', async () => {
    await api.patch(`/checklist/${itemId(b)}`, { done: b.checked });
    ctx.refreshAll();
  }));
  cl.querySelectorAll('[data-del-item]').forEach((b) => b.addEventListener('click', async () => {
    await api.del(`/checklist/${itemId(b)}`);
    ctx.refreshAll();
  }));
  cl.querySelector('[data-add-item]').addEventListener('submit', async (e) => {
    e.preventDefault();
    const label = e.target.elements.label.value.trim();
    if (!label) return;
    try { await api.post(`/leads/${lead.id}/checklist`, { label }); ctx.refreshAll(); } catch (err) { toastError(err); }
  });
}
