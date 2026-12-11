// Helpers da "casca" da aplicação usados pelas telas (navegação, título, ações da barra superior).
import { h } from './util.js';

export function navigate(hash, { replace = false, force = false } = {}) {
  if (location.hash === hash) {
    if (force) window.dispatchEvent(new HashChangeEvent('hashchange'));
    return;
  }
  if (replace) {
    history.replaceState(null, '', hash);
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  } else {
    location.hash = hash;
  }
}

export function setTitle(text) {
  document.getElementById('topbar-title').textContent = text;
  document.title = text ? `${text} · CRM de Leads` : 'CRM de Leads';
}

// Substitui os botões da barra superior; retorna o contêiner para ligar eventos
export function setTopbarActions(html) {
  const el = document.getElementById('topbar-actions');
  el.innerHTML = '';
  if (html) el.appendChild(h(`<div class="row">${html}</div>`));
  return el;
}
