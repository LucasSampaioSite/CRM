// Lista de leads com busca, filtros, abas por status e ordenação.
import { api, qs } from '../api.js';
import { esc, h, fmtMoney, fmtDate, fmtRelative, fmtPhone, debounce, daysSince } from '../util.js';
import { state, domain, labelOf, prefs, reloadNiches } from '../state.js';
import { statusBadge, options } from '../components/status.js';
import { periodFilter } from '../components/periodFilter.js';
import { icon } from '../components/icons.js';
import { openModal } from '../components/modal.js';
import { leadFormFields, readLeadForm } from '../components/leadForm.js';
import { toast } from '../components/toast.js';
import { navigate, setTopbarActions } from '../shell.js';

const DEFAULT_FILTERS = { q: '', status: '', niche_id: '', city: '', source: '', period: 'all', from: '', to: '', archived: false };

const COLUMNS = [
  { key: 'business_name', label: 'Negócio' },
  { key: 'niche_name', label: 'Nicho' },
  { key: 'city', label: 'Cidade' },
  { key: 'source', label: 'Origem' },
  { key: 'status', label: 'Status', sortValue: (l) => domain().statusKeys.indexOf(l.status) },
  { key: 'proposed_value_cents', label: 'Valor', align: 'right' },
  { key: 'last_contact_at', label: 'Último contato' },
  { key: 'created_at', label: 'Entrada' },
];

