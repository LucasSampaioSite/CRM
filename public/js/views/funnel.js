// Funil em kanban: uma coluna por status.
// Formas de mudar o status de um lead:
//  1. Arrastar o card até a coluna (o quadro rola sozinho ao encostar nas bordas)
//  2. Arrastar até a barra de destinos que aparece embaixo durante o arraste
//     (mostra todos os status, mesmo os que estão fora da tela)
//  3. Botão "Mover para…" no próprio card
// "Ajustar à tela" encolhe as colunas para todas caberem sem rolagem.
import { api, qs } from '../api.js';
import { esc, h, fmtMoney, fmtRelative, fmtDate, daysSince, debounce } from '../util.js';
import { state, domain, prefs } from '../state.js';
import { options } from '../components/status.js';
import { icon } from '../components/icons.js';
import { quickChangeStatus } from '../components/statusChange.js';
import { toastError } from '../components/toast.js';
import { navigate, setTopbarActions } from '../shell.js';
import { newLeadDialog } from './leads.js';
import { leadDemoState } from './leadTabs/demoTab.js';

// Colunas finais mostram só os mais recentes para não pesar
const FINAL_LIMIT = 15;
const FINAL_STATUSES = ['fechado', 'recusado', 'concluido'];

// Rolagem automática durante o arraste
const EDGE_ZONE = 100;     // px a partir da borda do quadro em que começa a rolar
const MAX_SPEED = 28;      // px por quadro

