import { esc } from '../util.js';
import { domain, statusOf } from '../state.js';

export function statusBadge(key, { short = true } = {}) {
  const s = statusOf(key);
  if (!s) return `<span class="badge">${esc(key)}</span>`;
  return `<span class="badge"><span class="dot ${s.color}"></span>${esc(short ? s.short : s.label)}</span>`;
}

export function statusOptions(selected, only) {
  return domain().statuses
    .filter((s) => !only || only.includes(s.key))
    .map((s) => `<option value="${s.key}" ${s.key === selected ? 'selected' : ''}>${esc(s.label)}</option>`)
    .join('');
}

// <option>s genéricas para listas do domínio ({ key, label })
export function options(list, selected, { empty } = {}) {
  const head = empty !== undefined ? `<option value="">${esc(empty)}</option>` : '';
  return head + list
    .map((o) => `<option value="${esc(o.key ?? o.id)}" ${String(o.key ?? o.id) === String(selected ?? '') ? 'selected' : ''}>${esc(o.label ?? o.name)}</option>`)
    .join('');
}
