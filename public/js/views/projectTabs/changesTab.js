// Aba "Pontos de mudança" do projeto: o que o cliente pediu para mudar (na demo ou
// depois de fechar), anotado para ter à mão na hora de editar. Prazo opcional
// (gera alerta), marcar como feito, copiar os pendentes.
import { api } from '../../api.js';
import { esc, h, fmtDate, fmtDateTime, daysSince, nowLocalIso, toInputDateTime, copyText } from '../../util.js';
import { icon } from '../../components/icons.js';
import { openModal, confirmDialog } from '../../components/modal.js';
import { toast, toastError } from '../../components/toast.js';

// Prazo: atrasado / vence em até 2 dias / ok
function dueBadge(c) {
  if (c.done || !c.due_date) return '';
  const left = -daysSince(c.due_date);
  if (left < 0) return `<span class="badge danger">Atrasado ${-left} dia(s)</span>`;
  if (left <= 2) return `<span class="badge warn">${left === 0 ? 'Vence hoje' : left === 1 ? 'Vence amanhã' : 'Vence em 2 dias'}</span>`;
  return `<span class="badge">Prazo ${fmtDate(c.due_date)}</span>`;
}

// Pedido na demo (antes de fechar) ou no projeto (depois de fechar)
const phaseOf = (c, lead) => (lead.closed_at && c.requested_at >= lead.closed_at ? 'no projeto' : 'na demo');

