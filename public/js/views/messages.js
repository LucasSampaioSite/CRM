// Mensagens: modelos (cadastro) e desempenho por modelo (geral e por nicho).
import { api, qs } from '../api.js';
import { esc, h } from '../util.js';
import { state, domain, labelOf, prefs } from '../state.js';
import { options } from '../components/status.js';
import { icon } from '../components/icons.js';
import { periodFilter } from '../components/periodFilter.js';
import { templateDialog } from '../components/templateEditor.js';
import { confirmDialog } from '../components/modal.js';
import { toast, toastError } from '../components/toast.js';
import { setTopbarActions } from '../shell.js';

const pct = (v) => (v === null || v === undefined ? '—' : `${Math.round(v * 100)}%`);

export async function render(view, { query }) {
  let tab = query.tab === 'desempenho' ? 'desempenho' : 'modelos';
  let templates = [];

  view.innerHTML = `
    <div class="page-header">
      <div><h1>Mensagens</h1><div class="subtitle">Modelos com variáveis e desempenho de cada modelo</div></div>
    </div>
    <div class="tabs">
      <button class="tab" data-tab="modelos">Modelos</button>
      <button class="tab" data-tab="desempenho">Desempenho</button>
    </div>
    <div data-body></div>`;

  const body = view.querySelector('[data-body]');
  view.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => { tab = b.dataset.tab; show(); }));

  async function show() {
    view.querySelectorAll('[data-tab]').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
    history.replaceState(null, '', `#/mensagens${tab === 'desempenho' ? '?tab=desempenho' : ''}`);
    templates = await api.get('/message-templates');
    if (tab === 'modelos') renderTemplates();
    else renderStats();
  }

  // ---------- Modelos ----------
  function renderTemplates() {
    setTopbarActions(`<button class="btn btn-primary" data-new>${icon('plus')} Novo modelo</button>`)
      .querySelector('[data-new]').addEventListener('click', async () => { if (await templateDialog()) show(); });

    if (!templates.length) {
      body.innerHTML = '<div class="empty"><h3>Nenhum modelo cadastrado</h3><p>Crie modelos para primeiro contato, reenvio, valores, pós-venda, recontato e venda extra.</p></div>';
      return;
    }
    body.innerHTML = domain().templateTypes.map((t) => {
      const list = templates.filter((x) => x.type === t.key);
      if (!list.length) return '';
      return `
        <h3 class="section-title" style="margin-top:20px">${esc(t.label)}</h3>
        <div class="grid grid-2">
          ${list.map((x) => `
            <div class="card tpl-card ${x.active ? '' : 'inactive'}" data-id="${x.id}">
              <div class="card-header">
                <h3 class="ellipsis">${esc(x.name)}</h3>
                <div class="row">
                  ${x.active ? '' : '<span class="badge">Inativo</span>'}
                  <span class="small faint">${x.sent_count} envio(s)</span>
                  <button class="btn btn-ghost btn-icon btn-sm" data-edit title="Editar">${icon('edit')}</button>
                  <button class="btn btn-ghost btn-icon btn-sm" data-del title="Excluir">${icon('trash')}</button>
                </div>
              </div>
              <div class="card-body"><div class="tpl-body">${esc(x.body)}</div></div>
            </div>`).join('')}
        </div>`;
    }).join('');

    const byId = (el) => templates.find((x) => x.id === Number(el.closest('[data-id]').dataset.id));
    body.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', async () => {
      if (await templateDialog(byId(b))) show();
    }));
    body.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', async () => {
      const t = byId(b);
      const msg = t.sent_count
        ? `"${t.name}" já foi usado em ${t.sent_count} envio(s). Ele será desativado (o histórico de desempenho é mantido).`
        : `Excluir o modelo "${t.name}"?`;
      if (!(await confirmDialog({ title: 'Excluir modelo', message: msg, confirmLabel: t.sent_count ? 'Desativar' : 'Excluir', danger: true }))) return;
      try { await api.del(`/message-templates/${t.id}`); toast(t.sent_count ? 'Modelo desativado' : 'Modelo excluído'); show(); } catch (err) { toastError(err); }
    }));
  }

  // ---------- Desempenho ----------
  async function renderStats() {
    setTopbarActions('');
    const filters = { period: 'all', from: '', to: '', niche_id: '', ...prefs.get('messages.filters', {}) };
    body.innerHTML = `
      <div class="filter-bar">
        <select class="select" data-niche>${options(state.niches, filters.niche_id, { empty: 'Todos os nichos' })}</select>
        <span data-period></span>
        <span class="small faint">Período considera a data dos envios.</span>
      </div>
      <div data-stats><div class="muted small">Carregando…</div></div>`;
    body.querySelector('[data-period]').appendChild(periodFilter(filters, (p) => { Object.assign(filters, p); save(); }));
    body.querySelector('[data-niche]').addEventListener('change', (e) => { filters.niche_id = e.target.value; save(); });
    function save() { prefs.set('messages.filters', filters); load(); }

    async function load() {
      const stats = await api.get(`/message-stats${qs({ ...filters, period: filters.period === 'all' ? '' : filters.period })}`);
      const el = body.querySelector('[data-stats]');
      el.innerHTML = '';
      el.appendChild(highlights(stats));
      el.appendChild(statsTable(stats.rows, stats.ranking, 'Todos os modelos'));
      if (!filters.niche_id && stats.by_niche.length) {
        el.appendChild(h('<h3 class="section-title" style="margin-top:24px">Por nicho</h3>'));
        for (const n of stats.by_niche) el.appendChild(statsTable(n.rows, n.ranking, n.niche_name));
      }
      el.appendChild(h(`<p class="small faint" style="margin-top:12px">
        Resposta: envio seguido de resposta do cliente antes do próximo envio. Fechamento: crédito ao modelo do primeiro contato do lead;
        "Últ. antes da resposta" credita o último modelo enviado antes da resposta que levou ao fechamento.
        Melhor/pior exigem pelo menos ${stats.min_sample} envios (resposta) ou ${stats.min_sample} leads de primeiro contato (fechamento).</p>`));
    }
    await load();
  }

  const tplName = (id) => (id ? templates.find((t) => t.id === id)?.name ?? `#${id}` : 'Sem modelo (texto livre)');

  function highlights(stats) {
    const { response, close } = stats.ranking;
    const item = (label, id, kind) => `
      <div class="card kpi">
        <div class="kpi-label">${label}</div>
        <div class="kpi-value" style="font-size:15px">${id ? esc(tplName(id)) : '<span class="faint">amostra insuficiente</span>'}</div>
        ${id ? `<div class="kpi-sub">${kind}</div>` : ''}
      </div>`;
    const rowOf = (id) => stats.rows.find((r) => r.template_id === id);
    return h(`<div class="grid grid-4" style="margin-bottom:16px">
      ${item('Melhor para fechar', close.best, close.best ? `${pct(rowOf(close.best).close_rate)} de fechamento` : '')}
      ${item('Pior para fechar', close.worst, close.worst ? `${pct(rowOf(close.worst).close_rate)} de fechamento` : '')}
      ${item('Melhor taxa de resposta', response.best, response.best ? `${pct(rowOf(response.best).response_rate)} de resposta` : '')}
      ${item('Pior taxa de resposta', response.worst, response.worst ? `${pct(rowOf(response.worst).response_rate)} de resposta` : '')}
    </div>`);
  }

  function statsTable(rows, ranking, title) {
    const tag = (id) => [
      ranking.close.best === id ? '<span class="badge ok">Melhor fechamento</span>' : '',
      ranking.close.worst === id ? '<span class="badge danger">Pior fechamento</span>' : '',
      ranking.response.best === id ? '<span class="badge ok">Melhor resposta</span>' : '',
      ranking.response.worst === id ? '<span class="badge danger">Pior resposta</span>' : '',
    ].join(' ');
    const sorted = [...rows].sort((a, b) => b.sends - a.sends);
    return h(`
      <div class="card" style="margin-bottom:16px">
        <div class="card-header"><h3>${esc(title)}</h3></div>
        ${sorted.length ? `
        <div class="table-wrap"><table class="table">
          <thead><tr>
            <th>Modelo</th><th class="right">Envios</th><th class="right">Leads</th><th class="right">Respostas</th>
            <th class="right">Taxa resp.</th><th class="right">1º contato</th><th class="right">Fechados</th>
            <th class="right">Taxa fech.</th><th class="right" title="Último modelo antes da resposta">Últ. antes da resp.</th>
          </tr></thead>
          <tbody>${sorted.map((r) => {
            const t = templates.find((x) => x.id === r.template_id);
            return `<tr>
              <td><div class="cell-title">${esc(tplName(r.template_id))}</div>
                <div class="cell-sub">${t ? esc(labelOf('templateTypes', t.type)) : ''} ${tag(r.template_id)}</div></td>
              <td class="right num">${r.sends}</td>
              <td class="right num">${r.leads}</td>
              <td class="right num">${r.responses}</td>
              <td class="right num">${pct(r.response_rate)}</td>
              <td class="right num">${r.first_contact_leads}</td>
              <td class="right num">${r.closings}</td>
              <td class="right num">${pct(r.close_rate)}</td>
              <td class="right num">${r.closings_secondary}</td>
            </tr>`;
          }).join('')}</tbody>
        </table></div>` : '<div class="empty small">Nenhum envio no período.</div>'}
      </div>`);
  }

  await show();
}
