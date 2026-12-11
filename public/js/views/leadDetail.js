// Detalhe do lead (comercial): cabeçalho com ações, abas e painel lateral de resumo.
// O desenvolvimento (pasta, pontos de mudança, checklist, horas, prompts) fica na
// tela do Projeto (#/projetos/:id).
import { api } from '../api.js';
import { esc, h, fmtMoney, fmtDate, fmtDateTime, fmtRelative, fmtPhone, waLink, igLink, externalUrl, daysSince, toInputDateTime, moneyInput, parseMoney } from '../util.js';
import { domain, labelOf, statusOf, state, reloadNiches } from '../state.js';
import { statusBadge, options } from '../components/status.js';
import { icon } from '../components/icons.js';
import { leadFormFields, readLeadForm } from '../components/leadForm.js';
import { renderTimeline, addEventDialog } from '../components/timeline.js';
import { changeStatusDialog } from '../components/statusChange.js';
import { confirmDialog } from '../components/modal.js';
import { toast, toastError } from '../components/toast.js';
import { navigate, setTopbarActions, setTitle } from '../shell.js';
import { renderMessagesTab } from './leadTabs/messagesTab.js';
import { renderDemoTab, demoStateBadge, leadDemoState as demoState } from './leadTabs/demoTab.js';
import { renderPostsaleTab } from './leadTabs/postsaleTab.js';
import { renderCostsCard } from './leadTabs/costsCard.js';
import { TYPE_BY_STATUS } from './projectTabs/hoursTab.js';
import { refreshTimer, fmtDuration } from '../components/timer.js';

// when(lead): a aba só aparece quando fizer sentido para o lead
const TABS = [
  { key: 'overview', label: 'Visão geral', render: renderOverview },
  { key: 'messages', label: 'Mensagens', render: renderMessagesTab },
  { key: 'demo', label: 'Demo', render: renderDemoTab },
  { key: 'deal', label: 'Fechamento', render: renderDealTab, when: (l) => !!l.closed_at },
  { key: 'postsale', label: 'Pós-venda', render: renderPostsaleTab, when: (l) => !!l.closed_at && ['fechado', 'concluido'].includes(l.status) },
  { key: 'refusal', label: 'Recusa', render: renderRefusalTab, when: (l) => l.refusal_count > 0 },
  { key: 'timeline', label: 'Linha do tempo', render: renderTimelineTab },
];
const visibleTabs = (lead) => TABS.filter((t) => !t.when || t.when(lead));

