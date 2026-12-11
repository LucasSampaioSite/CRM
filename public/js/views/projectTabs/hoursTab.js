// Aba "Horas" do projeto: cronômetro (iniciar/parar), registro manual e sessões.
// Todas as horas do lead ficam aqui (demo, negociação, desenvolvimento, alterações,
// suporte), inclusive as de leads que não fecharam.
import { api } from '../../api.js';
import { esc, h, fmtDateTime, fmtMoney, nowLocalIso, toInputDateTime } from '../../util.js';
import { domain, labelOf } from '../../state.js';
import { options } from '../../components/status.js';
import { icon } from '../../components/icons.js';
import { openModal, confirmDialog } from '../../components/modal.js';
import { toast, toastError } from '../../components/toast.js';
import { fmtDuration, parseDuration, refreshTimer, elapsedSince } from '../../components/timer.js';

// Tipo de sessão sugerido conforme o status. Horas valem em QUALQUER status,
// inclusive "Não contatado" (demo montada antes do primeiro contato).
export const TYPE_BY_STATUS = {
  nao_contatado: 'demo', aguardando_resposta: 'demo', vai_olhar_demo: 'demo',
  em_negociacao: 'negociacao', fechado: 'desenvolvimento', concluido: 'suporte', recusado: 'demo',
};

export async function renderHoursTab(body, ctx) {
  const lead = ctx.lead;
  const [data, running] = await Promise.all([api.get(`/leads/${lead.id}/work`), api.get('/work/running')]);
  const d = domain();
  const mine = running && running.lead_id === lead.id ? running : null;
  const value = lead.final_value_cents;

  // ---------- Cronômetro ----------
  const timer = h(`
    <div class="card">
      <div class="card-header"><h3>Cronômetro</h3>${mine ? '<span class="badge ok">Rodando</span>' : ''}</div>
      <div class="card-body row wrap" style="gap:12px">
        ${mine ? `
          <div class="timer-big mono" data-elapsed>${fmtDuration(elapsedSince(mine.started_at), true)}</div>
          <div class="grow small muted">${esc(labelOf('workTypes', mine.type))} · desde ${fmtDateTime(mine.started_at)}</div>
          <button class="btn btn-primary" data-stop>${icon('stop')} Parar</button>`
        : running ? `
          <div class="grow small muted">Há um cronômetro rodando em <a href="#/projetos/${running.lead_id}?tab=hours">${esc(running.business_name)}</a>. Pare-o antes de iniciar outro.</div>`
        : `
          <select class="select" name="type" style="max-width:220px">${options(d.workTypes, TYPE_BY_STATUS[lead.status] || 'demo')}</select>
          <button class="btn btn-primary" data-start>${icon('play')} Iniciar</button>
          <span class="small faint">ou registre manualmente abaixo</span>`}
      </div>
    </div>`);
  body.appendChild(timer);
  let tick;
  if (mine) {
    const el = timer.querySelector('[data-elapsed]');
    tick = setInterval(() => {
      if (!el.isConnected) { clearInterval(tick); return; }
      el.textContent = fmtDuration(elapsedSince(mine.started_at), true);
    }, 1000);
  }
  timer.querySelector('[data-start]')?.addEventListener('click', async () => {
    try {
      await api.post(`/leads/${lead.id}/work/start`, { type: timer.querySelector('[name=type]').value });
      toast('Cronômetro iniciado');
      refreshTimer();
      ctx.refreshAll();
    } catch (err) { toastError(err); }
  });
  timer.querySelector('[data-stop]')?.addEventListener('click', async () => {
    clearInterval(tick);
    const s = await api.post(`/work/${mine.id}/stop`, {});
    toast(`Sessão registrada: ${fmtDuration(s.duration_min)}`);
    refreshTimer();
    ctx.refreshAll();
  });

  // ---------- Resumo ----------
  const perHour = value && data.total_min ? Math.round(value / (data.total_min / 60)) : null;
  body.appendChild(h(`
    <div class="card" style="margin-top:16px">
      <div class="card-header"><h3>Resumo</h3>
        <button class="btn btn-sm" data-add>${icon('plus')} Registrar horas</button>
      </div>
      <div class="card-body">
        <div class="kpis-inline">
          <div><div class="label">Total</div><div class="kpi-value">${fmtDuration(data.total_min)}</div></div>
          ${data.by_type.map((t) => `<div><div class="label">${esc(labelOf('workTypes', t.type))}</div><div class="kpi-value sm">${fmtDuration(t.minutes)}</div></div>`).join('')}
          ${perHour ? `<div><div class="label">Faturamento por hora</div><div class="kpi-value sm">${fmtMoney(perHour)}</div><div class="small faint">antes dos custos</div></div>` : ''}
        </div>
      </div>
    </div>`));
  body.querySelector('[data-add]').addEventListener('click', async () => {
    if (await sessionDialog(lead, null, TYPE_BY_STATUS[lead.status])) ctx.refreshAll();
  });

  // ---------- Sessões ----------
  const list = h(`
    <div class="card" style="margin-top:16px">
      <div class="card-header"><h3>Sessões</h3><span class="small faint">${data.sessions.length}</span></div>
      ${data.sessions.length ? `
        <table class="table"><thead><tr><th>Início</th><th>Tipo</th><th class="right">Duração</th><th>Observação</th><th></th></tr></thead>
          <tbody>${data.sessions.map((s) => `
            <tr data-id="${s.id}">
              <td class="nowrap">${fmtDateTime(s.started_at)}</td>
              <td>${esc(labelOf('workTypes', s.type))}</td>
              <td class="right num nowrap">${s.ended_at ? fmtDuration(s.duration_min) : '<span class="badge ok">rodando</span>'}</td>
              <td class="muted">${esc(s.notes || '')}</td>
              <td class="right nowrap">
                <button class="btn btn-ghost btn-icon btn-sm" data-edit title="Editar">${icon('edit')}</button>
                <button class="btn btn-ghost btn-icon btn-sm" data-del title="Excluir">${icon('trash')}</button>
              </td>
            </tr>`).join('')}
          </tbody></table>`
      : '<div class="empty small">Nenhuma sessão registrada.</div>'}
    </div>`);
  body.appendChild(list);
  const byId = (el) => data.sessions.find((s) => s.id === Number(el.closest('[data-id]').dataset.id));
  list.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', async () => {
    if (await sessionDialog(lead, byId(b))) ctx.refreshAll();
  }));
  list.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', async () => {
    if (!(await confirmDialog({ title: 'Excluir sessão', message: 'Excluir esta sessão de trabalho?', confirmLabel: 'Excluir', danger: true }))) return;
    await api.del(`/work/${byId(b).id}`);
    toast('Sessão excluída');
    refreshTimer();
    ctx.refreshAll();
  }));
}

