// Dashboard: alertas, resumo, meta do mês, financeiro, funil, tempos por etapa,
// conversão (nicho/cidade/origem/tipo de site), recusas e modelos.
// O filtro de período vale para tudo, exceto alertas, cards de resumo, meta e
// financeiro (mês atual x acumulado).
import { api } from '../api.js';
import { esc, fmtMoney } from '../util.js';
import { prefs } from '../state.js';
import { setTopbarActions } from '../shell.js';
import { periodFilter } from '../components/periodFilter.js';
import { renderAlertsPanel } from '../components/alertsPanel.js';
import { barList, pct, fmtDays, fmtMonth } from '../components/charts.js';
import { fmtDuration } from '../components/timer.js';

const money = (c) => fmtMoney(c, { compact: true });
const DIMENSIONS = [
  { key: 'by_niche', label: 'Nicho' },
  { key: 'by_city', label: 'Cidade' },
  { key: 'by_source', label: 'Origem' },
  { key: 'by_site_type', label: 'Tipo de site' },
];

export async function render(view) {
  setTopbarActions('');
  const filters = { period: 'month', ...prefs.get('dashboard.period', {}) };
  let dim = prefs.get('dashboard.dim', 'by_niche');

  view.innerHTML = `
    <div class="page-header">
      <div><h1>Dashboard</h1><div class="subtitle">Alertas, metas e indicadores do funil</div></div>
      <div data-period></div>
    </div>
    <div data-alerts style="margin-bottom:16px"></div>
    <div data-body><div class="muted small">Carregando…</div></div>`;

  const pf = periodFilter(filters, (p) => { Object.assign(filters, p); prefs.set('dashboard.period', filters); load(); });
  pf.querySelector('[data-preset]').title = 'Período dos indicadores (alertas, resumo, meta e financeiro não mudam)';
  view.querySelector('[data-period]').appendChild(pf);

  const alerts = view.querySelector('[data-alerts]');
  renderAlertsPanel(alerts, { onChange: () => { renderAlertsPanel(alerts); load(); } });

  async function load() {
    const q = new URLSearchParams({ period: filters.period, from: filters.from || '', to: filters.to || '' });
    const d = await api.get(`/dashboard?${q}`);
    const body = view.querySelector('[data-body]');
    if (!body) return;
    body.innerHTML = layout(d, dim);
    last = d;
  }
  let last = null;
  // Abas da conversão (nicho/cidade/origem/tipo de site): troca só o card
  view.querySelector('[data-body]').addEventListener('click', (e) => {
    const b = e.target.closest('[data-dim]');
    if (!b || !last) return;
    dim = b.dataset.dim;
    prefs.set('dashboard.dim', dim);
    view.querySelector('[data-conversion]').outerHTML = conversionCard(last, dim);
  });
  await load();
}

// ---------- Layout ----------
function layout(d, dim) {
  const c = d.counts;
  const periodLabel = { month: 'no mês', '30d': 'em 30 dias', all: 'no total', custom: 'no período' }[d.period.preset] || 'no período';
  const kpi = (label, value, sub, href) => `
    <a class="card kpi" href="${href}" style="text-decoration:none;color:inherit">
      <div class="kpi-label">${label}</div><div class="kpi-value">${value}</div>${sub ? `<div class="kpi-sub">${sub}</div>` : ''}
    </a>`;
  return `
    <div class="grid grid-4" style="margin-bottom:16px">
      ${kpi('Leads em aberto', c.open, `${c.new_in_period} novo(s) ${periodLabel}`, '#/leads')}
      ${kpi('Projetos em desenvolvimento', c.in_progress, 'fechados: em desenvolvimento ou em suporte', '#/projetos')}
      ${kpi('Concluídos', c.completed, '', '#/concluidos')}
      ${kpi('Recusados', c.refused, '', '#/recusados')}
    </div>
    <div class="grid grid-2" style="margin-bottom:16px">
      ${goalCard(d.goal)}
      ${financeCard(d.finance)}
    </div>
    <div class="grid grid-2" style="margin-bottom:16px">
      ${funnelCard(d)}
      ${timesCard(d.times)}
    </div>
    <div style="margin-bottom:16px">${conversionCard(d, dim)}</div>
    <div class="grid grid-2" style="margin-bottom:16px">
      ${refusalCard(d.refusals)}
      ${refusalStageCard(d.refusals)}
    </div>
    <div class="grid grid-3">
      ${templateCard(d.best_template)}
      ${rehireCard(d.rehire)}
      ${ticketNicheCard(d.finance)}
    </div>`;
}