export async function render(view, { params, query }) {
  const id = Number(params.id);
  // Abas que passaram para o Projeto (links antigos)
  const moved = { project: '', hours: 'hours', prompts: 'prompts' };
  if (query.tab in moved) {
    navigate(`#/projetos/${id}${moved[query.tab] ? `?tab=${moved[query.tab]}` : ''}`, { replace: true });
    return;
  }
  let lead;
  try {
    lead = await api.get(`/leads/${id}`);
  } catch (err) {
    view.innerHTML = `<div class="empty"><h3>Lead não encontrado</h3><p><a href="#/leads">Voltar para a lista</a></p></div>`;
    return;
  }
  let activeTab = visibleTabs(lead).some((t) => t.key === query.tab) ? query.tab : 'overview';
  const cities = await api.get('/leads/cities');
  setTopbarActions('');

  const ctx = {
    get lead() { return lead; },
    cities,
    async reload() {
      lead = await api.get(`/leads/${id}`);
      renderHeader();
      renderSide();
    },
    async refreshAll() {
      await ctx.reload();
      if (!visibleTabs(lead).some((t) => t.key === activeTab)) activeTab = 'overview';
      renderTabs();
      renderTab();
    },
    showTab(key) { activeTab = key; renderTabs(); renderTab(); },
    // Tipo de modelo a pré-selecionar na aba Mensagens (ex.: vindo da aba Demo)
    setMessageType(type) { pendingMessageType = type; },
    consumeMessageType() { const t = pendingMessageType; pendingMessageType = null; return t; },
  };
  let pendingMessageType = query.msg || null;

  view.innerHTML = `
    <a href="#/leads" class="btn btn-ghost btn-sm" style="margin:-4px 0 12px -8px">${icon('back')} Leads</a>
    <div data-header></div>
    <div class="tabs" data-tabs></div>
    <div class="detail-layout">
      <div data-tab-body></div>
      <aside class="stack" data-side></aside>
    </div>`;

  function renderHeader() {
    setTitle(lead.business_name);
    const wa = waLink(lead.whatsapp);
    const ig = igLink(lead.instagram);
    const site = externalUrl(lead.site_url);
    const metaLine = [lead.niche_name, lead.city].filter(Boolean).map(esc).join(' · ');
    view.querySelector('[data-header]').innerHTML = `
      <div class="page-header">
        <div class="grow">
          <div class="row wrap" style="gap:10px">
            <h1>${esc(lead.business_name)}</h1>
            ${statusBadge(lead.status, { short: false })}
            ${lead.archived ? '<span class="badge">Arquivado</span>' : ''}
          </div>
          <div class="subtitle">${metaLine || '<span class="faint">Sem nicho/cidade</span>'}</div>
        </div>
        <div class="row wrap">
          ${wa ? `<a class="btn" href="${wa}" target="_blank" rel="noopener">${icon('whatsapp')} WhatsApp</a>` : ''}
          ${ig ? `<a class="btn" href="${ig}" target="_blank" rel="noopener">${icon('instagram')} Instagram</a>` : ''}
          ${site ? `<a class="btn" href="${esc(site)}" target="_blank" rel="noopener">${icon('link')} Site atual</a>` : ''}
          <span class="row" data-timer-slot style="gap:8px"></span>
          <a class="btn" href="#/projetos/${lead.id}" title="Pasta, pontos de mudança, checklist, horas e prompts">${icon('code')} Projeto</a>
          <button class="btn btn-primary" data-change-status>Alterar status</button>
        </div>
      </div>`;
    renderTimerButton();
    view.querySelector('[data-change-status]').addEventListener('click', async () => {
      const updated = await changeStatusDialog(lead);
      if (!updated) return;
      await ctx.refreshAll();
      if (updated.status === 'fechado') ctx.showTab('deal');
      if (updated.status === 'recusado') ctx.showTab('refusal');
    });
  }

  // Cronômetro direto no lead, em qualquer status (inclusive "Não contatado"):
  // iniciar (tipo sugerido pelo status: Demo antes da negociação) ou parar.
  // Registro manual e sessões ficam em Projeto → Horas. Só um cronômetro no CRM todo.
  async function renderTimerButton() {
    const slot = view.querySelector('[data-timer-slot]');
    if (!slot) return;
    let running = null;
    try { running = await api.get('/work/running'); } catch { /* sem indicador */ }
    const hoursLink = `<a class="btn" href="#/projetos/${lead.id}?tab=hours" title="Registrar horas manualmente e ver as sessões">Horas</a>`;
    if (running && running.lead_id === lead.id) {
      slot.innerHTML = `<button class="btn" data-timer-stop>${icon('stop')} Parar cronômetro</button>${hoursLink}`;
    } else if (running) {
      slot.innerHTML = `<button class="btn" disabled title="Já há um cronômetro rodando em ${esc(running.business_name)}">${icon('play')} Cronômetro</button>${hoursLink}`;
    } else {
      const type = TYPE_BY_STATUS[lead.status] || 'demo';
      slot.innerHTML = `<button class="btn" data-timer-start title="Inicia uma sessão do tipo ${esc(labelOf('workTypes', type))}">${icon('play')} Iniciar cronômetro (${esc(labelOf('workTypes', type))})</button>${hoursLink}`;
    }
    slot.querySelector('[data-timer-start]')?.addEventListener('click', async () => {
      try {
        await api.post(`/leads/${lead.id}/work/start`, { type: TYPE_BY_STATUS[lead.status] || 'demo' });
        toast('Cronômetro iniciado');
      } catch (err) { toastError(err); }
      await refreshTimer();
      renderTimerButton();
    });
    slot.querySelector('[data-timer-stop]')?.addEventListener('click', async () => {
      try {
        const s = await api.post(`/work/${running.id}/stop`, {});
        toast(`Sessão registrada: ${fmtDuration(s.duration_min)}`);
      } catch (err) { toastError(err); }
      await refreshTimer();
      renderTimerButton();
    });
  }

  function renderTabs() {
    const el = view.querySelector('[data-tabs]');
    el.innerHTML = visibleTabs(lead).map((t) => `<button class="tab ${t.key === activeTab ? 'active' : ''}" data-tab="${t.key}">${esc(t.label)}</button>`).join('');
    el.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => {
      activeTab = b.dataset.tab;
      history.replaceState(null, '', `#/leads/${id}${activeTab === 'overview' ? '' : `?tab=${activeTab}`}`);
      renderTabs();
      renderTab();
    }));
  }

  function renderTab() {
    const body = view.querySelector('[data-tab-body]');
    body.innerHTML = '';
    history.replaceState(null, '', `#/leads/${id}${activeTab === 'overview' ? '' : `?tab=${activeTab}`}`);
    TABS.find((t) => t.key === activeTab).render(body, ctx);
  }

  function renderSide() {
    const since = lead.status_since;
    const stale = lead.status === 'aguardando_resposta' && daysSince(lead.last_contact_at) > state.meta.defaults.resendAfterDays;
    const side = view.querySelector('[data-side]');
    side.innerHTML = `
      <div class="card">
        <div class="card-header"><h3>Resumo</h3></div>
        <div class="card-body">
          <dl class="kv">
            <dt>Status</dt><dd>${esc(statusOf(lead.status)?.short)}</dd>
            <dt>No status desde</dt><dd>${since ? `${fmtRelative(since)}` : '—'}</dd>
            <dt>Último contato</dt><dd>${stale ? `<span class="badge warn">${fmtRelative(lead.last_contact_at)}</span>` : esc(fmtRelative(lead.last_contact_at))}</dd>
            <dt>Entrou no funil</dt><dd>${fmtDateTime(lead.created_at)}</dd>
            <dt>Origem</dt><dd>${esc(labelOf('sources', lead.source))}${lead.source_detail ? `<div class="small muted">${esc(lead.source_detail)}</div>` : ''}</dd>
            <dt>Site</dt><dd>${esc(labelOf('hasSiteOptions', lead.has_site))}</dd>
            <dt>Valor proposto</dt><dd>${fmtMoney(lead.proposed_value_cents)}</dd>
            <dt>Tipo de site</dt><dd>${lead.site_type ? esc(lead.site_type) : '<span class="faint">—</span>'}</dd>
            ${lead.closed_at ? `<dt>Valor final</dt><dd>${fmtMoney(lead.final_value_cents)}</dd>
            <dt>Suporte até</dt><dd>${lead.support_until ? fmtDate(lead.support_until) : '<span class="faint">começa na entrega</span>'}</dd>` : ''}
            ${lead.status === 'recusado' && lead.recontact_date ? `<dt>Recontato</dt><dd>${fmtDate(lead.recontact_date)}</dd>` : ''}
            <dt>WhatsApp</dt><dd>${esc(fmtPhone(lead.whatsapp) || '—')}</dd>
            <dt>E-mail</dt><dd>${lead.email ? `<a href="mailto:${esc(lead.email)}">${esc(lead.email)}</a>` : '—'}</dd>
            ${lead.address ? `<dt>Endereço</dt><dd>${esc(lead.address)}</dd>` : ''}
            <dt>Demo</dt><dd>${lead.demo_url ? demoStateBadge(demoState(lead), lead.demo_expires_at) : '<span class="faint">—</span>'}</dd>
            <dt>Modelo do 1º contato</dt><dd>${esc(lead.first_template_name || '—')}</dd>
            <dt>Mensagens enviadas</dt><dd>${lead.messages_count || 0}</dd>
          </dl>
        </div>
      </div>
      <div class="card">
        <div class="card-body stack" style="gap:8px">
          <button class="btn" data-add-event>${icon('plus')} Registrar contato / anotação</button>
          <button class="btn" data-archive>${icon('archive')} ${lead.archived ? 'Desarquivar' : 'Arquivar'}</button>
          ${domain().protectedStatuses.includes(lead.status) ? '' : `<button class="btn btn-danger" data-delete>${icon('trash')} Excluir lead</button>`}
        </div>
      </div>`;

    side.querySelector('[data-add-event]').addEventListener('click', async () => {
      if (await addEventDialog(lead.id)) ctx.refreshAll();
    });
    side.querySelector('[data-archive]').addEventListener('click', async () => {
      await api.patch(`/leads/${lead.id}`, { archived: !lead.archived });
      toast(lead.archived ? 'Lead desarquivado' : 'Lead arquivado');
      ctx.reload();
    });
    side.querySelector('[data-delete]')?.addEventListener('click', async () => {
      const ok = await confirmDialog({
        title: 'Excluir lead',
        message: `Excluir "${lead.business_name}" e todo o seu histórico? Esta ação não pode ser desfeita.`,
        confirmLabel: 'Excluir',
        danger: true,
      });
      if (!ok) return;
      try {
        await api.del(`/leads/${lead.id}`);
        toast('Lead excluído');
        navigate('#/leads');
      } catch (err) { toastError(err); }
    });
  }

  renderHeader();
  renderTabs();
  renderSide();
  renderTab();
}

