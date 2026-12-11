// Linha do tempo do lead: lista de eventos com edição de data e registro manual.
import { api } from '../api.js';
import { esc, h, fmtDateTime, toInputDateTime, nowLocalIso } from '../util.js';
import { domain, statusOf } from '../state.js';
import { icon } from './icons.js';
import { openModal, confirmDialog } from './modal.js';
import { toast } from './toast.js';

const MILESTONE_LABELS = {
  aguardando_resposta: 'Mensagem enviada – aguardando resposta',
  vai_olhar_demo: 'Cliente vai olhar a demo',
  em_negociacao: 'Início da negociação',
  fechado: 'Fechado',
  recusado: 'Recusado',
  concluido: 'Concluído',
  nao_contatado: 'Voltou para "não contatado"',
};

function describe(ev, ctx) {
  const d = domain();
  const st = (k) => statusOf(k)?.short ?? k;
  switch (ev.type) {
    case 'status_change': {
      if (!ev.from_status) {
        return {
          title: 'Entrou no funil',
          text: ev.to_status !== 'nao_contatado' ? `Status inicial: ${st(ev.to_status)}` : '',
          marker: 'accent',
        };
      }
      let title = MILESTONE_LABELS[ev.to_status] || `Status: ${st(ev.to_status)}`;
      if (ev.to_status === 'aguardando_resposta' && !ctx.seenFirstContact) {
        title = 'Primeiro contato';
        ctx.seenFirstContact = true;
      }
      const marker = ev.to_status === 'fechado' || ev.to_status === 'concluido' ? 'green' : ev.to_status === 'recusado' ? 'red' : 'accent';
      return { title, text: `${st(ev.from_status)} → ${st(ev.to_status)}`, marker };
    }
    case 'message_sent': {
      const typeLabel = d.templateTypes.find((t) => t.key === ev.meta?.template_type)?.label;
      const channel = { whatsapp: 'via WhatsApp', copiado: 'copiada e enviada', manual: '' }[ev.meta?.channel] || '';
      return {
        title: typeLabel === 'Reenvio' ? 'Reenvio de mensagem' : `Mensagem enviada${typeLabel ? ` · ${typeLabel}` : ''}`,
        text: [ev.meta?.template_name ? `Modelo: ${ev.meta.template_name}` : 'Texto livre', channel].filter(Boolean).join(' · '),
        marker: 'accent',
      };
    }
    case 'demo_published':
      return { title: 'Demo publicada', text: ev.meta?.url || '' };
    case 'change_requested':
      return { title: 'Ponto de mudança anotado', text: ev.meta?.text || '' };
    case 'change_delivered':
      return { title: 'Ponto de mudança feito', text: ev.meta?.text || '', marker: 'green' };
    case 'project_delivered':
      return { title: 'Projeto entregue', text: ev.meta?.pending_items ? `Com ${ev.meta.pending_items} item(ns) do checklist pendente(s)` : 'Checklist completo', marker: 'green' };
    case 'prompt_generated':
      return { title: 'Prompt gerado', text: [ev.meta?.template_name ? `Modelo: ${ev.meta.template_name}` : '', ev.meta?.site_type].filter(Boolean).join(' · ') };
    case 'folder_saved_drive':
      return { title: 'Pasta salva no Drive', text: ev.meta?.drive_path || 'Pasta local pode ser apagada', marker: 'green' };
    case 'demo_taken_down':
      return { title: 'Demo tirada do ar', text: ev.meta?.url || '' };
    case 'client_response':
      return { title: 'Resposta do cliente', text: ev.meta?.auto ? 'Registrada automaticamente pela mudança de status' : ev.meta?.text || '' };
    default:
      return { title: d.eventTypes[ev.type]?.label || ev.type, text: ev.meta?.text || '' };
  }
}