export async function renderChangesTab(body, ctx) {
  const lead = ctx.lead;
  const changes = await api.get(`/leads/${lead.id}/changes`);
  const pending = changes.filter((c) => !c.done);
  const done = changes.filter((c) => c.done);

  // ---------- Anotar ----------
  const form = h(`
    <form class="card" novalidate>
      <div class="card-header"><h3>Anotar ponto de mudança</h3><span class="small faint">Ctrl+Enter para anotar</span></div>
      <div class="card-body stack">
        <textarea class="textarea" name="description" rows="3" placeholder="O que o cliente pediu para mudar. Ex.: trocar a foto do topo pela da fachada; WhatsApp no rodapé também"></textarea>
        <div class="row wrap" style="gap:12px;align-items:flex-end">
          <div class="field"><label>Pedido em</label><input class="input" type="datetime-local" name="requested_at" value="${nowLocalIso()}"></div>
          <div class="field"><label>Prazo <span class="faint">(opcional)</span></label><input class="input" type="date" name="due_date"></div>
          <div class="grow"></div>
          <button type="submit" class="btn btn-primary">${icon('plus')} Anotar</button>
        </div>
      </div>
    </form>`);
  body.appendChild(form);
  const submit = async () => {
    const description = form.elements.description.value.trim();
    if (!description) { form.elements.description.focus(); return; }
    try {
      await api.post(`/leads/${lead.id}/changes`, { description, requested_at: form.elements.requested_at.value, due_date: form.elements.due_date.value });
      toast('Ponto de mudança anotado');
      ctx.refreshAll();
    } catch (err) { toastError(err); }
  };
  form.addEventListener('submit', (e) => { e.preventDefault(); submit(); });
  form.elements.description.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); submit(); } });

  // ---------- Listas ----------
  const item = (c) => `
    <li class="list-item ${c.done ? 'inactive' : ''}" data-id="${c.id}" style="align-items:flex-start">
      <input type="checkbox" class="check" data-done ${c.done ? 'checked' : ''} title="${c.done ? 'Marcar como pendente' : 'Marcar como feito'}">
      <div class="grow" style="min-width:0">
        <div class="${c.done ? 'strike' : ''}" style="white-space:pre-wrap">${esc(c.description)}</div>
        <div class="small faint">Pedido em ${fmtDateTime(c.requested_at)} · ${phaseOf(c, lead)}${c.done ? ` · feito em ${fmtDateTime(c.delivered_at)}` : ''}</div>
      </div>
      ${dueBadge(c)}
      <button class="btn btn-ghost btn-icon btn-sm" data-edit title="Editar">${icon('edit')}</button>
      <button class="btn btn-ghost btn-icon btn-sm" data-del title="Excluir">${icon('trash')}</button>
    </li>`;

  const list = h(`
    <div>
      <div class="card" style="margin-top:16px">
        <div class="card-header"><h3>Pendentes <span class="muted" style="font-weight:500">${pending.length}</span></h3>
          ${pending.length ? '<button class="btn btn-sm" data-copy title="Copia a lista para colar no editor ou num prompt">Copiar pendentes</button>' : ''}
        </div>
        ${pending.length ? `<ul class="list">${pending.map(item).join('')}</ul>` : '<div class="empty small">Nada pendente. Anote acima o que o cliente pedir para mudar.</div>'}
      </div>
      ${done.length ? `
      <details class="card" style="margin-top:16px">
        <summary class="card-header" style="cursor:pointer"><h3>Feitos <span class="muted" style="font-weight:500">${done.length}</span></h3></summary>
        <ul class="list">${done.map(item).join('')}</ul>
      </details>` : ''}
    </div>`);
  body.appendChild(list);

  const byEl = (el) => changes.find((c) => c.id === Number(el.closest('[data-id]').dataset.id));
  list.querySelector('[data-copy]')?.addEventListener('click', async () => {
    const text = pending.map((c) => `- ${c.description.replace(/\n+/g, ' ')}${c.due_date ? ` (prazo ${fmtDate(c.due_date)})` : ''}`).join('\n');
    if (await copyText(`Pontos de mudança pedidos pelo cliente (${lead.business_name}):\n${text}`)) toast('Lista copiada'); else toastError('Não foi possível copiar');
  });
  list.querySelectorAll('[data-done]').forEach((b) => b.addEventListener('change', async () => {
    await api.patch(`/changes/${byEl(b).id}`, { done: b.checked });
    toast(b.checked ? 'Marcado como feito' : 'Voltou para pendentes');
    ctx.refreshAll();
  }));
  list.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', async () => { if (await changeDialog(lead, byEl(b))) ctx.refreshAll(); }));
  list.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', async () => {
    if (!(await confirmDialog({ title: 'Excluir ponto de mudança', message: 'Excluir este ponto (e seus registros na linha do tempo)?', confirmLabel: 'Excluir', danger: true }))) return;
    await api.del(`/changes/${byEl(b).id}`);
    toast('Ponto de mudança excluído');
    ctx.refreshAll();
  }));
}

function changeDialog(lead, change) {
  const body = h(`
    <div class="stack">
      <div class="field">
        <label class="req">O que o cliente pediu</label>
        <textarea class="textarea" name="description" rows="4">${esc(change.description)}</textarea>
      </div>
      <div class="form-grid">
        <div class="field"><label>Pedido em</label><input class="input" type="datetime-local" name="requested_at" value="${toInputDateTime(change.requested_at)}"></div>
        <div class="field"><label>Prazo</label><input class="input" type="date" name="due_date" value="${esc(change.due_date || '')}"></div>
        ${change.done ? `<div class="field"><label>Feito em</label><input class="input" type="datetime-local" name="delivered_at" value="${toInputDateTime(change.delivered_at)}"></div>` : ''}
      </div>
    </div>`);
  return openModal({
    title: 'Editar ponto de mudança',
    description: lead.business_name,
    body,
    onSubmit: async (form) => {
      const payload = {
        description: form.elements.description.value.trim(),
        requested_at: form.elements.requested_at.value,
        due_date: form.elements.due_date.value,
      };
      if (!payload.description) throw new Error('Descreva o ponto de mudança');
      if (change.done && form.elements.delivered_at.value) payload.delivered_at = form.elements.delivered_at.value;
      await api.patch(`/changes/${change.id}`, payload);
      toast('Ponto de mudança salvo');
      return true;
    },
  }).done;
}
