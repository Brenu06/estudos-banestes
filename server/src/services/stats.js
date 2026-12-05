/**
 * Estatísticas e indicadores de desempenho (sempre calculados a partir dos
 * dados reais registrados pelo candidato — nunca valores fictícios).
 */
import { all, get } from '../db.js';
import { today, addDays, startOfWeek, rangeDates } from './dates.js';
import { leafTopics, disciplinesOf } from './syllabus.js';
import { getSettings } from './settings.js';

export const DOMAIN_LEVELS = [
  { key: 'baixo', label: 'Domínio baixo', min: 0 },
  { key: 'intermediario', label: 'Domínio intermediário', min: 50 },
  { key: 'bom', label: 'Bom domínio', min: 70 },
  { key: 'excelente', label: 'Excelente domínio', min: 85 },
];

/** Classifica o domínio; retorna 'insuficiente' quando há poucas respostas. */
export function domainLevel(correct, total, minAnswers) {
  if (!total || total < minAnswers) return { key: 'insuficiente', label: `Dados insuficientes (mín. ${minAnswers} questões)` };
  const pct = (correct / total) * 100;
  let lvl = DOMAIN_LEVELS[0];
  for (const l of DOMAIN_LEVELS) if (pct >= l.min) lvl = l;
  return { key: lvl.key, label: lvl.label };
}

export async function accuracyByDiscipline(userId, concursoId) {
  return await all(
    `SELECT q.discipline_id AS id, COUNT(*) AS total, SUM(a.is_correct) AS correct
     FROM answers a JOIN questions q ON q.id = a.question_id
     WHERE a.user_id = ? AND a.concurso_id = ? GROUP BY q.discipline_id`,
    userId, concursoId
  );
}

export async function accuracyByTopic(userId, concursoId) {
  return await all(
    `SELECT q.topic_id AS id, COUNT(*) AS total, SUM(a.is_correct) AS correct
     FROM answers a JOIN questions q ON q.id = a.question_id
     WHERE a.user_id = ? AND a.concurso_id = ? AND q.topic_id IS NOT NULL GROUP BY q.topic_id`,
    userId, concursoId
  );
}

export async function minutesByDay(userId, concursoId, from, to) {
  const rows = await all(
    'SELECT date, SUM(minutes) AS m FROM study_sessions WHERE user_id = ? AND concurso_id = ? AND date BETWEEN ? AND ? GROUP BY date',
    userId, concursoId, from, to
  );
  const map = Object.fromEntries(rows.map((r) => [r.date, r.m]));
  return rangeDates(from, to).map((d) => ({ date: d, minutes: map[d] || 0 }));
}

/** Dias com atividade (estudo registrado ou questões respondidas). */
async function activeDays(userId, concursoId) {
  const rows = await all(
    `SELECT date AS d FROM study_sessions WHERE user_id = ? AND concurso_id = ? AND minutes > 0
     UNION SELECT substr(answered_at, 1, 10) AS d FROM answers WHERE user_id = ? AND concurso_id = ?`,
    userId, concursoId, userId, concursoId
  );
  return new Set(rows.map((r) => r.d));
}

export async function streak(userId, concursoId) {
  const days = await activeDays(userId, concursoId);
  let d = today();
  if (!days.has(d)) d = addDays(d, -1); // a sequência não "quebra" antes do fim do dia
  let current = 0;
  while (days.has(d)) {
    current++;
    d = addDays(d, -1);
  }
  // maior sequência
  const sorted = [...days].sort();
  let best = 0, run = 0, prev = null;
  for (const x of sorted) {
    run = prev && addDays(prev, 1) === x ? run + 1 : 1;
    best = Math.max(best, run);
    prev = x;
  }
  return { current, best, totalDays: days.size, studiedToday: days.has(today()) };
}

