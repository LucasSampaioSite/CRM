// Utilitários de formatação e DOM.

export function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// Cria um elemento a partir de HTML
export function h(html) {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  return t.content.firstElementChild;
}

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

// ---------- Dinheiro (centavos) ----------
const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const brl0 = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });

export function fmtMoney(cents, { compact = false } = {}) {
  if (cents === null || cents === undefined || cents === '') return '—';
  const v = cents / 100;
  return compact && Number.isInteger(v) ? brl0.format(v) : brl.format(v);
}

// Valor digitado ("1.234,50", "1234.5", "900") -> centavos (ou null)
export function parseMoney(text) {
  let s = String(text ?? '').trim().replace(/[R$\s]/g, '');
  if (!s) return null;
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
  const n = Number(s);
  return Number.isFinite(n) ? Math.round(n * 100) : NaN;
}

// Centavos -> texto para input ("1.234,50")
export function moneyInput(cents) {
  if (cents === null || cents === undefined) return '';
  return (cents / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

// ---------- Datas (ISO local 'YYYY-MM-DDTHH:MM:SS') ----------
const pad = (n) => String(n).padStart(2, '0');

export function parseLocal(iso) {
  if (!iso) return null;
  const [date, time = '00:00:00'] = String(iso).replace(' ', 'T').split('T');
  const [y, m, d] = date.split('-').map(Number);
  const [hh = 0, mm = 0, ss = 0] = time.split(':').map(Number);
  return new Date(y, m - 1, d, hh, mm, ss);
}

export function nowLocalIso() {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function fmtDate(iso) {
  const d = parseLocal(iso);
  return d ? d.toLocaleDateString('pt-BR') : '—';
}

export function fmtDateTime(iso) {
  const d = parseLocal(iso);
  if (!d) return '—';
  return `${d.toLocaleDateString('pt-BR')} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

// Valor para <input type="datetime-local">
export const toInputDateTime = (iso) => (iso ? String(iso).replace(' ', 'T').slice(0, 16) : '');

export function daysSince(iso) {
  const d = parseLocal(iso);
  if (!d) return null;
  const start = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((today - start) / 86400000);
}

export function fmtRelative(iso) {
  const n = daysSince(iso);
  if (n === null) return '—';
  if (n === 0) return 'hoje';
  if (n === 1) return 'ontem';
  if (n < 0) return n === -1 ? 'amanhã' : `em ${-n} dias`;
  return `há ${n} dias`;
}

// ---------- Contato ----------
// Limpa telefone colado/digitado: remove tudo que não é dígito, +55 e zeros à esquerda.
// Mesma regra do servidor (server/core/contact.js).
export function phoneDigits(value) {
  let d = String(value ?? '').replace(/\D/g, '');
  if (d.length > 11 && d.startsWith('55')) d = d.slice(2);
  return d.replace(/^0+/, '');
}

// Formata progressivamente: (99) 99999-9999 celular, (99) 9999-9999 fixo
export function maskPhone(value) {
  const d = phoneDigits(value);
  if (!d) return '';
  if (d.length > 11) return d; // não corta em silêncio: mostra os dígitos e o erro aparece
  if (d.length <= 2) return `(${d}`;
  if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
}

export function phoneError(value) {
  const d = phoneDigits(value);
  if (!d) return null;
  if (d.length < 10) return `Número incompleto: faltam ${10 - d.length} dígito(s) (DDD + número).`;
  if (d.length > 11) return 'Número longo demais: use DDD + número (até 11 dígitos).';
  return null;
}

export const fmtPhone = (digits) => (digits ? maskPhone(digits) : '');

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
export const emailError = (value) => {
  const v = String(value ?? '').trim();
  return v && !EMAIL_RE.test(v) ? 'E-mail em formato inválido (ex.: nome@dominio.com.br).' : null;
};

export function waLink(digits, text) {
  let d = String(digits || '').replace(/\D/g, '');
  if (!d) return null;
  if (d.length <= 11) d = `55${d}`;
  return `https://wa.me/${d}${text ? `?text=${encodeURIComponent(text)}` : ''}`;
}

export const igLink = (handle) => (handle ? `https://instagram.com/${encodeURIComponent(handle)}` : null);

export function externalUrl(url) {
  if (!url) return null;
  return /^https?:\/\//i.test(url) ? url : `https://${url}`;
}

// Copia texto para a área de transferência; usa um método alternativo se a API
// moderna falhar (ex.: página sem foco). Retorna true/false.
export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;top:-1000px;opacity:0';
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    ta.remove();
    return ok;
  }
}

export function debounce(fn, ms = 250) {
  let t;
  return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
}

// Lê os campos de um formulário em um objeto (inputs com name)
export function formData(form) {
  const out = {};
  for (const el of form.elements) {
    if (!el.name || el.disabled) continue;
    if (el.type === 'checkbox') out[el.name] = el.checked;
    else out[el.name] = el.value;
  }
  return out;
}