// ---------- Abas ----------

function renderOverview(body, ctx) {
  const card = h(`
    <form class="card" novalidate>
      <div class="card-header"><h3>Dados do lead</h3></div>
      <div class="card-body" data-fields></div>
      <div class="card-footer"><button type="submit" class="btn btn-primary">Salvar alterações</button></div>
    </form>`);
  card.querySelector('[data-fields]').appendChild(leadFormFields(ctx.lead, { cities: ctx.cities }));
  card.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = card.querySelector('[type=submit]');
    btn.disabled = true;
    try {
      const payload = readLeadForm(card);
      await api.patch(`/leads/${ctx.lead.id}`, payload);
      toast('Alterações salvas');
      if (payload.new_niche) {
        await reloadNiches();
        await ctx.refreshAll(); // redesenha o formulário com o novo nicho na lista
      } else {
        await ctx.reload();
      }
    } catch (err) {
      toastError(err);
    } finally {
      btn.disabled = false;
    }
  });
  const wrap = h('<div class="stack" style="gap:16px"></div>');
  if (ctx.lead.learnings_required) {
    const note = h(`<div class="banner warn"><div class="grow"><b>Aprendizados pendentes.</b> Registre o que o cliente gostou, criticou e o que replicar.</div><button class="btn btn-sm" data-go>Preencher</button></div>`);
    note.querySelector('[data-go]').addEventListener('click', () => navigate(`#/projetos/${ctx.lead.id}`));
    wrap.append(note);
  }
  wrap.append(card);
  body.appendChild(wrap);
}