/** Consistência: % de dias com estudo nos últimos 28 dias que tinham carga planejada. */
export async function consistency(userId, concursoId) {
  const days = await activeDays(userId, concursoId);
  const from = addDays(today(), -27);
  const planned = new Set(
    (await all('SELECT DISTINCT date FROM schedule_items WHERE user_id = ? AND concurso_id = ? AND date BETWEEN ? AND ?', userId, concursoId, from, today())).map((r) => r.date)
  );
  const base = planned.size ? [...planned] : [];
  if (!base.length) return null;
  const hit = base.filter((d) => days.has(d)).length;
  return Math.round((hit / base.length) * 100);
}

export async function topicProgress(userId, concursoId) {
  const leaves = await leafTopics(concursoId);
  const st = Object.fromEntries(
    (await all('SELECT ut.topic_id, ut.status FROM user_topics ut JOIN topics t ON t.id = ut.topic_id WHERE ut.user_id = ? AND t.concurso_id = ?', userId, concursoId)).map((r) => [r.topic_id, r.status])
  );
  const byDisc = {};
  for (const l of leaves) {
    const s = st[l.id] || 'nao_iniciado';
    const b = (byDisc[l.discipline_id] ||= { total: 0, concluido: 0, em_andamento: 0, nao_iniciado: 0 });
    b.total++;
    b[s]++;
  }
  const total = leaves.length;
  const concluido = leaves.filter((l) => st[l.id] === 'concluido').length;
  const andamento = leaves.filter((l) => st[l.id] === 'em_andamento').length;
  return { total, concluido, em_andamento: andamento, pendentes: total - concluido, pct: total ? Math.round((concluido / total) * 100) : 0, byDisc };
}

export async function answersSummary(userId, concursoId, from = null) {
  const r = await get(
    `SELECT COUNT(*) AS total, COALESCE(SUM(is_correct), 0) AS correct FROM answers
     WHERE user_id = ? AND concurso_id = ? ${from ? 'AND answered_at >= ?' : ''}`,
    ...[userId, concursoId, ...(from ? [from] : [])]
  );
  return { total: r.total, correct: r.correct, wrong: r.total - r.correct, pct: r.total ? Math.round((r.correct / r.total) * 100) : null };
}

/** Evolução do percentual de acertos por semana (somente semanas com respostas). */
export async function accuracyTimeline(userId, concursoId, weeks = 12) {
  const rows = await all(
    `SELECT substr(answered_at, 1, 10) AS d, COUNT(*) AS total, SUM(is_correct) AS correct FROM answers
     WHERE user_id = ? AND concurso_id = ? AND answered_at >= ? GROUP BY d ORDER BY d`,
    userId, concursoId, addDays(today(), -7 * weeks)
  );
  const byWeek = {};
  for (const r of rows) {
    const w = startOfWeek(r.d);
    const b = (byWeek[w] ||= { week: w, total: 0, correct: 0 });
    b.total += r.total;
    b.correct += r.correct;
  }
  return Object.values(byWeek).map((b) => ({ ...b, pct: Math.round((b.correct / b.total) * 100) }));
}

export async function accuracyDaily(userId, concursoId, days = 30) {
  return (await all(
    `SELECT substr(answered_at, 1, 10) AS date, COUNT(*) AS total, SUM(is_correct) AS correct FROM answers
     WHERE user_id = ? AND concurso_id = ? AND answered_at >= ? GROUP BY date ORDER BY date`,
    userId, concursoId, addDays(today(), -days)
  )).map((r) => ({ ...r, pct: Math.round((r.correct / r.total) * 100) }));
}

export async function hoursByWeek(userId, concursoId, weeks = 12) {
  const from = startOfWeek(addDays(today(), -7 * (weeks - 1)));
  const days = await minutesByDay(userId, concursoId, from, today());
  const byWeek = {};
  for (const d of days) {
    const w = startOfWeek(d.date);
    byWeek[w] = (byWeek[w] || 0) + d.minutes;
  }
  return Object.entries(byWeek).map(([week, minutes]) => ({ week, minutes }));
}

