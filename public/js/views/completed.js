// Concluídos: clientes concluídos com depoimento e oportunidades de venda extra.
// Quem respondeu "sim" ou "talvez" para novos projetos aparece primeiro.
import { api } from '../api.js';
import { esc, fmtMoney, fmtDate, daysSince } from '../util.js';
import { labelOf } from '../state.js';
import { setTopbarActions, navigate } from '../shell.js';
import { thumbCell } from '../components/thumb.js';

const FILTERS = [
  { key: 'todos', label: 'Todos' },
  { key: 'venda_extra', label: 'Venda extra chegando' },
  { key: 'depoimento', label: 'Depoimento a pedir' },
  { key: 'portfolio', label: 'Depoimento autorizado' },
];

export async function render(view) {
  setTopbarActions('');
  let filter = 'todos';
  view.innerHTML = `
    <div class="page-header">
      <div><h1>Concluídos</h1><div class="subtitle">Depoimentos e oportunidades de venda extra (quem fecharia de novo aparece primeiro)</div></div>
    </div>
    <div class="grid grid-4" data-kpis style="margin-bottom:16px"></div>
    <div class="chips" data-chips></div>
    <div class="card"><div class="table-wrap" data-table></div></div>`;

  const items = await api.get('/projects/completed');
  const upsellSoon = (p) => p.upsell_date && !p.upsell_done_at && daysSince(p.upsell_date) >= -7;
  const needsTestimonial = (p) => !p.testimonial_text;
  const tests = {
    todos: () => true,
    venda_extra: upsellSoon,
    depoimento: needsTestimonial,
    portfolio: (p) => p.testimonial_text && p.testimonial_authorized,
  };

  const kpi = (label, value, sub = '') => `<div class="card kpi"><div class="kpi-label">${label}</div><div class="kpi-value">${value}</div>${sub ? `<div class="kpi-sub">${sub}</div>` : ''}</div>`;
  view.querySelector('[data-kpis]').innerHTML = [
    kpi('Clientes concluídos', items.length, fmtMoney(items.reduce((s, p) => s + (p.final_value_cents || 0), 0), { compact: true })),
    kpi('Fechariam de novo', items.filter((p) => p.would_rehire === 'sim').length, `${items.filter((p) => p.would_rehire === 'talvez').length} talvez`),
    kpi('Depoimentos recebidos', items.filter((p) => p.testimonial_text).length, `${items.filter(needsTestimonial).length} a pedir`),
    kpi('Venda extra chegando', items.filter(upsellSoon).length, 'nos próximos 7 dias ou vencida'),
  ].join('');

  function draw() {
    view.querySelector('[data-chips]').innerHTML = FILTERS.map((f) =>
      `<button class="chip ${f.key === filter ? 'active' : ''}" data-filter="${f.key}">${esc(f.label)} <span class="count">${items.filter(tests[f.key]).length}</span></button>`).join('');
    view.querySelectorAll('[data-filter]').forEach((b) => b.addEventListener('click', () => { filter = b.dataset.filter; draw(); }));

    const rows = items.filter(tests[filter]);
    const wrap = view.querySelector('[data-table]');
    if (!rows.length) {
      wrap.innerHTML = `<div class="empty"><h3>${items.length ? 'Nada neste filtro' : 'Nenhum cliente concluído'}</h3><p>${items.length ? '' : 'Ao fim do suporte, mova o projeto para Concluído (em Projetos ou pelo alerta do Dashboard).'}</p></div>`;
      return;
    }
    wrap.innerHTML = `
      <table class="table">
        <thead><tr><th>Cliente</th><th class="right">Valor</th><th>Concluído</th><th>Fecharia de novo?</th><th>Depoimento</th><th>Venda extra</th></tr></thead>
        <tbody>${rows.map((p) => {
          const rehire = p.would_rehire
            ? `<span class="badge ${p.would_rehire === 'sim' ? 'ok' : p.would_rehire === 'talvez' ? 'warn' : ''}">${esc(labelOf('rehireOptions', p.would_rehire))}</span>`
            : '<span class="muted">—</span>';
          const testimonial = p.testimonial_text
            ? `<span class="badge ok">Recebido</span>${p.testimonial_authorized ? '<div class="cell-sub">autorizado no portfólio</div>' : ''}`
            : p.testimonial_requested_at ? `<span class="badge">Pedido ${fmtDate(p.testimonial_requested_at)}</span>` : '<span class="badge warn">A pedir</span>';
          const upsell = p.upsell_done_at
            ? `<span class="muted">Oferecida ${fmtDate(p.upsell_done_at)}</span>`
            : p.upsell_date ? `<span class="${upsellSoon(p) ? 'badge warn' : 'muted'}">${fmtDate(p.upsell_date)}</span>` : '<span class="muted">—</span>';
          return `
            <tr class="clickable" data-id="${p.id}">
              <td>${thumbCell(p)}</td>
              <td class="right num">${fmtMoney(p.final_value_cents, { compact: true })}</td>
              <td class="nowrap muted">${fmtDate(p.completed_at)}</td>
              <td>${rehire}</td>
              <td>${testimonial}</td>
              <td>${upsell}${p.upsell_ideas ? `<div class="cell-sub ellipsis" style="max-width:240px">${esc(p.upsell_ideas)}</div>` : ''}</td>
            </tr>`;
        }).join('')}</tbody>
      </table>`;
    wrap.querySelectorAll('tr[data-id]').forEach((tr) => tr.addEventListener('click', () => navigate(`#/leads/${tr.dataset.id}?tab=postsale`)));
  }
  draw();
}
