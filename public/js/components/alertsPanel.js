// Painel de alertas do Dashboard: grupos recolhíveis, link para a aba certa do
// lead, "Adiar" por alerta e ações diretas: "Mover para Concluído" (suporte encerrado),
// "Abrir pasta" e "Já salvei no Drive" (pasta local pode ser apagada).
import { api } from '../api.js';
import { esc, fmtMoney } from '../util.js';
import { prefs } from '../state.js';
import { icon } from './icons.js';
import { toast, toastError } from './toast.js';
import { changeStatusDialog } from './statusChange.js';
import { driveSavedDialog } from './driveDialog.js';

const SNOOZE = [
  { days: 1, label: 'até amanhã' },
  { days: 3, label: 'por 3 dias' },
  { days: 7, label: 'por 1 semana' },
  { days: 30, label: 'por 30 dias' },
];

export async function renderAlertsPanel(container, { onChange } = {}) {
  const data = await api.get('/alerts');
  const collapsed = new Set(prefs.get('alerts.collapsed', []));

  if (!data.total) {
    container.innerHTML = `
      <div class="card"><div class="card-body row between">
        <div class="row"><span class="sev info" style="background:var(--success)"></span><b>Nenhum alerta.</b> <span class="muted">Tudo em dia.</span></div>
        ${data.snoozed ? `<button class="btn btn-sm btn-ghost" data-unsnooze>Mostrar ${data.snoozed} adiado(s)</button>` : ''}
      </div></div>`;
  } else {
    container.innerHTML = `
      <div class="card alerts-panel">
        <div class="card-header"><h3>Alertas <span class="muted" style="font-weight:500">${data.total}</span></h3>
          ${data.snoozed ? `<button class="btn btn-sm btn-ghost" data-unsnooze>Mostrar ${data.snoozed} adiado(s)</button>` : ''}
        </div>
        ${data.groups.map((g) => `
          <div class="alert-group ${collapsed.has(g.key) ? 'collapsed' : ''}" data-group="${g.key}">
            <button class="alert-group-head" data-toggle>${esc(g.label)} <span class="count">${g.items.length}</span><span class="chev">${icon('down')}</span></button>
            <ul class="alert-items">${g.items.map((a) => `
              <li class="alert-item" data-key="${esc(a.key)}" data-lead="${a.lead_id ?? ''}">
                <span class="sev ${a.severity}" title="${a.severity === 'danger' ? 'Urgente' : a.severity === 'warn' ? 'Atenção' : 'Lembrete'}"></span>
                <div class="grow">
                  <a class="alert-lead" href="${esc(a.href)}">${esc(a.business_name || 'Lead')}</a>
                  <div class="alert-detail ${a.type === 'folder' ? 'wrap' : ''}" title="${esc(a.detail)}">${esc(a.detail)}${a.value_cents ? ` · ${fmtMoney(a.value_cents)}` : ''}</div>
                </div>
                ${a.action === 'conclude' ? '<button class="btn btn-sm" data-conclude>Mover para Concluído</button>' : ''}
                ${a.action === 'folder' ? `<button class="btn btn-sm" data-open-folder>${icon('folder')} Abrir pasta</button><button class="btn btn-sm" data-drive-saved>Já salvei no Drive</button>` : ''}
                <select class="select select-sm" data-snooze style="width:auto" title="Esconder este alerta por um tempo">
                  <option value="">Adiar</option>
                  ${SNOOZE.map((s) => `<option value="${s.days}">${s.label}</option>`).join('')}
                </select>
              </li>`).join('')}
            </ul>
          </div>`).join('')}
      </div>`;
  }

  container.querySelectorAll('[data-toggle]').forEach((b) => b.addEventListener('click', () => {
    const g = b.closest('[data-group]');
    g.classList.toggle('collapsed');
    if (g.classList.contains('collapsed')) collapsed.add(g.dataset.group); else collapsed.delete(g.dataset.group);
    prefs.set('alerts.collapsed', [...collapsed]);
  }));
  container.querySelectorAll('[data-snooze]').forEach((s) => s.addEventListener('change', async () => {
    if (!s.value) return;
    try {
      await api.post('/alerts/snooze', { key: s.closest('[data-key]').dataset.key, days: Number(s.value) });
      toast('Alerta adiado');
      await renderAlertsPanel(container, { onChange });
    } catch (err) { toastError(err); }
  }));
  container.querySelector('[data-unsnooze]')?.addEventListener('click', async () => {
    await api.del('/alerts/snooze');
    await renderAlertsPanel(container, { onChange });
  });
  container.querySelectorAll('[data-conclude]').forEach((b) => b.addEventListener('click', async () => {
    const lead = await api.get(`/leads/${b.closest('[data-lead]').dataset.lead}`);
    const updated = await changeStatusDialog(lead, 'concluido');
    if (updated) onChange ? onChange() : renderAlertsPanel(container);
  }));
  container.querySelectorAll('[data-open-folder]').forEach((b) => b.addEventListener('click', async () => {
    try { await api.post(`/leads/${b.closest('[data-lead]').dataset.lead}/folder/open`); toast('Abrindo a pasta…'); } catch (err) { toastError(err); }
  }));
  container.querySelectorAll('[data-drive-saved]').forEach((b) => b.addEventListener('click', async () => {
    const lead = await api.get(`/leads/${b.closest('[data-lead]').dataset.lead}`);
    if (await driveSavedDialog(lead)) onChange ? onChange() : renderAlertsPanel(container, { onChange });
  }));
  return data;
}
