// Bootstrap: carrega metadados, monta o menu e faz o roteamento por hash.
import { loadMeta, toggleTheme } from './state.js';
import { api } from './api.js';
import { esc } from './util.js';
import { icon } from './components/icons.js';
import { toastError } from './components/toast.js';
import { setTitle } from './shell.js';
import * as dashboard from './views/dashboard.js';
import * as leads from './views/leads.js';
import * as leadDetail from './views/leadDetail.js';
import * as settings from './views/settings.js';
import * as funnel from './views/funnel.js';
import * as refused from './views/refused.js';
import * as messages from './views/messages.js';
import * as prompts from './views/prompts.js';
import * as projects from './views/projects.js';
import * as projectDetail from './views/projectDetail.js';
import * as completed from './views/completed.js';
import * as finance from './views/finance.js';
import { mountTimerIndicator } from './components/timer.js';

// Deve ser igual a apiVersion em server/config/app.js
const API_VERSION = 14;

// Menu lateral
const NAV = [
  { key: 'dashboard', label: 'Dashboard', icon: 'dashboard', href: '#/dashboard' },
  { key: 'leads', label: 'Leads', icon: 'leads', href: '#/leads' },
  { key: 'funil', label: 'Funil', icon: 'funnel', href: '#/funil' },
  { key: 'projetos', label: 'Projetos', icon: 'code', href: '#/projetos' },
  { key: 'concluidos', label: 'Concluídos', icon: 'done', href: '#/concluidos' },
  { key: 'recusados', label: 'Recusados', icon: 'refused', href: '#/recusados' },
  { key: 'mensagens', label: 'Mensagens', icon: 'messages', href: '#/mensagens' },
  { key: 'prompts', label: 'Prompts', icon: 'prompt', href: '#/prompts' },
  { key: 'financeiro', label: 'Financeiro', icon: 'finance', href: '#/financeiro' },
];
const NAV_FOOTER = [
  { key: 'config', label: 'Configurações', icon: 'settings', href: '#/config' },
];

// Rotas: padrão -> { view, nav, title }
const ROUTES = [
  { path: /^\/dashboard$/, view: dashboard, nav: 'dashboard', title: 'Dashboard' },
  { path: /^\/leads$/, view: leads, nav: 'leads', title: 'Leads' },
  { path: /^\/leads\/(?<id>\d+)$/, view: leadDetail, nav: 'leads', title: 'Lead' },
  { path: /^\/funil$/, view: funnel, nav: 'funil', title: 'Funil' },
  { path: /^\/projetos$/, view: projects, nav: 'projetos', title: 'Projetos' },
  { path: /^\/projetos\/(?<id>\d+)$/, view: projectDetail, nav: 'projetos', title: 'Projeto' },
  { path: /^\/concluidos$/, view: completed, nav: 'concluidos', title: 'Concluídos' },
  { path: /^\/recusados$/, view: refused, nav: 'recusados', title: 'Recusados' },
  { path: /^\/mensagens$/, view: messages, nav: 'mensagens', title: 'Mensagens' },
  { path: /^\/prompts$/, view: prompts, nav: 'prompts', title: 'Prompts' },
  { path: /^\/financeiro$/, view: finance, nav: 'financeiro', title: 'Financeiro' },
  { path: /^\/config$/, view: settings, nav: 'config', title: 'Configurações' },
];

function renderNav() {
  const item = (n) => `<a href="${n.href}" data-nav="${n.key}">${icon(n.icon)}<span>${esc(n.label)}</span></a>`;
  document.getElementById('nav-main').innerHTML = NAV.map(item).join('');
  document.getElementById('nav-footer').innerHTML = NAV_FOOTER.map(item).join('');
}

