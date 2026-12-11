// Cronômetro de horas: formatação de durações e indicador fixo na barra superior
// enquanto houver uma sessão rodando (em qualquer tela).
import { api } from '../api.js';
import { esc, h, parseLocal } from '../util.js';
import { labelOf } from '../state.js';
import { toast, toastError } from './toast.js';

const pad = (n) => String(n).padStart(2, '0');

// Minutos (com fração) desde um horário local ISO
export const elapsedSince = (iso) => Math.max(0, (Date.now() - parseLocal(iso).getTime()) / 60000);

// clock: H:MM:SS (cronômetro) · input: H:MM (campo de edição) · padrão: "1h 30min"
export function fmtDuration(min, clock = false, input = false) {
  const m = Number(min) || 0;
  if (clock) {
    const s = Math.floor(m * 60);
    return `${Math.floor(s / 3600)}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}`;
  }
  const total = Math.round(m);
  const hh = Math.floor(total / 60);
  const mm = total % 60;
  if (input) return `${hh}:${pad(mm)}`;
  if (!hh) return `${mm}min`;
  return mm ? `${hh}h ${mm}min` : `${hh}h`;
}

// "1:30" -> 90 · "90" -> 90 · "1,5h" -> 90 · "2h" -> 120 · "2h15" -> 135 · "30min" -> 30
export function parseDuration(text) {
  const s = String(text ?? '').trim().toLowerCase().replace(/\s+/g, '').replace(',', '.');
  if (!s) return null;
  let m;
  if ((m = s.match(/^(\d+):(\d{1,2})$/))) return Number(m[1]) * 60 + Number(m[2]);
  if ((m = s.match(/^(\d+(?:\.\d+)?)h(?:(\d{1,2})(?:min|m)?)?$/))) return Math.round(Number(m[1]) * 60) + Number(m[2] || 0);
  if ((m = s.match(/^(\d+)(?:min|m)?$/))) return Number(m[1]);
  return null;
}

// ---------- Indicador na barra superior ----------
let el = null;
let tick = null;

export function mountTimerIndicator() {
  el = h('<div class="timer-chip hidden" id="timer-chip"></div>');
  const actions = document.getElementById('topbar-actions');
  actions.parentNode.insertBefore(el, actions);
  window.addEventListener('hashchange', refreshTimer);
  setInterval(refreshTimer, 30000);
  refreshTimer();
}

export async function refreshTimer() {
  if (!el) return;
  let running = null;
  try { running = await api.get('/work/running'); } catch { return; }
  clearInterval(tick);
  if (!running) { el.classList.add('hidden'); el.innerHTML = ''; return; }
  el.classList.remove('hidden');
  el.innerHTML = `
    <span class="timer-dot"></span>
    <a href="#/projetos/${running.lead_id}?tab=hours" title="${esc(labelOf('workTypes', running.type))} · ${esc(running.business_name)}">
      <span class="mono" data-t>${fmtDuration(elapsedSince(running.started_at), true)}</span>
      <span class="timer-name">${esc(running.business_name)}</span>
    </a>
    <button class="btn btn-sm" data-stop-global>Parar</button>`;
  const t = el.querySelector('[data-t]');
  tick = setInterval(() => { t.textContent = fmtDuration(elapsedSince(running.started_at), true); }, 1000);
  el.querySelector('[data-stop-global]').addEventListener('click', async () => {
    try {
      const s = await api.post(`/work/${running.id}/stop`, {});
      toast(`Sessão registrada: ${fmtDuration(s.duration_min)}`);
      await refreshTimer();
      // Atualiza a tela do projeto ou do lead, se estiver aberta (ambas têm botões do cronômetro)
      const hash = location.hash.split('?')[0];
      if (hash === `#/projetos/${running.lead_id}` || hash === `#/leads/${running.lead_id}`) window.dispatchEvent(new HashChangeEvent('hashchange'));
    } catch (err) { toastError(err); }
  });
}
