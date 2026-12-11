import { esc } from '../util.js';

export function toast(message, { type = 'info', ms = 3000 } = {}) {
  const box = document.getElementById('toasts');
  const el = document.createElement('div');
  el.className = `toast ${type === 'error' ? 'error' : ''}`;
  el.innerHTML = esc(message);
  box.appendChild(el);
  setTimeout(() => el.remove(), type === 'error' ? ms + 2000 : ms);
}

export const toastError = (err) => toast(err?.message || String(err), { type: 'error' });