function parseHash() {
  const raw = location.hash.replace(/^#/, '') || '/dashboard';
  const [path, search = ''] = raw.split('?');
  return { path, query: Object.fromEntries(new URLSearchParams(search)) };
}

let renderToken = 0;

async function route() {
  const { path, query } = parseHash();
  const match = ROUTES.map((r) => ({ r, m: path.match(r.path) })).find((x) => x.m);
  // "Em andamento" virou "Projetos"
  if (!match) { location.hash = path === '/andamento' ? '#/projetos' : '#/dashboard'; return; }

  const { r, m } = match;
  document.querySelectorAll('[data-nav]').forEach((a) => a.classList.toggle('active', a.dataset.nav === r.nav));
  document.body.classList.remove('nav-open');
  setTitle(r.title);

  // Substitui o contêiner para descartar listeners da tela anterior
  const old = document.getElementById('view');
  const view = old.cloneNode(false);
  old.replaceWith(view);
  window.scrollTo(0, 0);

  const token = ++renderToken;
  try {
    await r.view.render(view, { params: m.groups || {}, query });
  } catch (err) {
    if (token !== renderToken) return;
    console.error(err);
    view.innerHTML = `<div class="empty"><h3>Erro ao carregar a tela</h3><p>${esc(err.message)}</p></div>`;
    toastError(err);
  }
}

// Com a página aberta, o CRM pode ter sido atualizado (o servidor reinicia sozinho).
// Ao navegar ou voltar para a janela, confere a versão e oferece recarregar.
let lastVersionCheck = Date.now();
async function checkVersion() {
  if (Date.now() - lastVersionCheck < 15000 || document.getElementById('update-banner')) return;
  lastVersionCheck = Date.now();
  try {
    const res = await fetch('/api/meta', { cache: 'no-store' });
    const { apiVersion } = await res.json();
    if (apiVersion === API_VERSION) return;
    const el = document.createElement('div');
    el.id = 'update-banner';
    el.className = 'banner warn';
    el.style.cssText = 'position:fixed;left:50%;bottom:16px;transform:translateX(-50%);z-index:1000;box-shadow:var(--shadow-lg, 0 4px 16px rgba(0,0,0,.15))';
    el.innerHTML = '<div class="grow"><b>O CRM foi atualizado.</b> Recarregue para ver as novidades.</div><button class="btn btn-sm btn-primary">Recarregar</button>';
    el.querySelector('button').addEventListener('click', () => location.reload());
    document.body.appendChild(el);
  } catch { /* servidor fora do ar: ignora */ }
}

async function start() {
  renderNav();
  document.getElementById('theme-toggle').addEventListener('click', toggleTheme);
  document.getElementById('menu-toggle').addEventListener('click', () => document.body.classList.toggle('nav-open'));
  document.getElementById('backdrop-nav').addEventListener('click', () => document.body.classList.remove('nav-open'));

  let meta;
  try {
    meta = await loadMeta();
  } catch (err) {
    document.getElementById('view').innerHTML = `<div class="empty"><h3>Servidor indisponível</h3><p>Inicie o CRM pelo atalho <b>iniciar-crm.bat</b> e recarregue a página.</p></div>`;
    return;
  }
  // Servidor e telas precisam ser da mesma versão
  if (meta.apiVersion !== API_VERSION) {
    const serverOld = !meta.apiVersion || meta.apiVersion < API_VERSION;
    document.getElementById('view').innerHTML = `
      <div class="empty">
        <h3>${serverOld ? 'O servidor do CRM está desatualizado' : 'Esta página está desatualizada'}</h3>
        <p>${serverOld
          ? 'Feche a janela preta do CRM e abra de novo pelo atalho <b>iniciar-crm.bat</b>.'
          : 'Recarregue a página com <b>Ctrl + F5</b>.'}</p>
      </div>`;
    return;
  }
  window.addEventListener('hashchange', () => { route(); checkVersion(); updateAlertCount(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { checkVersion(); updateAlertCount(); } });
  mountTimerIndicator();
  route();
  updateAlertCount();
}

// Número de alertas ao lado de "Dashboard" no menu (atualiza ao navegar)
let alertTimer;
function updateAlertCount() {
  clearTimeout(alertTimer);
  alertTimer = setTimeout(async () => {
    try {
      const { total } = await api.get('/alerts');
      const link = document.querySelector('[data-nav="dashboard"]');
      link.querySelector('.count')?.remove();
      if (total) link.insertAdjacentHTML('beforeend', `<span class="count" title="Alertas">${total}</span>`);
    } catch { /* ignora */ }
  }, 800);
}

start();
