// Seletor de período reutilizável (lista de leads e, na etapa 5, todo o dashboard).
// value: { period: 'all'|'month'|'30d'|'custom', from, to }
import { h } from '../util.js';

const PRESETS = [
  { key: 'month', label: 'Mês atual' },
  { key: '30d', label: 'Últimos 30 dias' },
  { key: 'all', label: 'Todo o período' },
  { key: 'custom', label: 'Personalizado' },
];

export function periodFilter(value, onChange) {
  const el = h(`
    <span class="row">
      <select class="select select-sm" data-preset title="Período (data de entrada no funil)">
        ${PRESETS.map((p) => `<option value="${p.key}" ${p.key === (value.period || 'all') ? 'selected' : ''}>${p.label}</option>`).join('')}
      </select>
      <span class="row" data-custom>
        <input class="input input-sm" type="date" data-from value="${value.from || ''}">
        <span class="muted small">até</span>
        <input class="input input-sm" type="date" data-to value="${value.to || ''}">
      </span>
    </span>`);

  const preset = el.querySelector('[data-preset]');
  const custom = el.querySelector('[data-custom]');
  const from = el.querySelector('[data-from]');
  const to = el.querySelector('[data-to]');

  const sync = () => custom.classList.toggle('hidden', preset.value !== 'custom');
  const emit = () => onChange({ period: preset.value, from: from.value, to: to.value });

  preset.addEventListener('change', () => { sync(); emit(); });
  from.addEventListener('change', emit);
  to.addEventListener('change', emit);
  sync();
  return el;
}
