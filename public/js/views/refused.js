// Recusados: arquivo de recusas com motivo, etapa, recontato futuro e aprendizados.
// Os projetos nunca são apagados: o cliente pode voltar.
import { api, qs } from '../api.js';
import { esc, fmtDate, daysSince, debounce } from '../util.js';
import { state, domain, labelOf, prefs } from '../state.js';
import { options } from '../components/status.js';
import { periodFilter } from '../components/periodFilter.js';
import { navigate, setTopbarActions } from '../shell.js';

export async function render(view) {
  setTopbarActions('');
  const filters = { q: '', reason: '', stage: '', niche_id: '', period: 'all', from: '', to: '', ...prefs.get('refused.filters', {}) };
  let rows = [];

  view.innerHTML = `
    <div class="page-header">
      <div><h1>Recusados</h1><div class="subtitle">Os projetos ficam arquivados: o cliente pode voltar a entrar em contato</div></div>
    </div>
    <div class="grid grid-4" data-kpis style="margin-bottom:16px"></div>
    <div class="chips" data-chips></div>
    <div class="filter-bar">
      <input class="input search" type="search" placeholder="Buscar…" data-f="q" value="${esc(filters.q)}">
      <select class="select" data-f="stage">${options(domain().refusalStages, filters.stage, { empty: 'Todas as etapas' })}</select>
      <select class="select" data-f="niche_id">${options(state.niches, filters.niche_id, { empty: 'Todos os nichos' })}</select>
      <span data-period></span>
    </div>
    <div class="card"><div class="table-wrap" data-table></div></div>`;

  const save = () => { prefs.set('refused.filters', filters); load(); };
  view.querySelector('[data-period]').appendChild(periodFilter(filters, (p) => { Object.assign(filters, p); save(); }));
  view.querySelectorAll('[data-f]').forEach((el) => {
    const handler = () => { filters[el.dataset.f] = el.value; save(); };
    el.addEventListener(el.type === 'search' ? 'input' : 'change', el.type === 'search' ? debounce(handler) : handler);
  });

  async function load() {
    // Busca sem o filtro de motivo para as contagens dos chips; filtra o motivo no cliente
    const { reason, ...rest } = filters;
    rows = await api.get(`/refusals${qs({ ...rest, period: rest.period === 'all' ? '' : rest.period })}`);
    renderKpis();
    renderChips();
    renderTable();
  }

  function recontactState(r) {
    if (!r.recontact_date || r.recontacted_at) return null;
    const d = daysSince(r.recontact_date); // positivo = já passou
    if (d >= 0) return 'due';
    if (d >= -7) return 'soon';
    return 'later';
  }

  function renderKpis() {
    const before = rows.filter((r) => r.stage === 'antes_demo').length;
    const after = rows.filter((r) => r.stage === 'depois_demo').length;
    const due = rows.filter((r) => ['due', 'soon'].includes(recontactState(r))).length;
    const pending = rows.filter((r) => r.learnings_required).length;
    const kpi = (label, value, sub = '') => `
      <div class="card kpi"><div class="kpi-label">${label}</div><div class="kpi-value">${value}</div>${sub ? `<div class="kpi-sub">${sub}</div>` : ''}</div>`;
    view.querySelector('[data-kpis]').innerHTML =
      kpi('Recusas', rows.length) +
      kpi('Antes x depois da demo', `${before} / ${after}`, rows.length ? `${Math.round((after / rows.length) * 100)}% depois de ver a demo` : '') +
      kpi('Recontatos próximos', due, 'vencidos ou nos próximos 7 dias') +
      kpi('Aprendizados pendentes', pending);
  }

  function renderChips() {
    const counts = {};
    rows.forEach((r) => { counts[r.reason] = (counts[r.reason] || 0) + 1; });
    const chip = (key, label, n) => `<button class="chip ${filters.reason === key ? 'active' : ''}" data-reason="${key}">${esc(label)} <span class="count">${n}</span></button>`;
    const el = view.querySelector('[data-chips]');
    el.innerHTML = chip('', 'Todos os motivos', rows.length) +
      domain().refusalReasons.filter((r) => counts[r.key]).map((r) => chip(r.key, r.label, counts[r.key])).join('');
    el.querySelectorAll('[data-reason]').forEach((b) => b.addEventListener('click', () => {
      filters.reason = b.dataset.reason;
      prefs.set('refused.filters', filters);
      renderChips();
      renderTable();
    }));
  }

  function renderTable() {
    const list = filters.reason ? rows.filter((r) => r.reason === filters.reason) : rows;
    const wrap = view.querySelector('[data-table]');
    if (!list.length) {
      wrap.innerHTML = '<div class="empty"><h3>Nenhuma recusa encontrada</h3><p>Ajuste os filtros.</p></div>';
      return;
    }
    wrap.innerHTML = `
      <table class="table">
        <thead><tr>
          <th>Negócio</th><th>Etapa</th><th>Motivo</th><th>Recusado em</th><th>Recontato</th><th>Aprendizados</th>
        </tr></thead>
        <tbody>
          ${list.map((r) => {
            const rc = recontactState(r);
            const rcHtml = !r.recontact_date ? '<span class="faint">—</span>'
              : r.recontacted_at ? `<span class="muted">${fmtDate(r.recontact_date)} · feito</span>`
              : rc === 'due' ? `<span class="badge danger">${fmtDate(r.recontact_date)}</span>`
              : rc === 'soon' ? `<span class="badge warn">${fmtDate(r.recontact_date)}</span>`
              : `<span class="muted">${fmtDate(r.recontact_date)}</span>`;
            return `
            <tr class="clickable" data-id="${r.lead_id}">
              <td>
                <div class="cell-title">${esc(r.business_name)}</div>
                <div class="cell-sub">${esc([r.niche_name, r.city].filter(Boolean).join(' · '))}</div>
              </td>
              <td class="muted">${esc(labelOf('refusalStages', r.stage))}</td>
              <td>${esc(labelOf('refusalReasons', r.reason))}${r.reason_other ? `<div class="cell-sub">${esc(r.reason_other)}</div>` : ''}</td>
              <td class="nowrap muted">${fmtDate(r.refused_at)}</td>
              <td class="nowrap">${rcHtml}</td>
              <td>${r.learnings ? '<span class="badge ok">Preenchido</span>' : '<span class="badge warn">Pendente</span>'}</td>
            </tr>`;
          }).join('')}
        </tbody>
      </table>`;
    wrap.querySelectorAll('tr[data-id]').forEach((tr) => tr.addEventListener('click', () => navigate(`#/leads/${tr.dataset.id}?tab=refusal`)));
  }

  await load();
}
