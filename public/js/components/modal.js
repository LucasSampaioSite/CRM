// Modal genérico.
// openModal({ title, description, body (html string ou Node), size, actions, onSubmit })
//  - Se onSubmit for dado, o corpo vira um <form>; retornar false mantém o modal aberto.
//  - Retorna { el, close, done: Promise<valor passado a close()> }.
import { esc, h } from '../util.js';
import { toastError } from './toast.js';

export function openModal({ title, description, body = '', size = '', submitLabel = 'Salvar', cancelLabel = 'Cancelar', danger = false, onSubmit, footer = true } = {}) {
  const backdrop = h(`
    <div class="modal-backdrop">
      <form class="modal ${size ? `modal-${size}` : ''}" novalidate>
        <div class="modal-header">
          <h2>${esc(title)}</h2>
          ${description ? `<p>${esc(description)}</p>` : ''}
        </div>
        <div class="modal-body"></div>
        ${footer ? `
        <div class="modal-footer">
          <button type="button" class="btn" data-cancel>${esc(cancelLabel)}</button>
          ${onSubmit ? `<button type="submit" class="btn ${danger ? 'btn-danger' : 'btn-primary'}">${esc(submitLabel)}</button>` : ''}
        </div>` : ''}
      </form>
    </div>`);

  const form = backdrop.querySelector('form');
  const bodyEl = backdrop.querySelector('.modal-body');
  if (typeof body === 'string') bodyEl.innerHTML = body;
  else if (body) bodyEl.appendChild(body);
  if (!body) bodyEl.remove();

  let resolve;
  const done = new Promise((r) => { resolve = r; });

  const onKey = (e) => { if (e.key === 'Escape') close(undefined); };
  function close(value) {
    document.removeEventListener('keydown', onKey);
    backdrop.remove();
    resolve(value);
  }

  backdrop.addEventListener('mousedown', (e) => { if (e.target === backdrop) close(undefined); });
  backdrop.querySelector('[data-cancel]')?.addEventListener('click', () => close(undefined));
  document.addEventListener('keydown', onKey);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!onSubmit) return;
    const btn = form.querySelector('button[type=submit]');
    btn.disabled = true;
    try {
      const result = await onSubmit(form);
      if (result !== false) close(result ?? true);
    } catch (err) {
      toastError(err);
    } finally {
      btn.disabled = false;
    }
  });

  document.body.appendChild(backdrop);
  setTimeout(() => form.querySelector('input:not([type=hidden]), select, textarea')?.focus(), 0);
  return { el: backdrop, form, close, done };
}

export function confirmDialog({ title, message, confirmLabel = 'Confirmar', danger = false }) {
  return openModal({
    title,
    body: `<p class="muted" style="margin:0">${esc(message)}</p>`,
    size: 'sm',
    submitLabel: confirmLabel,
    danger,
    onSubmit: () => true,
  }).done.then((v) => v === true);
}