function card(title, body, extra = '') {
  return `<div class="card"><div class="card-header"><h3>${title}</h3>${extra}</div><div class="card-body">${body}</div></div>`;
}

function goalCard(g) {
  const monthName = fmtMonth(g.month, { long: true });
  if (g.target_cents === null) {
    return card(`Meta de ${monthName}`, `
      <div class="goal-big">${money(g.revenue_cents)}</div>
      <div class="muted small" style="margin:4px 0 12px">faturado no mês · ${g.closings} fechamento(s)</div>
      <a class="btn btn-sm" href="#/financeiro">Definir meta mensal</a>`);
  }
  const p = g.pct ?? 0;
  const hit = g.remaining_cents === 0;
  const need = hit
    ? '<b>Meta batida.</b>'
    : g.projects_needed !== null
      ? `Faltam <b>${money(g.remaining_cents)}</b> ≈ <b>${g.projects_needed} projeto(s)</b> <span class="faint">(ticket médio ${money(g.ticket_cents)})</span>`
      : `Faltam <b>${money(g.remaining_cents)}</b> <span class="faint">(sem fechamentos para calcular o ticket médio)</span>`;
  return card(`Meta de ${monthName}`, `
    <div class="row between" style="align-items:flex-end">
      <div><div class="goal-big">${money(g.revenue_cents)}</div><div class="muted small">de ${money(g.target_cents)}${g.inherited ? ' <span class="faint">(meta do mês anterior)</span>' : ''}</div></div>
      <div class="goal-big muted" style="font-size:18px">${pct(p)}</div>
    </div>
    <div class="progress lg ${hit ? 'done' : ''}" style="margin:12px 0"><div style="width:${Math.min(100, p * 100)}%"></div></div>
    <div class="small">${need}</div>
    ${g.negotiating ? `<div class="small muted" style="margin-top:6px">Em negociação: ${g.negotiating} lead(s)${g.negotiating_cents ? `, ${money(g.negotiating_cents)} propostos` : ''}</div>` : ''}`,
  '<a class="btn btn-sm btn-ghost" href="#/financeiro">Editar</a>');
}

// Mês atual x acumulado (não depende do filtro de período)
function financeCard(f) {
  const row = (label, p, a, cls = '') => `<tr><td class="muted">${label}</td><td class="num ${cls && p < 0 ? cls : ''}">${money(p)}</td><td class="num ${cls && a < 0 ? cls : ''}">${money(a)}</td></tr>`;
  const m = f.month;
  const hourly = m.hourly_cents;
  return `
    <div class="card">
      <div class="card-header"><h3>Financeiro</h3><a class="btn btn-sm btn-ghost" href="#/financeiro">Detalhes</a></div>
      <table class="table">
        <thead><tr><th></th><th class="num">Mês atual</th><th class="num">Acumulado</th></tr></thead>
        <tbody>
          ${row('Faturamento', m.revenue_cents, f.all.revenue_cents)}
          ${row('Custos', m.costs_cents, f.all.costs_cents)}
          ${row('Lucro', m.profit_cents, f.all.profit_cents, 'neg')}
          <tr><td class="muted">Ticket médio</td><td class="num">${money(m.avg_ticket_cents)}</td><td class="num">${money(f.all.avg_ticket_cents)}</td></tr>
          <tr><td class="muted">Valor da hora</td><td class="num">${hourly === null ? '—' : `${money(hourly)}/h`}</td><td class="num">${f.all.hourly_cents === null ? '—' : `${money(f.all.hourly_cents)}/h`}</td></tr>
        </tbody>
      </table>
    </div>`;
}

