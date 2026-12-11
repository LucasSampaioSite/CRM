// Datas sempre no horário local, formato ISO sem fuso: 'YYYY-MM-DDTHH:MM:SS'
const pad = (n) => String(n).padStart(2, '0');

function toLocalIso(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function toLocalDate(d = new Date()) {
  return toLocalIso(d).slice(0, 10);
}

const nowLocal = () => toLocalIso(new Date());
const todayLocal = () => toLocalDate(new Date());

function parseLocal(iso) {
  if (!iso) return null;
  const [date, time = '00:00:00'] = String(iso).split('T');
  const [y, m, d] = date.split('-').map(Number);
  const [hh, mm, ss = 0] = time.split(':').map(Number);
  return new Date(y, m - 1, d, hh, mm, ss);
}

function addDays(iso, days) {
  const d = parseLocal(iso);
  d.setDate(d.getDate() + days);
  return iso.length > 10 ? toLocalIso(d) : toLocalDate(d);
}

function addMonths(iso, months) {
  const d = parseLocal(iso);
  d.setMonth(d.getMonth() + months);
  return iso.length > 10 ? toLocalIso(d) : toLocalDate(d);
}

module.exports = { toLocalIso, toLocalDate, nowLocal, todayLocal, parseLocal, addDays, addMonths };