async function renderTimelineTab(body, ctx) {
  const card = h(`
    <div class="card">
      <div class="card-header">
        <h3>Linha do tempo</h3>
        <button class="btn btn-sm" data-add>${icon('plus')} Registrar</button>
      </div>
      <div class="card-body" data-list><div class="muted small">Carregando…</div></div>
    </div>`);
  body.appendChild(card);
  const load = async () => {
    const events = await api.get(`/leads/${ctx.lead.id}/events`);
    renderTimeline(card.querySelector('[data-list]'), events, { onChange: () => { load(); ctx.reload(); } });
  };
  card.querySelector('[data-add]').addEventListener('click', async () => {
    if (await addEventDialog(ctx.lead.id)) { load(); ctx.reload(); }
  });
  await load();
}

// ---------- Fechamento ----------
async function renderDealTab(body, ctx) {
  const d = domain();
  const deal = await api.get(`/leads/${ctx.lead.id}/deal`);
  const supportLeft = -daysSince(deal.support_until);
  const supportText = deal.completed_at
    ? `Concluído em ${fmtDate(deal.completed_at)}`
    : !deal.support_until ? 'conta a partir da entrega'
    : supportLeft >= 0 ? `${supportLeft} dia(s) restantes` : `Encerrado há ${-supportLeft} dia(s)`;

  const card = h(`
    <form class="card" novalidate>
      <div class="card-header">
        <h3>Fechamento</h3>
        <span class="badge ${deal.payment_status === 'pago' ? 'ok' : 'warn'}">${esc(labelOf('paymentStatuses', deal.payment_status))}</span>
      </div>
      <div class="card-body">
        <div class="form-grid">
          <div class="field">
            <label>Data de fechamento</label>
            <input class="input" type="datetime-local" name="closed_at" value="${toInputDateTime(deal.closed_at)}">
          </div>
          <div class="field">
            <label class="req">Valor final</label>
            <div class="input-group"><span class="addon">R$</span>
              <input class="input num" name="final_value" inputmode="decimal" value="${esc(moneyInput(deal.final_value_cents))}">
            </div>
          </div>
          <div class="field">
            <label>Forma de pagamento</label>
            <select class="select" name="payment_method">${options(d.paymentMethods, deal.payment_method || 'pix')}</select>
          </div>
          <div class="field" data-installments>
            <label>Nº de parcelas</label>
            <input class="input num" type="number" min="1" max="24" name="installments" value="${deal.installments || 1}">
          </div>
          <div class="field">
            <label>Situação do pagamento</label>
            <select class="select" name="payment_status">${options(d.paymentStatuses, deal.payment_status)}</select>
          </div>
          <div class="field" data-paid-at>
            <label>Pago em</label>
            <input class="input" type="date" name="paid_at" value="${esc(deal.paid_at || '')}">
          </div>
          <div class="field">
            <label>Dias de suporte</label>
            <input class="input num" type="number" min="0" name="support_days" value="${deal.support_days}">
            <span class="hint">${deal.support_until ? `Suporte até ${fmtDate(deal.support_until)} · ` : 'Suporte '}${esc(supportText)}</span>
          </div>
        </div>
      </div>
      <div class="card-footer"><button type="submit" class="btn btn-primary">Salvar fechamento</button></div>
    </form>`);

  const f = (n) => card.elements[n];
  const sync = () => {
    card.querySelector('[data-installments]').classList.toggle('hidden', f('payment_method').value !== 'cartao');
    card.querySelector('[data-paid-at]').classList.toggle('hidden', f('payment_status').value !== 'pago');
  };
  f('payment_method').addEventListener('change', sync);
  f('payment_status').addEventListener('change', sync);
  sync();

  card.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const cents = parseMoney(f('final_value').value);
      if (cents === null || Number.isNaN(cents)) throw new Error('Informe um valor final válido');
      await api.patch(`/leads/${ctx.lead.id}/deal`, {
        closed_at: f('closed_at').value,
        final_value_cents: cents,
        payment_method: f('payment_method').value,
        installments: f('payment_method').value === 'cartao' ? Number(f('installments').value) || 1 : null,
        payment_status: f('payment_status').value,
        paid_at: f('payment_status').value === 'pago' ? f('paid_at').value : null,
        support_days: Number(f('support_days').value),
      });
      toast('Fechamento salvo');
      ctx.refreshAll();
    } catch (err) { toastError(err); }
  });

  body.appendChild(card);
  await renderCostsCard(body, ctx);
  body.appendChild(h(`<div class="small muted" style="margin-top:12px">Checklist, entrega e pontos de mudança ficam no <a href="#/projetos/${ctx.lead.id}?tab=delivery">Projeto</a>.</div>`));
}

