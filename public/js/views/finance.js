// Financeiro: indicadores do período, meta mensal (com histórico meta x realizado),
// resultado por projeto, comparação por nicho/tipo de site, horas e custos.
import { api } from '../api.js';
import { esc, fmtMoney, fmtDate, moneyInput, parseMoney } from '../util.js';
import { prefs, labelOf } from '../state.js';
import { setTopbarActions } from '../shell.js';
import { periodFilter } from '../components/periodFilter.js';
import { barList, monthBarChart, pct, fmtMonth } from '../components/charts.js';
import { fmtDuration } from '../components/timer.js';
import { costDialog } from '../components/costDialog.js';
import { openModal, confirmDialog } from '../components/modal.js';
import { icon } from '../components/icons.js';
import { toast, toastError } from '../components/toast.js';

const money = (c) => fmtMoney(c, { compact: true });
const hourly = (c) => (c === null || c === undefined ? '—' : `${money(c)}/h`);
const signed = (c) => `<span class="${c < 0 ? 'neg' : ''}">${money(c)}</span>`;

export async function render(view) {
  setTopbarActions('');
  const filters = { period: 'all', ...prefs.get('finance.period', {}) };
  let group = prefs.get('finance.group', 'by_niche');
  let costFilter = 'todos';

  view.innerHTML = `
    <div class="page-header">
      <div><h1>Financeiro</h1><div class="subtitle">Faturamento, custos, lucro, valor da hora e metas</div></div>
      <div class="row wrap"><div data-period></div><button class="btn btn-primary" data-add-cost>${icon('plus')} Novo custo</button></div>
    </div>
    <div data-body><div class="muted small">Carregando…</div></div>`;

  const pf = periodFilter(filters, (p) => { Object.assign(filters, p); prefs.set('finance.period', filters); load(); });
  pf.querySelector('[data-preset]').title = 'Período (data de fechamento, do custo e da sessão de trabalho)';
  view.querySelector('[data-period]').appendChild(pf);
  view.querySelector('[data-add-cost]').addEventListener('click', async () => { if (await costDialog()) load(); });

  async function load() {
    const q = new URLSearchParams({ period: filters.period, from: filters.from || '', to: filters.to || '' });
    const [f, costs] = await Promise.all([api.get(`/finance?${q}`), api.get('/costs')]);
    const body = view.querySelector('[data-body]');
    if (!body) return;
    const t = f.totals;
    const kpi = (label, value, sub = '') => `<div class="card kpi"><div class="kpi-label">${label}</div><div class="kpi-value">${value}</div>${sub ? `<div class="kpi-sub">${sub}</div>` : ''}</div>`;
    body.innerHTML = `
      <div class="grid grid-4" style="margin-bottom:16px">
        ${kpi('Faturamento', money(t.revenue_cents), `${t.closings} fechamento(s) · ${money(t.pending_cents)} a receber`)}
        ${kpi('Custos', money(t.costs_cents), `${money(f.general_costs_cents)} gerais`)}
        ${kpi('Lucro', signed(t.profit_cents), `acumulado ${money(f.totals_all.profit_cents)}`)}
        ${kpi('Valor da hora', hourly(t.hourly_cents), `${fmtDuration(t.minutes)} trabalhadas`)}
      </div>
      <div class="grid grid-2" style="margin-bottom:16px">
        <div data-goal></div>
        <div class="card"><div class="card-header"><h3>Meta x realizado</h3><span class="small faint">últimos 12 meses</span></div>
          <div class="card-body"><div class="chart-box"><canvas data-chart aria-label="Faturamento por mês e meta"></canvas></div></div></div>
      </div>
      <div class="grid grid-2" style="margin-bottom:16px">
        ${hoursCard(f)}
        ${groupCard(f, group)}
      </div>
      <div style="margin-bottom:16px">${projectsCard(f.projects)}</div>
      <div style="margin-bottom:16px">${historyCard(f.goal_history)}</div>
      <div data-costs></div>`;

    renderGoal(body.querySelector('[data-goal]'), f.goal);
    const months = [...f.goal_history].slice(0, 12).reverse();
    monthBarChart(body.querySelector('[data-chart]'), {
      labels: months.map((m) => fmtMonth(m.month)),
      values: months.map((m) => m.revenue_cents),
      goal: months.map((m) => m.target_cents),
      label: 'Faturado', goalLabel: 'Meta',
      format: (v, axis) => (axis ? fmtMoney(v, { compact: true }).replace(',00', '') : money(v)),
    });
    renderCosts(body.querySelector('[data-costs]'), costs);

    body.querySelectorAll('[data-group]').forEach((b) => b.addEventListener('click', () => {
      group = b.dataset.group;
      prefs.set('finance.group', group);
      load();
    }));
    body.querySelectorAll('[data-history] [data-edit-goal]').forEach((b) => b.addEventListener('click', () => goalDialog(b.dataset.editGoal, f.goal_history.find((m) => m.month === b.dataset.editGoal))));
  }

  function renderGoal(el, g) {
    const p = g.pct ?? 0;
    el.innerHTML = `
      <div class="card">
        <div class="card-header"><h3>Meta de ${fmtMonth(g.month, { long: true })}</h3><button class="btn btn-sm" data-edit-goal="${g.month}">${g.target_cents === null || g.inherited ? 'Definir meta do mês' : 'Editar meta'}</button></div>
        <div class="card-body">
          ${g.target_cents === null ? `
            <div class="goal-big">${money(g.revenue_cents)}</div>
            <div class="muted small">faturado no mês · defina uma meta para acompanhar o progresso</div>` : `
            <div class="row between" style="align-items:flex-end">
              <div><div class="goal-big">${money(g.revenue_cents)}</div><div class="muted small">de ${money(g.target_cents)}${g.inherited ? ' <span class="faint">(repetindo a meta do mês anterior)</span>' : ''}</div></div>
              <div class="goal-big muted" style="font-size:18px">${pct(p)}</div>
            </div>
            <div class="progress lg ${g.remaining_cents === 0 ? 'done' : ''}" style="margin:12px 0"><div style="width:${Math.min(100, p * 100)}%"></div></div>
            <div class="small">${g.remaining_cents === 0 ? '<b>Meta batida.</b>' : g.projects_needed !== null
              ? `Faltam <b>${money(g.remaining_cents)}</b> ≈ <b>${g.projects_needed} projeto(s)</b> com o ticket médio de ${money(g.ticket_cents)}.`
              : `Faltam <b>${money(g.remaining_cents)}</b>.`}</div>
            ${g.negotiating ? `<div class="small muted" style="margin-top:6px">Em negociação agora: ${g.negotiating} lead(s)${g.negotiating_cents ? `, somando ${money(g.negotiating_cents)} propostos` : ''}.</div>` : ''}`}
        </div>
      </div>`;
    el.querySelector('[data-edit-goal]').addEventListener('click', () => goalDialog(g.month, g));
  }

  async function goalDialog(month, current) {
    const value = current?.inherited ? '' : moneyInput(current?.target_cents);
    const res = await openModal({
      title: `Meta de ${fmtMonth(month)}`,
      description: 'Meta de faturamento do mês. Os meses seguintes repetem esta meta até você definir outra.',
      size: 'sm',
      body: `<div class="field"><label>Meta</label><div class="input-group"><span class="addon">R$</span><input class="input num" name="target" inputmode="decimal" value="${esc(value)}" placeholder="${current?.target_cents ? esc(moneyInput(current.target_cents)) : 'Ex.: 5.000'}"></div>
        ${current?.target_cents !== null && current?.target_cents !== undefined && !current.inherited ? '<label class="checkbox" style="margin-top:8px"><input type="checkbox" name="remove"> Remover a meta deste mês</label>' : ''}</div>`,
      onSubmit: async (form) => {
        if (form.elements.remove?.checked) { await api.del(`/goals/${month}`); return true; }
        const cents = parseMoney(form.elements.target.value);
        if (cents === null || Number.isNaN(cents)) throw new Error('Informe o valor da meta');
        await api.put(`/goals/${month}`, { target_cents: cents });
        return true;
      },
    }).done;
    if (res) { toast('Meta salva'); load(); }
  }

  function renderCosts(el, costs) {
    const tests = { todos: () => true, gerais: (c) => !c.lead_id, projetos: (c) => !!c.lead_id, recorrentes: (c) => !!c.recurring_monthly };
    const labels = { todos: 'Todos', gerais: 'Gerais', projetos: 'De projetos', recorrentes: 'Recorrentes' };
    const rows = costs.filter(tests[costFilter]);
    el.innerHTML = `
      <div class="card">
        <div class="card-header"><h3>Custos</h3>
          <div class="seg">${Object.keys(tests).map((k) => `<button data-cf="${k}" class="${k === costFilter ? 'active' : ''}">${labels[k]} <span class="faint">${costs.filter(tests[k]).length}</span></button>`).join('')}</div>
        </div>
        ${rows.length ? `<div class="table-wrap"><table class="table">
          <thead><tr><th>Data</th><th>Descrição</th><th>Categoria</th><th>Ligado a</th><th class="num">Valor</th><th class="num">Total lançado</th><th></th></tr></thead>
          <tbody>${rows.map((c) => `
            <tr data-id="${c.id}">
              <td class="nowrap muted">${fmtDate(c.date)}</td>
              <td>${esc(c.description || '—')}${c.recurring_monthly ? `<div class="cell-sub">todo mês${c.recurring_until ? ` até ${fmtDate(c.recurring_until)}` : ''}</div>` : ''}</td>
              <td class="muted">${esc(labelOf('costCategories', c.category))}</td>
              <td>${c.lead_id ? `<a href="#/leads/${c.lead_id}?tab=deal">${esc(c.business_name)}</a>` : '<span class="faint">Geral</span>'}</td>
              <td class="num">${money(c.amount_cents)}${c.recurring_monthly ? '<span class="faint">/mês</span>' : ''}</td>
              <td class="num">${money(c.total_cents)}</td>
              <td class="right nowrap">
                <button class="btn btn-ghost btn-icon btn-sm" data-edit title="Editar">${icon('edit')}</button>
                <button class="btn btn-ghost btn-icon btn-sm" data-del title="Excluir">${icon('trash')}</button>
              </td>
            </tr>`).join('')}</tbody>
        </table></div>` : `<div class="empty small" style="padding:24px">${costs.length ? 'Nenhum custo neste filtro.' : 'Nenhum custo lançado. Use "Novo custo" para registrar domínio, taxas e ferramentas.'}</div>`}
      </div>`;
    el.querySelectorAll('[data-cf]').forEach((b) => b.addEventListener('click', () => { costFilter = b.dataset.cf; renderCosts(el, costs); }));
    const byRow = (b) => costs.find((c) => c.id === Number(b.closest('tr').dataset.id));
    el.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', async () => { if (await costDialog({ cost: byRow(b) })) load(); }));
    el.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', async () => {
      const c = byRow(b);
      if (!(await confirmDialog({ title: 'Excluir custo', message: `Excluir "${c.description || labelOf('costCategories', c.category)}"${c.recurring_monthly ? ' e todas as suas ocorrências mensais' : ''}?`, confirmLabel: 'Excluir', danger: true }))) return;
      try { await api.del(`/costs/${c.id}`); toast('Custo excluído'); load(); } catch (err) { toastError(err); }
    }));
  }

  await load();
}

