/**
 * Utilitários de data. Todas as datas "de calendário" são strings YYYY-MM-DD
 * no fuso horário do candidato (TZ, padrão America/Sao_Paulo).
 */
const pad = (n) => String(n).padStart(2, '0');

export function toISODate(d) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
export function today() {
  return toISODate(new Date());
}
/** Data/hora local no formato YYYY-MM-DD HH:MM:SS */
export function nowLocal() {
  const d = new Date();
  return `${toISODate(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}
export function parseDate(s) {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d, 12, 0, 0);
}
export function addDays(s, n) {
  const d = parseDate(s);
  d.setDate(d.getDate() + n);
  return toISODate(d);
}
export function diffDays(a, b) {
  return Math.round((parseDate(b) - parseDate(a)) / 86400000);
}
export function weekday(s) {
  return parseDate(s).getDay(); // 0 = domingo
}
export function startOfWeek(s) {
  // semana começando na segunda-feira
  const wd = weekday(s);
  return addDays(s, wd === 0 ? -6 : 1 - wd);
}
export function rangeDates(from, to) {
  const out = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}
