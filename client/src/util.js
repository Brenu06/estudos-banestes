export const pad = (n) => String(n).padStart(2, '0');
export const toISO = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const todayISO = () => toISO(new Date());
export const parseISO = (s) => {
  const [y, m, d] = s.slice(0, 10).split('-').map(Number);
  return new Date(y, m - 1, d, 12);
};
export const addDays = (s, n) => {
  const d = parseISO(s);
  d.setDate(d.getDate() + n);
  return toISO(d);
};
export const startOfWeek = (s) => {
  const wd = parseISO(s).getDay();
  return addDays(s, wd === 0 ? -6 : 1 - wd);
};
const WD = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];
export const WD_SHORT = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
export const weekdayName = (s) => WD[parseISO(s).getDay()];
export const fmtDate = (s, opts = { day: '2-digit', month: '2-digit', year: 'numeric' }) => (s ? parseISO(s).toLocaleDateString('pt-BR', opts) : '');
export const fmtDateLong = (s) => parseISO(s).toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
export const fmtMin = (m) => {
  m = Math.round(m || 0);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const r = m % 60;
  return r ? `${h}h${pad(r)}` : `${h}h`;
};
export const fmtSec = (s) => {
  s = Math.max(0, Math.round(s));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return `${h ? h + ':' : ''}${pad(m)}:${pad(s % 60)}`;
};
export const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
export const STATUS_LABEL = { nao_iniciado: 'Não iniciado', em_andamento: 'Em andamento', concluido: 'Concluído' };
export const ORIGIN_LABEL = { oficial: 'Questão oficial', inedita_fcc: 'Inédita – estilo FCC', apostila: 'Apostila Elite Concurso', autoral_ia: 'Autoral – gerada por IA', autoral_usuario: 'Autoral – criada por você' };
export const DIFF_LABEL = { 1: 'Fácil', 2: 'Médio', 3: 'Difícil' };
export const KIND = {
  estudo: { label: 'Estudo', color: 'var(--series-1)' },
  revisao: { label: 'Revisão', color: 'var(--series-3)' },
  revisao_geral: { label: 'Revisão geral', color: '#6a4ce2' },
  simulado: { label: 'Simulado', color: 'var(--series-2)' },
  extra: { label: 'Extra', color: '#8a8f98' },
};
export const DOMAIN_BADGE = { insuficiente: '', baixo: 'red', intermediario: 'amber', bom: 'blue', excelente: 'green' };
export function download(url) {
  const a = document.createElement('a');
  a.href = url;
  a.click();
}