function hoursCard(f) {
  const h = f.hours;
  const stat = (label, v, sub = '') => `<div class="stat"><div class="label">${label}</div><div class="value">${v}</div>${sub ? `<div class="sub">${sub}</div>` : ''}</div>`;
  return `
    <div class="card"><div class="card-header"><h3>Horas</h3></div><div class="card-body">
      <div class="stat-grid" style="margin-bottom:14px">
        ${stat('Por projeto fechado', h.avg_min_per_project === null ? '—' : fmtDuration(h.avg_min_per_project), 'só horas do próprio projeto')}
        ${stat('Por fechamento (total)', h.avg_min_per_closing_all === null ? '—' : fmtDuration(h.avg_min_per_closing_all), 'inclui leads que não fecharam')}
        ${stat('Em leads que não fecharam', fmtDuration(h.lost_min), `de ${fmtDuration(h.total_min)} no período`)}
      </div>
      <div class="section-title">Por tipo de trabalho</div>
      ${barList(f.hours_by_type.map((x) => ({ label: labelOf('workTypes', x.type), value: x.minutes, display: fmtDuration(x.minutes) })), { empty: 'Nenhuma hora registrada no período.' })}
    </div></div>`;
}

function groupCard(f, group) {
  const rows = f[group];
  const name = group === 'by_niche' ? 'Nicho' : 'Tipo de site';
  return `
    <div class="card" data-group-card>
      <div class="card-header"><h3>Comparação</h3>
        <div class="seg"><button data-group="by_niche" class="${group === 'by_niche' ? 'active' : ''}">Nicho</button><button data-group="by_site_type" class="${group === 'by_site_type' ? 'active' : ''}">Tipo de site</button></div>
      </div>
      ${rows.length ? `<div class="table-wrap"><table class="table">
        <thead><tr><th>${name}</th><th class="num">Fech.</th><th class="num">Faturamento</th><th class="num">Lucro</th><th class="num">Ticket médio</th><th class="num">Valor da hora</th></tr></thead>
        <tbody>${rows.map((r) => `<tr><td>${esc(r.label)}</td><td class="num">${r.closings}</td><td class="num">${money(r.revenue_cents)}</td><td class="num">${signed(r.profit_cents)}</td><td class="num">${money(r.avg_ticket_cents)}</td><td class="num">${hourly(r.hourly_cents)}</td></tr>`).join('')}</tbody>
      </table></div>
      <div class="small faint" style="padding:8px 16px 12px">Lucro por ${name.toLowerCase()} desconta só os custos ligados aos projetos (custos gerais ficam fora).</div>`
      : '<div class="empty small" style="padding:24px">Nenhum fechamento no período.</div>'}
    </div>`;
}