function funnelCard(d) {
  const top = d.funnel[0].count || 1;
  const steps = d.funnel.map((s) => `
    <div class="funnel-step" title="${esc(s.label)}: ${s.count}${s.pass_rate !== null ? ` (${pct(s.pass_rate)} da etapa anterior)` : ''}">
      <div>${esc(s.label)}</div>
      <div class="funnel-bar"><div style="width:${Math.max(s.count ? 4 : 0, (s.count / top) * 100)}%">${s.count}</div></div>
      <div class="funnel-rate">${s.pass_rate === null ? '' : `${pct(s.pass_rate)} passaram`}</div>
    </div>`).join('');
  const conv = d.conversion;
  return card('Funil', d.funnel[0].count
    ? `<div class="funnel">${steps}</div>
       <div class="small muted" style="margin-top:12px">Conversão geral (contatados → fechados): <b style="color:var(--text)">${pct(conv.rate)}</b> · ${conv.closed} de ${conv.contacted}</div>`
    : '<div class="empty small" style="padding:20px">Nenhum lead entrou no funil no período.</div>',
  '<span class="small faint">leads que entraram no período</span>');
}

function timesCard(t) {
  const stat = (label, v) => `<div class="stat"><div class="label">${label}</div><div class="value">${fmtDays(v.avg_days)}</div><div class="sub">${v.n} lead(s)</div></div>`;
  const stages = t.by_stage.map((s) => ({
    label: s.label,
    value: s.avg_days || 0,
    display: s.avg_days === null ? '—' : fmtDays(s.avg_days),
    sub: s.n ? `${s.n} saída(s)` : '',
    title: `${s.label}: média ${s.avg_days === null ? '—' : fmtDays(s.avg_days)} (${s.n} saída(s))${s.current_n ? ` · agora ${s.current_n} lead(s) parado(s) aqui, há ${fmtDays(s.current_avg_days)} em média` : ''}`,
  }));
  const stuck = t.by_stage.filter((s) => s.current_n).map((s) => `${esc(s.label)}: ${s.current_n} há ${fmtDays(s.current_avg_days)}`).join(' · ');
  return card('Tempos médios', `
    <div class="stat-grid" style="margin-bottom:14px">
      ${stat('1º contato → resposta', t.first_contact_to_response)}
      ${stat('1º contato → fechamento', t.first_contact_to_close)}
    </div>
    <div class="section-title">Tempo em cada etapa</div>
    ${barList(stages, { empty: 'Nenhum lead mudou de etapa no período.' })}
    ${stuck ? `<div class="small faint" style="margin-top:8px">Parados agora: ${stuck}</div>` : ''}`);
}

function conversionCard(d, dim) {
  const rows = d.conversion[dim] || [];
  const tabs = `<div class="seg">${DIMENSIONS.map((x) => `<button data-dim="${x.key}" class="${x.key === dim ? 'active' : ''}">${x.label}</button>`).join('')}</div>`;
  const top = d.top_niche_closing;
  const worst = d.top_niche_refusing;
  const highlight = `
    <div class="stat-grid" style="padding:12px 16px;border-bottom:1px solid var(--border)">
      <div class="stat"><div class="label">Nicho que mais fecha</div><div class="value">${top ? esc(top.label) : '—'}</div><div class="sub">${top ? `${top.closed} fechado(s) · ${pct(top.rate)}` : ''}</div></div>
      <div class="stat"><div class="label">Nicho que mais recusa</div><div class="value">${worst ? esc(worst.label) : '—'}</div><div class="sub">${worst ? `${worst.count} recusa(s)` : ''}</div></div>
      <div class="stat"><div class="label">Conversão geral</div><div class="value">${pct(d.conversion.rate)}</div><div class="sub">${d.conversion.closed} de ${d.conversion.contacted} contatados</div></div>
    </div>`;
  const maxRate = Math.max(...rows.map((r) => r.rate || 0), 0.0001);
  const table = rows.length ? `
    <div class="table-wrap"><table class="table">
      <thead><tr><th>${esc(DIMENSIONS.find((x) => x.key === dim).label)}</th><th class="num">Contatados</th><th class="num">Fechados</th><th class="num">Recusados</th><th style="width:28%">Conversão</th><th class="num">Ticket médio</th></tr></thead>
      <tbody>${rows.map((r) => `
        <tr>
          <td>${esc(r.label)}</td>
          <td class="num">${r.contacted}</td>
          <td class="num">${r.closed}</td>
          <td class="num">${r.refused}</td>
          <td><div class="row" style="gap:8px"><div class="bar-track grow"><div class="bar-fill" style="width:${((r.rate || 0) / maxRate) * 100}%"></div></div><span class="num small" style="min-width:38px;text-align:right">${pct(r.rate)}</span></div></td>
          <td class="num">${money(r.avg_ticket_cents)}</td>
        </tr>`).join('')}</tbody>
    </table></div>` : '<div class="empty small" style="padding:20px">Nenhum lead contatado no período.</div>';
  return `<div class="card" data-conversion><div class="card-header"><h3>Conversão</h3>${tabs}</div>${highlight}${table}</div>`;
}