export async function render(view) {
  const filters = { q: '', niche_id: '', ...prefs.get('funnel.filters', {}) };
  let fit = prefs.get('funnel.fit', false);
  let leads = [];
  let draggingId = null;

  setTopbarActions(`<button class="btn btn-primary" data-new>${icon('plus')} Novo lead</button>`)
    .querySelector('[data-new]').addEventListener('click', async () => {
      newLeadDialog(await api.get('/leads/cities'));
    });

  view.classList.add('view-wide');
  view.innerHTML = `
    <div class="page-header">
      <div><h1>Funil</h1><div class="subtitle">Arraste o card para outra coluna ou use "Mover para…" no card</div></div>
    </div>
    <div class="filter-bar">
      <input class="input search" type="search" placeholder="Buscar…" data-f="q" value="${esc(filters.q)}">
      <select class="select" data-f="niche_id">${options(state.niches, filters.niche_id, { empty: 'Todos os nichos' })}</select>
      <span class="spacer"></span>
      <label class="checkbox" title="Encolhe as colunas para todas caberem na tela"><input type="checkbox" data-fit ${fit ? 'checked' : ''}> Ajustar à tela</label>
    </div>
    <div class="kanban ${fit ? 'fit' : ''}" data-board></div>
    <div class="drop-bar" data-dropbar>
      <div class="drop-bar-label">Soltar em:</div>
      ${domain().statuses.map((s) => `
        <div class="drop-target" data-status="${s.key}"><span class="dot ${s.color}"></span>${esc(s.short)}</div>`).join('')}
    </div>`;

  const board = view.querySelector('[data-board]');
  const dropBar = view.querySelector('[data-dropbar]');

  view.querySelectorAll('[data-f]').forEach((el) => {
    const handler = () => { filters[el.dataset.f] = el.value; prefs.set('funnel.filters', filters); load(); };
    el.addEventListener(el.type === 'search' ? 'input' : 'change', el.type === 'search' ? debounce(handler) : handler);
  });
  view.querySelector('[data-fit]').addEventListener('change', (e) => {
    fit = e.target.checked;
    prefs.set('funnel.fit', fit);
    board.classList.toggle('fit', fit);
  });

  async function load() {
    ({ items: leads } = await api.get(`/leads${qs(filters)}`));
    renderBoard();
  }

  async function moveLead(leadId, status) {
    const lead = leads.find((l) => l.id === Number(leadId));
    if (!lead || lead.status === status) return;
    let updated;
    try { updated = await quickChangeStatus(lead, status); } catch (err) { toastError(err); }
    if (updated) load();
  }

  // ---------- Rolagem automática ----------
  let speed = 0;
  let raf = null;
  function step() {
    if (!speed || !draggingId) { raf = null; return; }
    board.scrollLeft += speed;
    raf = requestAnimationFrame(step);
  }
  function onWindowDragOver(e) {
    const rect = board.getBoundingClientRect();
    const overBar = e.clientY >= dropBar.getBoundingClientRect().top;
    if (overBar) speed = 0;
    else if (e.clientX < rect.left + EDGE_ZONE) speed = -Math.min(MAX_SPEED, Math.ceil((rect.left + EDGE_ZONE - e.clientX) / 4));
    else if (e.clientX > rect.right - EDGE_ZONE) speed = Math.min(MAX_SPEED, Math.ceil((e.clientX - (rect.right - EDGE_ZONE)) / 4));
    else speed = 0;
    if (speed && !raf) raf = requestAnimationFrame(step);
  }

  function startDrag(card, e) {
    draggingId = card.dataset.id;
    e.dataTransfer.setData('text/plain', draggingId);
    e.dataTransfer.effectAllowed = 'move';
    card.classList.add('dragging');
    const current = leads.find((l) => l.id === Number(draggingId))?.status;
    dropBar.querySelectorAll('.drop-target').forEach((t) => t.classList.toggle('current', t.dataset.status === current));
    dropBar.classList.add('show');
    window.addEventListener('dragover', onWindowDragOver);
  }
  function endDrag(card) {
    draggingId = null;
    speed = 0;
    card?.classList.remove('dragging');
    dropBar.classList.remove('show');
    view.querySelectorAll('.drop, .over').forEach((el) => el.classList.remove('drop', 'over'));
    window.removeEventListener('dragover', onWindowDragOver);
  }

  // Destinos: colunas do quadro e alvos da barra inferior
  function bindDropTarget(el, cls) {
    el.addEventListener('dragover', (e) => { e.preventDefault(); el.classList.add(cls); });
    el.addEventListener('dragleave', (e) => { if (!el.contains(e.relatedTarget)) el.classList.remove(cls); });
    el.addEventListener('drop', (e) => {
      e.preventDefault();
      const id = e.dataTransfer.getData('text/plain') || draggingId;
      endDrag(view.querySelector('.kcard.dragging'));
      moveLead(id, el.dataset.status);
    });
  }
  dropBar.querySelectorAll('.drop-target').forEach((t) => bindDropTarget(t, 'over'));

  // ---------- Menu "Mover para…" ----------
  function openMoveMenu(btn, lead) {
    closeMenu();
    const menu = h(`
      <div class="menu" role="menu">
        <div class="menu-label">Mover para</div>
        ${domain().statuses.map((s) => `
          <button class="menu-item" data-status="${s.key}" ${s.key === lead.status ? 'disabled' : ''}>
            <span class="dot ${s.color}"></span>${esc(s.label)}
          </button>`).join('')}
      </div>`);
    document.body.appendChild(menu);
    const r = btn.getBoundingClientRect();
    const top = Math.min(r.bottom + 4, window.innerHeight - menu.offsetHeight - 8);
    const left = Math.min(r.left, window.innerWidth - menu.offsetWidth - 8);
    menu.style.top = `${Math.max(8, top)}px`;
    menu.style.left = `${Math.max(8, left)}px`;
    menu.querySelectorAll('[data-status]').forEach((b) => b.addEventListener('click', () => {
      closeMenu();
      moveLead(lead.id, b.dataset.status);
    }));
    setTimeout(() => {
      document.addEventListener('mousedown', onOutside);
      document.addEventListener('keydown', onEsc);
    }, 0);
  }
  function onOutside(e) { if (!e.target.closest('.menu')) closeMenu(); }
  function onEsc(e) { if (e.key === 'Escape') closeMenu(); }
  function closeMenu() {
    document.querySelectorAll('.menu').forEach((m) => m.remove());
    document.removeEventListener('mousedown', onOutside);
    document.removeEventListener('keydown', onEsc);
  }
  window.addEventListener('hashchange', closeMenu, { once: true });

  // ---------- Quadro ----------
  function cardHtml(l) {
    const value = l.final_value_cents ?? l.proposed_value_cents;
    const stale = l.status === 'aguardando_resposta' && daysSince(l.last_contact_at) > state.meta.defaults.resendAfterDays;
    const badges = [];
    if (stale) badges.push(`<span class="badge warn">Reenviar</span>`);
    if (l.status === 'fechado' && l.payment_status === 'pendente') badges.push('<span class="badge warn">Pagamento pendente</span>');
    if (l.status === 'recusado' && l.recontact_date) {
      const due = daysSince(l.recontact_date) >= 0;
      badges.push(`<span class="badge ${due ? 'warn' : ''}">Recontato ${fmtDate(l.recontact_date)}</span>`);
    }
    if (['nao_contatado', 'aguardando_resposta', 'vai_olhar_demo', 'em_negociacao'].includes(l.status)) {
      const ds = leadDemoState(l);
      if (ds === 'aguardando_envio') badges.push('<span class="badge">Link da demo não enviado</span>');
      if (ds === 'expirada') badges.push('<span class="badge danger">Demo expirada</span>');
      else if (ds === 'no_ar' && -daysSince(l.demo_expires_at) <= 1) {
        badges.push(`<span class="badge warn">Demo expira ${daysSince(l.demo_expires_at) === 0 ? 'hoje' : 'amanhã'}</span>`);
      }
    }
    if (l.learnings_required) badges.push('<span class="badge">Aprendizados</span>');
    return `
      <div class="kcard" draggable="true" data-id="${l.id}">
        <div class="kcard-top">
          <div class="kcard-title" title="${esc(l.business_name)}">${esc(l.business_name)}</div>
          <button class="btn btn-ghost btn-icon btn-sm kcard-move" data-move title="Mover para…" aria-label="Mover para outro status">${icon('move')}</button>
        </div>
        <div class="kcard-sub">${esc([l.niche_name, l.city].filter(Boolean).join(' · ') || '—')}</div>
        <div class="kcard-foot">
          <span class="num">${value != null ? fmtMoney(value, { compact: true }) : '<span class="faint">sem valor</span>'}</span>
          <span class="faint" title="Tempo no status atual">${esc(fmtRelative(l.status_since))}</span>
        </div>
        ${badges.length ? `<div class="kcard-badges">${badges.join('')}</div>` : ''}
      </div>`;
  }

  function renderBoard() {
    board.innerHTML = domain().statuses.map((s) => {
      let items = leads.filter((l) => l.status === s.key)
        .sort((a, b) => String(b.status_since).localeCompare(String(a.status_since)));
      const total = items.length;
      const sum = items.reduce((acc, l) => acc + (l.final_value_cents ?? l.proposed_value_cents ?? 0), 0);
      const limited = FINAL_STATUSES.includes(s.key) && total > FINAL_LIMIT;
      if (limited) items = items.slice(0, FINAL_LIMIT);
      return `
        <section class="kcol" data-status="${s.key}">
          <header class="kcol-head">
            <span class="row"><span class="dot ${s.color}"></span><span class="kcol-title">${esc(s.short)}</span><span class="faint num">${total}</span></span>
            <span class="faint small num">${sum ? fmtMoney(sum, { compact: true }) : ''}</span>
          </header>
          <div class="kcol-body">
            ${items.map(cardHtml).join('') || '<div class="kcol-empty">Nenhum lead</div>'}
            ${limited ? `<a class="kcol-more" href="#/leads?status=${s.key}">Ver todos (${total})</a>` : ''}
          </div>
        </section>`;
    }).join('');

    board.querySelectorAll('.kcard').forEach((card) => {
      card.addEventListener('click', (e) => {
        if (e.target.closest('[data-move]')) return;
        navigate(`#/leads/${card.dataset.id}`);
      });
      card.querySelector('[data-move]').addEventListener('click', (e) => {
        e.stopPropagation();
        openMoveMenu(e.currentTarget, leads.find((l) => l.id === Number(card.dataset.id)));
      });
      card.addEventListener('dragstart', (e) => startDrag(card, e));
      card.addEventListener('dragend', () => endDrag(card));
    });
    board.querySelectorAll('.kcol').forEach((col) => bindDropTarget(col, 'drop'));
  }

  await load();
}