export async function hoursByMonth(userId, concursoId) {
  return await all(
    `SELECT substr(date, 1, 7) AS month, SUM(minutes) AS minutes FROM study_sessions
     WHERE user_id = ? AND concurso_id = ? GROUP BY month ORDER BY month`,
    userId, concursoId
  );
}

/** Desempenho detalhado por disciplina (progresso do edital + questões + domínio). */
export async function disciplineStats(userId, concursoId) {
  const settings = await getSettings(userId, concursoId);
  const acc = Object.fromEntries((await accuracyByDiscipline(userId, concursoId)).map((r) => [r.id, r]));
  const prog = (await topicProgress(userId, concursoId)).byDisc;
  const mins = Object.fromEntries(
    (await all('SELECT discipline_id AS id, SUM(minutes) AS m FROM study_sessions WHERE user_id = ? AND concurso_id = ? GROUP BY discipline_id', userId, concursoId)).map((r) => [r.id, r.m])
  );
  return (await disciplinesOf(concursoId)).map((d) => {
    const a = acc[d.id] || { total: 0, correct: 0 };
    const p = prog[d.id] || { total: 0, concluido: 0, em_andamento: 0, nao_iniciado: 0 };
    return {
      id: d.id,
      name: d.name,
      topics: p.total,
      concluidos: p.concluido,
      emAndamento: p.em_andamento,
      pctConclusao: p.total ? Math.round((p.concluido / p.total) * 100) : 0,
      questoes: a.total,
      acertos: a.correct,
      pctAcertos: a.total ? Math.round((a.correct / a.total) * 100) : null,
      dominio: domainLevel(a.correct, a.total, settings.minQuestoesDominio),
      minutos: mins[d.id] || 0,
    };
  });
}

/** Assuntos com maior índice de erros (com amostra mínima). */
export async function weakTopics(userId, concursoId, limit = 10) {
  const settings = await getSettings(userId, concursoId);
  const min = Math.max(3, Math.floor(settings.minQuestoesDominio / 2));
  return (await all(
    `SELECT t.id, t.title, d.name AS discipline, d.id AS discipline_id, COUNT(*) AS total, SUM(a.is_correct) AS correct
     FROM answers a JOIN questions q ON q.id = a.question_id JOIN topics t ON t.id = q.topic_id JOIN disciplines d ON d.id = t.discipline_id
     WHERE a.user_id = ? AND a.concurso_id = ? GROUP BY t.id HAVING COUNT(*) >= ?
     ORDER BY (1.0 * SUM(a.is_correct) / COUNT(*)) ASC, COUNT(*) DESC LIMIT ?`,
    userId, concursoId, min, limit
  )).map((r) => ({ ...r, wrong: r.total - r.correct, pct: Math.round((r.correct / r.total) * 100), dominio: domainLevel(r.correct, r.total, settings.minQuestoesDominio) }));
}

export async function lastActivity(userId, concursoId) {
  return await get(
    `SELECT l.kind, l.created_at, t.id AS topic_id, t.title AS topic, d.id AS discipline_id, d.name AS discipline
     FROM activity_log l LEFT JOIN topics t ON t.id = l.topic_id LEFT JOIN disciplines d ON d.id = COALESCE(l.discipline_id, t.discipline_id)
     WHERE l.user_id = ? AND l.concurso_id = ? AND (l.topic_id IS NOT NULL OR l.discipline_id IS NOT NULL)
     ORDER BY l.id DESC LIMIT 1`,
    userId, concursoId
  ) || null;
}

export async function simuladoHistory(userId, concursoId) {
  return (await all(
    'SELECT id, title, kind, started_at, finished_at, result FROM simulados WHERE user_id = ? AND concurso_id = ? AND finished_at IS NOT NULL ORDER BY finished_at',
    userId, concursoId
  )).map((s) => ({ ...s, result: JSON.parse(s.result || '{}') }));
}