function sessionDialog(lead, session, defaultType) {
  const d = domain();
  const isRunning = session && !session.ended_at;
  const body = h(`
    <div class="form-grid">
      <div class="field">
        <label>Tipo</label>
        <select class="select" name="type">${options(d.workTypes, session?.type || defaultType || 'demo')}</select>
      </div>
      <div class="field">
        <label>Início</label>
        <input class="input" type="datetime-local" name="started_at" value="${session ? toInputDateTime(session.started_at) : nowLocalIso()}">
      </div>
      ${isRunning ? '' : `
      <div class="field">
        <label class="req">Duração</label>
        <input class="input num" name="duration" placeholder="1:30 ou 90" value="${session ? fmtDuration(session.duration_min, false, true) : ''}">
        <span class="hint">Horas e minutos (1:30), só minutos (90) ou horas (1,5h).</span>
      </div>`}
      <div class="field ${isRunning ? '' : ''} span-2">
        <label>Observação</label>
        <input class="input" name="notes" maxlength="500" value="${esc(session?.notes)}">
      </div>
    </div>`);
  return openModal({
    title: session ? 'Editar sessão' : 'Registrar horas',
    description: lead.business_name,
    body,
    size: 'sm',
    onSubmit: async (form) => {
      const payload = { type: form.elements.type.value, started_at: form.elements.started_at.value, notes: form.elements.notes.value };
      if (!isRunning) {
        const min = parseDuration(form.elements.duration.value);
        if (!min) throw new Error('Informe a duração (ex.: 1:30)');
        payload.duration_min = min;
      }
      if (session) await api.patch(`/work/${session.id}`, payload);
      else await api.post(`/leads/${lead.id}/work`, payload);
      toast('Horas salvas');
      return true;
    },
  }).done;
}
