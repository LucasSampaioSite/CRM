// Converte o filtro de período da interface em um intervalo de datas.
// query: { period: 'month' | '30d' | 'all' | 'custom', from, to }
// Retorna { from, to } como 'YYYY-MM-DDTHH:MM:SS' (inclusivos) ou nulls para "tudo".
const { toLocalDate, addDays } = require('./dates');

function resolvePeriod(query = {}) {
  const preset = query.period || 'all';
  const today = toLocalDate();

  if (preset === 'month') {
    return { preset, from: `${today.slice(0, 7)}-01T00:00:00`, to: `${today}T23:59:59` };
  }
  if (preset === '30d') {
    return { preset, from: `${addDays(today, -29)}T00:00:00`, to: `${today}T23:59:59` };
  }
  if (preset === 'custom') {
    const from = /^\d{4}-\d{2}-\d{2}$/.test(query.from || '') ? `${query.from}T00:00:00` : null;
    const to = /^\d{4}-\d{2}-\d{2}$/.test(query.to || '') ? `${query.to}T23:59:59` : null;
    return { preset, from, to };
  }
  return { preset: 'all', from: null, to: null };
}

// Gera o trecho SQL "coluna BETWEEN ? AND ?" (ou só um dos lados)
function periodClause(column, range) {
  const parts = [];
  const params = [];
  if (range.from) { parts.push(`${column} >= ?`); params.push(range.from); }
  if (range.to) { parts.push(`${column} <= ?`); params.push(range.to); }
  return { sql: parts.join(' AND '), params };
}

module.exports = { resolvePeriod, periodClause };
