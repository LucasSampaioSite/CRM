// Projeto (desenvolvimento), separado do comercial do lead: visão geral (pasta,
// miniatura, aprendizados), pontos de mudança, checklist e entrega, horas e prompts.
import { api } from '../api.js';
import { esc, h, fmtDate, fmtMoney, externalUrl, daysSince } from '../util.js';
import { statusBadge } from '../components/status.js';
import { icon } from '../components/icons.js';
import { changeStatusDialog } from '../components/statusChange.js';
import { fmtDuration } from '../components/timer.js';
import { toast, toastError } from '../components/toast.js';
import { setTopbarActions, setTitle } from '../shell.js';
import { renderOverviewTab } from './projectTabs/overviewTab.js';
import { renderChangesTab } from './projectTabs/changesTab.js';
import { renderDeliveryTab } from './projectTabs/deliveryTab.js';
import { renderHoursTab } from './projectTabs/hoursTab.js';
import { renderPromptsTab } from './projectTabs/promptsTab.js';

export const PHASES = {
  demo: { label: 'Demo', cls: '' },
  desenvolvimento: { label: 'Em desenvolvimento', cls: 'warn' },
  suporte: { label: 'Suporte', cls: 'info' },
  concluido: { label: 'Concluído', cls: 'ok' },
  recusado: { label: 'Recusado', cls: '' },
};
export const phaseBadge = (p) => `<span class="badge ${PHASES[p]?.cls || ''}">${esc(PHASES[p]?.label || p)}</span>`;

const TABS = [
  { key: 'overview', label: () => 'Visão geral', render: renderOverviewTab },
  { key: 'changes', label: (p) => `Pontos de mudança${p.pending_changes ? ` (${p.pending_changes})` : ''}`, render: renderChangesTab },
  { key: 'delivery', label: () => 'Checklist e entrega', render: renderDeliveryTab, when: (p) => !!p.closed_at },
  { key: 'hours', label: () => 'Horas', render: renderHoursTab },
  { key: 'prompts', label: () => 'Prompts', render: renderPromptsTab },
];
const visibleTabs = (p) => TABS.filter((t) => !t.when || t.when(p));