function projectsCard(list) {
  return `
    <div class="card">
      <div class="card-header"><h3>Resultado por projeto</h3><span class="small faint">${list.length} fechamento(s) no período</span></div>
      ${list.length ? `<div class="table-wrap"><table class="table">
        <thead><tr><th>Projeto</th><th>Fechado em</th><th class="num">Faturamento</th><th class="num">Custos</th><th class="num">Lucro</th><th class="num">Horas</th><th class="num">Valor da hora</th><th>Pagamento</th></tr></thead>
        <tbody>${list.map((p) => `
          <tr class="clickable" onclick="location.hash='#/leads/${p.lead_id}?tab=deal'">
            <td><div class="cell-title">${esc(p.business_name)}</div><div class="cell-sub">${esc([p.niche_name, p.site_type].filter(Boolean).join(' · ') || '—')}</div></td>
            <td class="nowrap muted">${fmtDate(p.closed_at)}</td>
            <td class="num">${money(p.revenue_cents)}</td>
            <td class="num">${money(p.costs_cents)}</td>
            <td class="num">${signed(p.profit_cents)}</td>
            <td class="num">${p.minutes ? fmtDuration(p.minutes) : '—'}</td>
            <td class="num">${hourly(p.hourly_cents)}</td>
            <td><span class="badge ${p.payment_status === 'pago' ? 'ok' : 'warn'}">${p.payment_status === 'pago' ? 'Pago' : 'Pendente'}</span></td>
          </tr>`).join('')}</tbody>
      </table></div>` : '<div class="empty small" style="padding:24px">Nenhum fechamento no período.</div>'}
    </div>`;
}