// ---------- Recusa ----------
async function renderRefusalTab(body, ctx) {
  const d = domain();
  const refusals = await api.get(`/leads/${ctx.lead.id}/refusals`);
  const active = refusals.find((r) => r.active);
  const past = refusals.filter((r) => !r.active);

  if (active) {
    const card = h(`
      <form class="card" novalidate>
        <div class="card-header"><h3>Recusa atual</h3><span class="muted small">em ${fmtDateTime(active.refused_at)}</span></div>
        <div class="card-body">
          <div class="form-grid">
            <div class="field">
              <label>Etapa da recusa</label>
              <select class="select" name="stage">${options(d.refusalStages, active.stage)}</select>
            </div>
            <div class="field">
              <label>Motivo</label>
              <select class="select" name="reason">${options(d.refusalReasons, active.reason)}</select>
            </div>
            <div class="field span-2" data-other>
              <label class="req">Qual motivo?</label>
              <input class="input" name="reason_other" maxlength="300" value="${esc(active.reason_other)}">
            </div>
            <div class="field">
              <label>Recontato futuro</label>
              <input class="input" type="date" name="recontact_date" value="${esc(active.recontact_date || '')}">
              <span class="hint">Na data, o CRM avisa para voltar a falar com o cliente.</span>
            </div>
            <div class="field" style="justify-content:center">
              <label class="checkbox"><input type="checkbox" name="recontacted" ${active.recontacted_at ? 'checked' : ''}> Recontato já feito</label>
            </div>
          </div>
        </div>
        <div class="card-footer"><button type="submit" class="btn btn-primary">Salvar recusa</button></div>
      </form>`);
    const f = (n) => card.elements[n];
    const sync = () => card.querySelector('[data-other]').classList.toggle('hidden', f('reason').value !== 'outro');
    f('reason').addEventListener('change', sync);
    sync();
    card.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await api.patch(`/refusals/${active.id}`, {
          stage: f('stage').value,
          reason: f('reason').value,
          reason_other: f('reason_other').value,
          recontact_date: f('recontact_date').value,
          recontacted: f('recontacted').checked,
        });
        toast('Recusa salva');
        ctx.refreshAll();
      } catch (err) { toastError(err); }
    });
    body.appendChild(card);
  }

  if (past.length) {
    body.appendChild(h(`
      <div class="card" style="margin-top:16px">
        <div class="card-header"><h3>Recusas anteriores</h3><span class="muted small">o cliente voltou depois destas</span></div>
        <table class="table"><thead><tr><th>Data</th><th>Etapa</th><th>Motivo</th><th>Voltou em</th></tr></thead>
          <tbody>${past.map((r) => `
            <tr>
              <td class="nowrap">${fmtDate(r.refused_at)}</td>
              <td class="muted">${esc(labelOf('refusalStages', r.stage))}</td>
              <td>${esc(labelOf('refusalReasons', r.reason))}${r.reason_other ? `<div class="cell-sub">${esc(r.reason_other)}</div>` : ''}</td>
              <td class="nowrap muted">${fmtDate(r.recontacted_at)}</td>
            </tr>`).join('')}
          </tbody>
        </table>
      </div>`));
  }
}