export async function render(view, { params, query }) {
  const id = Number(params.id);
  let project;
  try {
    project = await api.get(`/projects/${id}`);
  } catch {
    view.innerHTML = '<div class="empty"><h3>Projeto não encontrado</h3><p><a href="#/projetos">Voltar para Projetos</a></p></div>';
    return;
  }
  let activeTab = visibleTabs(project).some((t) => t.key === query.tab) ? query.tab : 'overview';
  setTopbarActions('');

  const ctx = {
    get lead() { return project; },
    async reload() { project = await api.get(`/projects/${id}`); renderHeader(); renderSide(); },
    async refreshAll() {
      await ctx.reload();
      if (!visibleTabs(project).some((t) => t.key === activeTab)) activeTab = 'overview';
      renderTabs();
      renderTab();
    },
    showTab(key) { activeTab = key; renderTabs(); renderTab(); },
  };

  view.innerHTML = `
    <a href="#/projetos" class="btn btn-ghost btn-sm" style="margin:-4px 0 12px -8px">${icon('back')} Projetos</a>
    <div data-header></div>
    <div class="tabs" data-tabs></div>
    <div class="detail-layout">
      <div data-tab-body></div>
      <aside class="stack" data-side></aside>
    </div>`;

  function renderHeader() {
    const p = project;
    setTitle(p.business_name);
    const meta = [p.niche_name, p.city, p.site_type].filter(Boolean).map(esc).join(' · ');
    view.querySelector('[data-header]').innerHTML = `
      <div class="page-header">
        <div class="grow">
          <div class="row wrap" style="gap:10px"><h1>${esc(p.business_name)}</h1>${phaseBadge(p.phase)}</div>
          <div class="subtitle">${meta || '<span class="faint">Sem nicho/cidade</span>'}</div>
        </div>
        <div class="row wrap">
          ${p.folder_path ? `<button class="btn" data-h-open>${icon('folder')} Pasta</button><button class="btn" data-h-vscode>${icon('code')} VS Code</button>` : ''}
          ${p.demo_url ? `<a class="btn" href="${esc(externalUrl(p.demo_url))}" target="_blank" rel="noopener">${icon('link')} Demo</a>` : ''}
          <a class="btn" href="#/prompts?lead=${p.id}">${icon('prompt')} Gerar prompt</a>
          <a class="btn btn-primary" href="#/leads/${p.id}" title="Dados, mensagens, demo, fechamento e pós-venda">Comercial</a>
        </div>
      </div>`;
    const act = (sel, url, msg) => view.querySelector(sel)?.addEventListener('click', async () => {
      try { await api.post(url); toast(msg); } catch (err) { toastError(err); }
    });
    act('[data-h-open]', `/leads/${p.id}/folder/open`, 'Abrindo a pasta…');
    act('[data-h-vscode]', `/leads/${p.id}/folder/vscode`, 'Abrindo no VS Code…');
  }

  function renderTabs() {
    const el = view.querySelector('[data-tabs]');
    el.innerHTML = visibleTabs(project).map((t) => `<button class="tab ${t.key === activeTab ? 'active' : ''}" data-tab="${t.key}">${esc(t.label(project))}</button>`).join('');
    el.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => ctx.showTab(b.dataset.tab)));
  }

  function renderTab() {
    const body = view.querySelector('[data-tab-body]');
    body.innerHTML = '';
    history.replaceState(null, '', `#/projetos/${id}${activeTab === 'overview' ? '' : `?tab=${activeTab}`}`);
    if (activeTab === 'overview' && project.learnings_required) {
      body.appendChild(h('<div class="banner warn" style="margin-bottom:16px"><div class="grow"><b>Aprendizados pendentes.</b> Registre o que o cliente gostou, criticou e o que replicar (no fim da página).</div></div>'));
    }
    TABS.find((t) => t.key === activeTab).render(body, ctx);
  }

  function renderSide() {
    const p = project;
    const supportOver = p.status === 'fechado' && p.support_until && daysSince(p.support_until) > 0;
    const side = view.querySelector('[data-side]');
    side.innerHTML = `
      <div class="card">
        <div class="card-header"><h3>Resumo</h3>${statusBadge(p.status)}</div>
        <div class="card-body">
          <dl class="kv">
            <dt>Pontos de mudança</dt><dd>${p.pending_changes ? `<span class="badge ${p.overdue_changes ? 'danger' : 'warn'}">${p.pending_changes} pendente(s)</span>` : (p.total_changes ? 'todos feitos' : '—')}</dd>
            ${p.closed_at ? `<dt>Checklist</dt><dd>${p.checklist_done}/${p.checklist_total}</dd>
            <dt>Entrega</dt><dd>${p.delivered_at ? fmtDate(p.delivered_at) : '<span class="faint">não entregue</span>'}</dd>
            <dt>Suporte até</dt><dd>${p.support_until ? fmtDate(p.support_until) : '<span class="faint">começa na entrega</span>'}</dd>
            <dt>Valor final</dt><dd>${fmtMoney(p.final_value_cents)}</dd>` : ''}
            <dt>Horas</dt><dd>${p.hours_min ? fmtDuration(p.hours_min) : '—'}</dd>
            <dt>Prompts gerados</dt><dd>${p.prompts_count || 0}</dd>
            <dt>Repositório</dt><dd>${p.repo_url ? `<a href="${esc(externalUrl(p.repo_url))}" target="_blank" rel="noopener">abrir</a>` : '—'}</dd>
          </dl>
        </div>
      </div>
      ${supportOver ? '<div class="card"><div class="card-body stack" style="gap:8px"><div class="small muted">O suporte terminou.</div><button class="btn" data-conclude>Mover para Concluído</button></div></div>' : ''}`;
    side.querySelector('[data-conclude]')?.addEventListener('click', async () => {
      if (await changeStatusDialog(p, 'concluido')) ctx.refreshAll();
    });
  }

  renderHeader();
  renderTabs();
  renderSide();
  renderTab();
}