function historyCard(history) {
  return `
    <div class="card" data-history>
      <div class="card-header"><h3>Histórico mês a mês</h3></div>
      <div class="table-wrap"><table class="table">
        <thead><tr><th>Mês</th><th class="num">Meta</th><th class="num">Faturado</th><th style="width:18%">Atingido</th><th class="num">Fech.</th><th class="num">Ticket médio</th><th class="num">Custos</th><th class="num">Lucro</th><th></th></tr></thead>
        <tbody>${history.map((m) => `
          <tr>
            <td class="nowrap">${fmtMonth(m.month)}</td>
            <td class="num">${m.target_cents === null ? '—' : money(m.target_cents)}${m.inherited ? '<span class="faint" title="Repetindo a meta do mês anterior"> ↺</span>' : ''}</td>
            <td class="num">${money(m.revenue_cents)}</td>
            <td>${m.pct === null ? '<span class="faint">—</span>' : `<div class="row" style="gap:8px"><div class="progress grow ${m.pct >= 1 ? 'done' : ''}"><div style="width:${Math.min(100, m.pct * 100)}%"></div></div><span class="num small" style="min-width:38px;text-align:right">${pct(m.pct)}</span></div>`}</td>
            <td class="num">${m.closings}</td>
            <td class="num">${m.closings ? money(Math.round(m.revenue_cents / m.closings)) : '—'}</td>
            <td class="num">${money(m.costs_cents)}</td>
            <td class="num">${signed(m.profit_cents)}</td>
            <td class="right"><button class="btn btn-ghost btn-sm" data-edit-goal="${m.month}">Meta</button></td>
          </tr>`).join('')}</tbody>
      </table></div>
    </div>`;
}