export function renderTimeline(container, events, { onChange } = {}) {
  const manual = domain().eventTypes;
  if (!events.length) {
    container.innerHTML = '<div class="empty small">Nenhum evento registrado.</div>';
    return;
  }
  const ctx = { seenFirstContact: false };
  const items = events.map((ev) => {
    const info = describe(ev, ctx);
    const canDelete = manual[ev.type]?.manual;
    return `
      <li class="tl-item" data-id="${ev.id}">
        <span class="tl-marker ${info.marker || ''}"></span>
        <div class="grow">
          <div class="tl-title">${esc(info.title)}</div>
          ${info.text ? `<div class="tl-text">${esc(info.text)}</div>` : ''}
          <div class="tl-date">${fmtDateTime(ev.occurred_at)}</div>
        </div>
        <div class="tl-actions">
          <button class="btn btn-ghost btn-icon btn-sm" data-edit title="Editar data">${icon('edit')}</button>
          ${canDelete ? `<button class="btn btn-ghost btn-icon btn-sm" data-del title="Excluir">${icon('trash')}</button>` : ''}
        </div>
      </li>`;
  });
  container.innerHTML = `<ul class="timeline">${items.join('')}</ul>`;

  container.querySelectorAll('[data-edit]').forEach((btn) => btn.addEventListener('click', () => {
    const ev = events.find((e) => e.id === Number(btn.closest('[data-id]').dataset.id));
    editEvent(ev).then((changed) => changed && onChange?.());
  }));
  container.querySelectorAll('[data-del]').forEach((btn) => btn.addEventListener('click', async () => {
    const id = Number(btn.closest('[data-id]').dataset.id);
    if (!(await confirmDialog({ title: 'Excluir evento', message: 'Excluir este registro da linha do tempo?', confirmLabel: 'Excluir', danger: true }))) return;
    await api.del(`/events/${id}`);
    toast('Evento excluído');
    onChange?.();
  }));
}

function editEvent(ev) {
  const isManual = domain().eventTypes[ev.type]?.manual;
  const body = h(`
    <div class="stack">
      <div class="field">
        <label>Data e hora</label>
        <input class="input" type="datetime-local" name="occurred_at" required value="${toInputDateTime(ev.occurred_at)}">
        <span class="hint">Use quando atualizar o status depois do acontecido.</span>
      </div>
      ${isManual ? `
      <div class="field">
        <label>Texto</label>
        <textarea class="textarea" name="text" rows="3">${esc(ev.meta?.text)}</textarea>
      </div>` : ''}
    </div>`);
  return openModal({
    title: 'Editar evento',
    body,
    size: 'sm',
    onSubmit: async (form) => {
      const payload = { occurred_at: form.elements.occurred_at.value };
      if (!payload.occurred_at) throw new Error('Informe a data');
      if (isManual) payload.text = form.elements.text.value;
      await api.patch(`/events/${ev.id}`, payload);
      toast('Data atualizada');
      return true;
    },
  }).done;
}

// Modal para registrar evento manual (anotação, contato, resposta do cliente)
export function addEventDialog(leadId) {
  const types = Object.entries(domain().eventTypes).filter(([, t]) => t.manual);
  const body = h(`
    <div class="stack">
      <div class="field">
        <label>Tipo</label>
        <select class="select" name="type">${types.map(([k, t]) => `<option value="${k}">${esc(t.label)}</option>`).join('')}</select>
      </div>
      <div class="field">
        <label>Data e hora</label>
        <input class="input" type="datetime-local" name="occurred_at" value="${nowLocalIso()}">
      </div>
      <div class="field">
        <label>Texto (opcional)</label>
        <textarea class="textarea" name="text" rows="3"></textarea>
      </div>
    </div>`);
  return openModal({
    title: 'Registrar na linha do tempo',
    body,
    size: 'sm',
    submitLabel: 'Registrar',
    onSubmit: async (form) => {
      await api.post(`/leads/${leadId}/events`, {
        type: form.elements.type.value,
        occurred_at: form.elements.occurred_at.value,
        text: form.elements.text.value,
      });
      toast('Registrado');
      return true;
    },
  }).done;
}