export async function render(view, { query }) {
  const filters = { ...DEFAULT_FILTERS, ...prefs.get('leads.filters', {}) };
  if (query.status !== undefined) filters.status = query.status;
  let sort = prefs.get('leads.sort', { key: 'last_contact_at', dir: 'desc' });
  let data = { items: [], countsByStatus: {} };
  const cities = await api.get('/leads/cities');

  setTopbarActions(`<button class="btn btn-primary" data-new>${icon('plus')} Novo lead</button>`)
    .querySelector('[data-new]').addEventListener('click', () => newLeadDialog(cities));

  view.innerHTML = `
    <div class="page-header">
      <div>
        <h1>Leads</h1>
        <div class="subtitle" data-summary></div>
      </div>
    </div>
    <div class="chips" data-chips></div>
    <div class="filter-bar">
      <input class="input search" type="search" placeholder="Buscar por nome, cidade, contato…" data-f="q" value="${esc(filters.q)}">
      <select class="select" data-f="niche_id">${options(state.niches, filters.niche_id, { empty: 'Todos os nichos' })}</select>
      <select class="select" data-f="city">${options(cities.map((c) => ({ key: c, label: c })), filters.city, { empty: 'Todas as cidades' })}</select>
      <select class="select" data-f="source">${options(domain().sources, filters.source, { empty: 'Todas as origens' })}</select>
      <span data-period></span>
      <label class="checkbox"><input type="checkbox" data-f="archived" ${filters.archived ? 'checked' : ''}> Arquivados</label>
      <button class="btn btn-ghost btn-sm" data-clear>Limpar filtros</button>
    </div>
    <div class="card"><div class="table-wrap" data-table></div></div>`;

  const saveAndLoad = () => { prefs.set('leads.filters', filters); load(); };

  view.querySelector('[data-period]').appendChild(periodFilter(filters, (p) => { Object.assign(filters, p); saveAndLoad(); }));

  view.querySelectorAll('[data-f]').forEach((el) => {
    const key = el.dataset.f;
    const handler = () => { filters[key] = el.type === 'checkbox' ? el.checked : el.value; saveAndLoad(); };
    el.addEventListener(el.type === 'search' ? 'input' : 'change', el.type === 'search' ? debounce(handler, 250) : handler);
  });
  view.querySelector('[data-clear]').addEventListener('click', () => {
    prefs.set('leads.filters', {});
    navigate('#/leads', { replace: true, force: true });
  });

  async function load() {
    data = await api.get(`/leads${qs({ ...filters, period: filters.period === 'all' ? '' : filters.period })}`);
    renderChips();
    renderTable();
  }

  function renderChips() {
    const counts = data.countsByStatus;
    const total = Object.values(counts).reduce((a, b) => a + b, 0);
    const chip = (key, label, n, dot) => `
      <button class="chip ${filters.status === key ? 'active' : ''}" data-status="${key}">
        ${dot ? `<span class="dot ${dot}"></span>` : ''}${esc(label)} <span class="count">${n}</span>
      </button>`;
    const el = view.querySelector('[data-chips]');
    el.innerHTML = chip('', 'Todos', total) +
      domain().statuses.map((s) => chip(s.key, s.short, counts[s.key] || 0, s.color)).join('');
    el.querySelectorAll('[data-status]').forEach((b) => b.addEventListener('click', () => {
      filters.status = b.dataset.status;
      saveAndLoad();
    }));
  }

  function sorted(items) {
    const col = COLUMNS.find((c) => c.key === sort.key) || COLUMNS[0];
    const get = col.sortValue || ((l) => l[col.key]);
    const dir = sort.dir === 'asc' ? 1 : -1;
    return [...items].sort((a, b) => {
      const va = get(a), vb = get(b);
      if (va === vb) return 0;
      if (va === null || va === undefined || va === '') return 1; // vazios sempre no fim
      if (vb === null || vb === undefined || vb === '') return -1;
      return (typeof va === 'string' ? va.localeCompare(vb, 'pt-BR') : va - vb) * dir;
    });
  }

  function renderTable() {
    const wrap = view.querySelector('[data-table]');
    view.querySelector('[data-summary]').textContent = `${data.items.length} ${data.items.length === 1 ? 'lead' : 'leads'}`;

    if (!data.items.length) {
      wrap.innerHTML = `<div class="empty"><h3>Nenhum lead encontrado</h3><p>Ajuste os filtros ou cadastre um novo lead.</p></div>`;
      return;
    }

    const head = COLUMNS.map((c) => `
      <th class="sortable ${c.align === 'right' ? 'right' : ''}" data-sort="${c.key}">
        ${esc(c.label)}${sort.key === c.key ? `<span class="sort-ind">${sort.dir === 'asc' ? '↑' : '↓'}</span>` : ''}
      </th>`).join('');

    const rows = sorted(data.items).map((l) => {
      const stale = l.status === 'aguardando_resposta' && daysSince(l.last_contact_at) > state.meta.defaults.resendAfterDays;
      return `
      <tr class="clickable" data-id="${l.id}">
        <td>
          <div class="thumb-cell">
            ${l.thumbnail_path ? `<img class="thumb-sm" src="${esc(l.thumbnail_path)}" alt="" loading="lazy">` : ''}
            <div style="min-width:0">
              <div class="cell-title">${esc(l.business_name)}${l.archived ? ' <span class="badge">Arquivado</span>' : ''}</div>
              <div class="cell-sub">${esc([fmtPhone(l.whatsapp), l.instagram ? `@${l.instagram}` : ''].filter(Boolean).join(' · '))}</div>
            </div>
          </div>
        </td>
        <td>${esc(l.niche_name || '—')}</td>
        <td>${esc(l.city || '—')}</td>
        <td><span class="muted">${esc(labelOf('sources', l.source))}</span>${l.source_detail ? `<div class="cell-sub">${esc(l.source_detail)}</div>` : ''}</td>
        <td>${statusBadge(l.status)}</td>
        <td class="right num">${fmtMoney(l.proposed_value_cents, { compact: true })}</td>
        <td class="nowrap ${stale ? '' : 'muted'}">${stale ? `<span class="badge warn">${fmtRelative(l.last_contact_at)}</span>` : esc(fmtRelative(l.last_contact_at))}</td>
        <td class="nowrap muted">${fmtDate(l.created_at)}</td>
      </tr>`;
    }).join('');

    wrap.innerHTML = `<table class="table"><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table>`;

    wrap.querySelectorAll('[data-sort]').forEach((th) => th.addEventListener('click', () => {
      const key = th.dataset.sort;
      sort = { key, dir: sort.key === key && sort.dir === 'desc' ? 'asc' : 'desc' };
      prefs.set('leads.sort', sort);
      renderTable();
    }));
    wrap.querySelectorAll('tr[data-id]').forEach((tr) => tr.addEventListener('click', () => navigate(`#/leads/${tr.dataset.id}`)));
  }

  await load();
}

export function newLeadDialog(cities = []) {
  const body = leadFormFields({}, { isNew: true, cities });
  return openModal({
    title: 'Novo lead',
    body,
    size: 'lg',
    submitLabel: 'Cadastrar',
    onSubmit: async (form) => {
      const payload = readLeadForm(form, { isNew: true });
      const lead = await api.post('/leads', payload);
      if (payload.new_niche) await reloadNiches();
      toast('Lead cadastrado');
      navigate(`#/leads/${lead.id}`);
      return lead;
    },
  }).done;
}
