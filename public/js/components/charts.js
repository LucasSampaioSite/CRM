// Gráficos: barras horizontais em HTML (distribuições, rankings, funil) e
// Chart.js (séries por mês). Uma série só por gráfico, na cor de destaque;
// a meta aparece como linha tracejada neutra. Cores lidas dos tokens do tema.
import { esc } from '../util.js';

// ---------- Barras em HTML ----------
// items: [{ label, value, display?, sub?, href?, title? }]
// Largura relativa ao maior valor (ou a `max`). Texto sempre na cor do texto.
export function barList(items, { max, empty = 'Sem dados no período.', format = (v) => v } = {}) {
  if (!items.length || items.every((i) => !i.value)) return `<div class="empty small" style="padding:20px">${esc(empty)}</div>`;
  const top = max ?? Math.max(...items.map((i) => i.value || 0), 1);
  return `<div class="bars">${items.map((i) => {
    const pct = top ? Math.max(i.value ? 2 : 0, Math.round(((i.value || 0) / top) * 100)) : 0;
    const tag = i.href ? 'a' : 'div';
    return `
      <${tag} class="bar-row" ${i.href ? `href="${esc(i.href)}"` : ''} title="${esc(i.title || `${i.label}: ${i.display ?? format(i.value)}`)}">
        <div class="bar-label">${esc(i.label)}${i.sub ? `<span class="bar-sub">${esc(i.sub)}</span>` : ''}</div>
        <div class="bar-track"><div class="bar-fill" style="width:${pct}%"></div></div>
        <div class="bar-value num">${esc(i.display ?? format(i.value))}</div>
      </${tag}>`;
  }).join('')}</div>`;
}

// ---------- Chart.js ----------
let loading;
function loadChartJs() {
  if (window.Chart) return Promise.resolve(window.Chart);
  loading ||= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = '/vendor/chartjs/chart.umd.min.js';
    s.onload = () => resolve(window.Chart);
    s.onerror = () => reject(new Error('Não foi possível carregar o Chart.js'));
    document.head.appendChild(s);
  });
  return loading;
}

const token = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

// Barras por mês (uma série) + linha da meta opcional (mesmo eixo).
// opts: { labels, values, label, goal?: [], goalLabel, format(v) }
export async function monthBarChart(canvas, opts) {
  const Chart = await loadChartJs();
  let chart;
  const draw = () => {
    chart?.destroy();
    const text = token('--text-muted');
    const grid = token('--border');
    const datasets = [{
      type: 'bar', label: opts.label, data: opts.values,
      backgroundColor: token('--accent'), borderRadius: 4, borderSkipped: 'start',
      maxBarThickness: 36, order: 2,
    }];
    if (opts.goal?.some((v) => v !== null)) {
      datasets.push({
        type: 'line', label: opts.goalLabel || 'Meta', data: opts.goal,
        borderColor: token('--text-muted'), borderDash: [5, 4], borderWidth: 2,
        pointRadius: 4, pointBackgroundColor: token('--surface'), pointBorderColor: token('--text-muted'),
        spanGaps: true, order: 1,
      });
    }
    chart = new Chart(canvas, {
      data: { labels: opts.labels, datasets },
      options: {
        responsive: true, maintainAspectRatio: false, animation: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { display: datasets.length > 1, position: 'top', align: 'end', labels: { color: text, boxWidth: 12, boxHeight: 12, font: { family: 'Inter', size: 12 } } },
          tooltip: { callbacks: { label: (c) => `${c.dataset.label}: ${c.raw === null ? '—' : opts.format(c.raw)}` } },
        },
        scales: {
          x: { grid: { display: false }, ticks: { color: text, font: { family: 'Inter', size: 11 } }, border: { color: grid } },
          y: { beginAtZero: true, grid: { color: grid }, border: { display: false }, ticks: { color: text, font: { family: 'Inter', size: 11 }, maxTicksLimit: 5, callback: (v) => opts.format(v, true) } },
        },
      },
    });
  };
  draw();
  const onTheme = () => draw();
  window.addEventListener('themechange', onTheme);
  // Remove o listener quando o canvas sair da tela
  const obs = new MutationObserver(() => { if (!canvas.isConnected) { window.removeEventListener('themechange', onTheme); chart?.destroy(); obs.disconnect(); } });
  obs.observe(document.body, { childList: true, subtree: true });
  return chart;
}

// Formatações comuns
export const pct = (v, digits = 0) => (v === null || v === undefined ? '—' : `${(v * 100).toFixed(digits).replace('.', ',')}%`);
export const fmtDays = (v) => {
  if (v === null || v === undefined) return '—';
  if (v < 1) return `${Math.max(1, Math.round(v * 24))} h`;
  return `${v.toFixed(v < 10 ? 1 : 0).replace('.', ',')} dia${v >= 1.05 ? 's' : ''}`;
};
const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const MONTHS_LONG = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
export const fmtMonth = (ym, { year = true, long = false } = {}) => { const [y, m] = ym.split('-'); return long ? MONTHS_LONG[Number(m) - 1] : `${MONTHS[Number(m) - 1]}${year ? `/${y.slice(2)}` : ''}`; };
