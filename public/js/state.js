// Estado global simples: metadados do domínio (vindos do servidor) e preferências.
import { api } from './api.js';

export const state = {
  meta: null,
  niches: [],
};

export async function loadMeta() {
  const [meta, niches, siteTypes] = await Promise.all([api.get('/meta'), api.get('/niches'), api.get('/site-types').catch(() => [])]);
  state.meta = meta;
  state.niches = niches;
  state.siteTypes = siteTypes;
  return meta;
}

export async function reloadNiches() {
  state.niches = await api.get('/niches');
  return state.niches;
}

// Acesso rápido a listas do domínio
export const domain = () => state.meta.domain;
export const statusOf = (key) => domain().statuses.find((s) => s.key === key);
export const labelOf = (listName, key) => domain()[listName]?.find((o) => o.key === key)?.label ?? key ?? '—';
export const nicheName = (id) => state.niches.find((n) => n.id === Number(id))?.name ?? '—';

// Preferências locais
export const prefs = {
  get(key, fallback) {
    try { return JSON.parse(localStorage.getItem(`crm.${key}`)) ?? fallback; } catch { return fallback; }
  },
  set(key, value) { localStorage.setItem(`crm.${key}`, JSON.stringify(value)); },
};

export function toggleTheme() {
  const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = next;
  localStorage.setItem('crm.theme', next);
  window.dispatchEvent(new CustomEvent('themechange', { detail: next }));
}