function refusalCard(r) {
  const before = r.by_demo_stage.find((s) => s.key === 'antes_demo')?.count || 0;
  const after = r.by_demo_stage.find((s) => s.key === 'depois_demo')?.count || 0;
  return card('Motivos de recusa', `
    ${barList(r.by_reason.map((x) => ({ label: x.label, value: x.count, display: `${x.count} · ${pct(x.count / r.total)}` })), { empty: 'Nenhuma recusa no período.' })}
    ${r.total ? `<div class="stat-grid" style="margin-top:14px">
      <div class="stat"><div class="label">Antes de ver a demo</div><div class="value">${before}</div><div class="sub">${pct(before / r.total)}</div></div>
      <div class="stat"><div class="label">Depois de ver a demo</div><div class="value">${after}</div><div class="sub">${pct(after / r.total)}</div></div>
    </div>` : ''}`,
  `<span class="small faint">${r.total} recusa(s)</span>`);
}

function refusalStageCard(r) {
  const total = r.by_funnel_stage.reduce((s, x) => s + x.count, 0);
  const top = [...r.by_funnel_stage].sort((a, b) => b.count - a.count)[0];
  return card('Em que etapa mais recusam', `
    ${barList(r.by_funnel_stage.map((x) => ({ label: x.label, value: x.count, display: `${x.count}${total ? ` · ${pct(x.count / total)}` : ''}` })), { empty: 'Nenhuma recusa no período.' })}
    ${total ? `<div class="small muted" style="margin-top:10px">A maior parte das recusas acontece em <b style="color:var(--text)">${esc(top.label)}</b>.</div>` : ''}`,
  '<span class="small faint">status de onde o lead saiu</span>');
}

function templateCard(t) {
  const b = t.by_close;
  const r = t.by_response;
  const body = b || r
    ? `${b ? `<div class="stat"><div class="label">Mais fecha</div><div class="value" style="font-size:15px">${esc(b.name)}</div><div class="sub">${pct(b.close_rate)} · ${b.closings} de ${b.first_contact_leads} leads</div></div>` : ''}
       ${r ? `<div class="stat" style="margin-top:12px"><div class="label">Mais recebe resposta</div><div class="value" style="font-size:15px">${esc(r.name)}</div><div class="sub">${pct(r.response_rate)} · ${r.sends} envio(s)</div></div>` : ''}`
    : `<div class="muted small">Ainda sem dados suficientes (mínimo de ${t.min_sample} envios por modelo e 2 modelos para comparar).</div>`;
  return card('Modelo de mensagem', body, '<a class="btn btn-sm btn-ghost" href="#/mensagens">Ver todos</a>');
}

function rehireCard(list) {
  const total = list.reduce((s, x) => s + x.count, 0);
  return card('Fechariam novos projetos?', total
    ? barList(list.map((x) => ({ label: x.label, value: x.count, display: `${x.count} · ${pct(x.count / total)}` })))
    : '<div class="muted small">Nenhuma resposta registrada no pós-venda.</div>',
  '<a class="btn btn-sm btn-ghost" href="#/concluidos">Concluídos</a>');
}

function ticketNicheCard(f) {
  const rows = f.by_niche;
  return card('Ticket médio por nicho', barList(rows.map((x) => ({
    label: x.label, value: x.avg_ticket_cents, display: money(x.avg_ticket_cents), sub: `${x.closings}x`,
  })), { empty: 'Nenhum fechamento no período.' }),
  `<span class="small faint">${f.hours.avg_min_per_project !== null ? `${fmtDuration(f.hours.avg_min_per_project)}/projeto` : ''}</span>`);
}
