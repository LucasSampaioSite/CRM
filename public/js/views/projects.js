// Projetos: tudo o que é desenvolvimento, separado do comercial. Inclui leads na
// fase de demo (a partir do primeiro contato, ou já com pasta, demo, horas, pontos
// de mudança ou prompt), em desenvolvimento (negociação/fechado), suporte (entregues), projetos
// fechados em desenvolvimento/suporte, concluídos e recusados que tiveram projeto.
import { api } from '../api.js';
import { esc, fmtDate, daysSince } from '../util.js';
import { prefs } from '../state.js';
import { setTopbarActions, navigate } from '../shell.js';
import { changeStatusDialog } from '../components/statusChange.js';
import { fmtDuration } from '../components/timer.js';
import { thumbCell } from '../components/thumb.js';
import { phaseBadge } from './projectDetail.js';

const FILTERS = [
  { key: 'demo', label: 'Demo' },
  { key: 'desenvolvimento', label: 'Em desenvolvimento' },
  { key: 'suporte', label: 'Suporte' },
  { key: 'concluido', label: 'Concluídos' },
  { key: 'recusado', label: 'Recusados' },
  { key: 'todos', label: 'Todos' },
];

export async function render(view) {
  setTopbarActions('');
  view.innerHTML = `
    <div class="page-header">
      <div><h1>Projetos</h1><div class="subtitle">Desenvolvimento: pastas, pontos de mudança, checklist, entrega, horas e prompts</div></div>
    </div>
    <div class="grid grid-4" data-kpis style="margin-bottom:16px"></div>
    <div class="chips" data-chips></div>
    <div class="card"><div class="table-wrap" data-table></div></div>`;

  let items = [];
  let filter = prefs.get('projects.filter', null);

  async function load() {
    items = await api.get('/projects');
    const count = (k) => (k === 'todos' ? items.length : items.filter((p) => p.phase === k).length);
    if (!filter || !FILTERS.some((f) => f.key === filter)) filter = ['desenvolvimento', 'demo', 'suporte'].find((k) => count(k)) || 'todos';

    const dev = items.filter((p) => p.phase === 'desenvolvimento');
    const support = items.filter((p) => p.phase === 'suporte');
    const open = items.filter((p) => ['demo', 'desenvolvimento', 'suporte'].includes(p.phase));
    const supportOver = support.filter((p) => daysSince(p.support_until) > 0);
    const kpi = (label, value, sub = '') => `<div class="card kpi"><div class="kpi-label">${label}</div><div class="kpi-value">${value}</div>${sub ? `<div class="kpi-sub">${sub}</div>` : ''}</div>`;
    view.querySelector('[data-kpis]').innerHTML = [
      kpi('Demo', count('demo'), 'demos em produção'),
      kpi('Em desenvolvimento', dev.length, `${dev.filter((p) => p.status === 'em_negociacao').length} em negociação · ${dev.filter((p) => p.status === 'fechado').length} fechado(s)`),
      kpi('Suporte', support.length, supportOver.length ? `${supportOver.length} encerrado(s): pronto(s) para concluir` : 'após a entrega'),
      kpi('Pontos de mudança pendentes', open.reduce((s, p) => s + p.pending_changes, 0), `${open.reduce((s, p) => s + p.overdue_changes, 0)} atrasado(s)`),
    ].join('');
    draw();
  }

  function draw() {
    const count = (k) => (k === 'todos' ? items.length : items.filter((p) => p.phase === k).length);
    view.querySelector('[data-chips]').innerHTML = FILTERS.map((f) =>
      `<button class="chip ${f.key === filter ? 'active' : ''}" data-filter="${f.key}">${esc(f.label)} <span class="count">${count(f.key)}</span></button>`).join('');
    view.querySelectorAll('[data-filter]').forEach((b) => b.addEventListener('click', () => { filter = b.dataset.filter; prefs.set('projects.filter', filter); draw(); }));

    const rows = filter === 'todos' ? items : items.filter((p) => p.phase === filter);
    const wrap = view.querySelector('[data-table]');
    if (!rows.length) {
      wrap.innerHTML = `<div class="empty"><h3>${items.length ? 'Nenhum projeto nesta fase' : 'Nenhum projeto ainda'}</h3><p>Um lead vira projeto no primeiro contato (aguardando resposta: a demo começa a ser produzida) ou quando você começa a trabalhar nele (pasta, demo, horas, pontos de mudança ou prompt). Fases: Demo → Em desenvolvimento (negociação e fechado) → Suporte (após a entrega) → Concluído.</p></div>`;
      return;
    }
    wrap.innerHTML = `
      <table class="table">
        <thead><tr><th>Projeto</th><th>Fase</th><th>Pontos de mudança</th><th>Checklist</th><th>Entrega</th><th>Suporte</th><th class="right">Horas</th><th></th></tr></thead>
        <tbody>${rows.map((p) => {
          const closed = !!p.closed_at;
          const left = p.support_until ? -daysSince(p.support_until) : null;
          const support = !closed ? '<span class="faint">—</span>'
            : !p.support_until ? '<span class="faint">começa na entrega</span>'
            : p.phase !== 'suporte' ? `<span class="muted">até ${fmtDate(p.support_until)}</span>`
              : left >= 0 ? `<span class="${left <= 3 ? 'badge warn' : 'muted'}">${left === 0 ? 'termina hoje' : `${left} dia(s)`}</span><div class="cell-sub">até ${fmtDate(p.support_until)}</div>`
                : `<span class="badge">encerrado</span><div class="cell-sub">em ${fmtDate(p.support_until)}</div>`;
          const changes = p.pending_changes
            ? `<span class="badge ${p.overdue_changes ? 'danger' : 'warn'}">${p.pending_changes} pendente(s)</span>${p.next_change_due ? `<div class="cell-sub">próx. prazo ${fmtDate(p.next_change_due)}</div>` : ''}`
            : p.total_changes ? '<span class="muted">todos feitos</span>' : '<span class="faint">—</span>';
          const pct = p.checklist_total ? Math.round((p.checklist_done / p.checklist_total) * 100) : 0;
          return `
            <tr class="clickable" data-id="${p.id}">
              <td>${thumbCell(p)}</td>
              <td>${phaseBadge(p.phase)}</td>
              <td>${changes}</td>
              <td style="min-width:110px">${closed ? `<div class="small">${p.checklist_done}/${p.checklist_total}</div><div class="progress sm"><div style="width:${pct}%"></div></div>` : '<span class="faint">—</span>'}</td>
              <td>${p.delivered_at ? `<span class="badge ok">${fmtDate(p.delivered_at)}</span>` : '<span class="faint">—</span>'}</td>
              <td class="nowrap">${support}</td>
              <td class="right num nowrap">${p.hours_min ? fmtDuration(p.hours_min) : '—'}</td>
              <td class="right">${p.phase === 'suporte' && left < 0 ? '<button class="btn btn-sm" data-conclude>Mover para Concluído</button>' : ''}</td>
            </tr>`;
        }).join('')}</tbody>
      </table>`;
    wrap.querySelectorAll('tr[data-id]').forEach((tr) => tr.addEventListener('click', (e) => {
      if (e.target.closest('button')) return;
      navigate(`#/projetos/${tr.dataset.id}`);
    }));
    wrap.querySelectorAll('[data-conclude]').forEach((b) => b.addEventListener('click', async () => {
      const lead = items.find((p) => p.id === Number(b.closest('tr').dataset.id));
      if (await changeStatusDialog(lead, 'concluido')) load();
    }));
  }

  await load();
}
