/**
 * Gamificação discreta: pontos, metas, conquistas e medalhas de simulados.
 * Tudo calculado a partir das atividades reais do candidato.
 */
import { all, get, run } from '../db.js';
import { nowLocal, today, startOfWeek, addDays } from './dates.js';

export async function logActivity(userId, concursoId, kind, topicId = null, disciplineId = null) {
  await run('INSERT INTO activity_log (user_id, concurso_id, kind, topic_id, discipline_id, created_at) VALUES (?, ?, ?, ?, ?, ?)', userId, concursoId, kind, topicId, disciplineId, nowLocal());
}

export async function addPoints(userId, concursoId, kind, amount) {
  await run('INSERT INTO points (user_id, concurso_id, kind, amount, created_at) VALUES (?, ?, ?, ?, ?)', userId, concursoId, kind, amount, nowLocal());
}

export async function totalPoints(userId, concursoId) {
  return (await get('SELECT COALESCE(SUM(amount), 0) AS p FROM points WHERE user_id = ? AND concurso_id = ?', userId, concursoId)).p;
}

export async function goals(userId, concursoId, settings) {
  const t = today();
  const w = startOfWeek(t);
  const qToday = (await get("SELECT COUNT(*) AS n FROM answers WHERE user_id = ? AND concurso_id = ? AND substr(answered_at,1,10) = ?", userId, concursoId, t)).n;
  const qWeek = (await get("SELECT COUNT(*) AS n FROM answers WHERE user_id = ? AND concurso_id = ? AND substr(answered_at,1,10) >= ?", userId, concursoId, w)).n;
  const mToday = (await get('SELECT COALESCE(SUM(minutes),0) AS m FROM study_sessions WHERE user_id = ? AND concurso_id = ? AND date = ?', userId, concursoId, t)).m;
  const mWeek = (await get('SELECT COALESCE(SUM(minutes),0) AS m FROM study_sessions WHERE user_id = ? AND concurso_id = ? AND date >= ?', userId, concursoId, w)).m;
  const plannedToday = (await get(`SELECT COALESCE(SUM(minutes),0) AS m FROM schedule_items WHERE user_id = ? AND concurso_id = ? AND date = ?`, userId, concursoId, t)).m;
  return {
    questoesHoje: { atual: qToday, meta: settings.metaQuestoesDia },
    questoesSemana: { atual: qWeek, meta: settings.metaQuestoesDia * 7 },
    minutosHoje: { atual: mToday, meta: plannedToday },
    horasSemana: { atual: Math.round((mWeek / 60) * 10) / 10, meta: settings.metaHorasSemana },
  };
}

const ACHIEVEMENTS = [
  { id: 'primeira_questao', title: 'Primeira questão', desc: 'Respondeu a primeira questão', test: (s) => s.answers >= 1 },
  { id: 'cem_questoes', title: '100 questões', desc: 'Respondeu 100 questões', test: (s) => s.answers >= 100 },
  { id: 'mil_questoes', title: '1.000 questões', desc: 'Respondeu 1.000 questões', test: (s) => s.answers >= 1000 },
  { id: 'primeiro_topico', title: 'Primeiro conteúdo', desc: 'Concluiu o primeiro subtópico', test: (s) => s.topics >= 1 },
  { id: 'dez_topicos', title: '10 conteúdos', desc: 'Concluiu 10 subtópicos', test: (s) => s.topics >= 10 },
  { id: 'metade_edital', title: 'Meio edital', desc: 'Concluiu 50% do conteúdo', test: (s) => s.editalPct >= 50 },
  { id: 'edital_completo', title: 'Edital completo', desc: 'Concluiu 100% do conteúdo', test: (s) => s.editalPct >= 100 },
  { id: 'sequencia_7', title: '7 dias seguidos', desc: 'Sequência de 7 dias de estudo', test: (s) => s.bestStreak >= 7 },
  { id: 'sequencia_30', title: '30 dias seguidos', desc: 'Sequência de 30 dias de estudo', test: (s) => s.bestStreak >= 30 },
  { id: 'dez_horas', title: '10 horas', desc: '10 horas de estudo registradas', test: (s) => s.minutes >= 600 },
  { id: 'cem_horas', title: '100 horas', desc: '100 horas de estudo registradas', test: (s) => s.minutes >= 6000 },
  { id: 'primeiro_simulado', title: 'Primeiro simulado', desc: 'Concluiu um simulado', test: (s) => s.simulados >= 1 },
  { id: 'revisor', title: 'Revisor', desc: 'Concluiu 20 revisões', test: (s) => s.reviews >= 20 },
];

export async function achievements(userId, concursoId, ctx) {
  const s = {
    answers: (await get('SELECT COUNT(*) AS n FROM answers WHERE user_id = ? AND concurso_id = ?', userId, concursoId)).n,
    topics: ctx.topicsDone,
    editalPct: ctx.editalPct,
    bestStreak: ctx.bestStreak,
    minutes: (await get('SELECT COALESCE(SUM(minutes),0) AS m FROM study_sessions WHERE user_id = ? AND concurso_id = ?', userId, concursoId)).m,
    simulados: (await get('SELECT COUNT(*) AS n FROM simulados WHERE user_id = ? AND concurso_id = ? AND finished_at IS NOT NULL', userId, concursoId)).n,
    reviews: (await get('SELECT COUNT(*) AS n FROM reviews WHERE user_id = ? AND concurso_id = ? AND done_at IS NOT NULL', userId, concursoId)).n,
  };
  return ACHIEVEMENTS.map(({ test, ...a }) => ({ ...a, unlocked: test(s) }));
}

/** Medalhas por simulado, pelo percentual de aproveitamento. */
export function simuladoMedal(pct) {
  if (pct >= 85) return 'ouro';
  if (pct >= 70) return 'prata';
  if (pct >= 50) return 'bronze';
  return null;
}

export async function pointsLastDays(userId, concursoId, days = 7) {
  return await all('SELECT substr(created_at,1,10) AS d, SUM(amount) AS p FROM points WHERE user_id = ? AND concurso_id = ? AND created_at >= ? GROUP BY d', userId, concursoId, addDays(today(), -days));
}
