/**
 * Revisão espaçada (padrão: 24h, 7, 15 e 30 dias — configurável).
 *
 * Gatilhos que geram revisões:
 *  - conteúdo estudado (início do ciclo);
 *  - questão respondida incorretamente;
 *  - assunto com baixo percentual de acertos;
 *  - conteúdo marcado como difícil;
 *  - erros em simulados.
 */
import { all, get, run } from '../db.js';
import { getSettings } from './settings.js';
import { today, addDays, nowLocal } from './dates.js';

async function intervals(userId, concursoId) {
  const iv = (await getSettings(userId, concursoId)).intervalosRevisao;
  return Array.isArray(iv) && iv.length ? iv.map(Number).filter((n) => n > 0) : [1, 7, 15, 30];
}

async function pendingFor(userId, topicId) {
  return await get('SELECT * FROM reviews WHERE user_id = ? AND topic_id = ? AND done_at IS NULL ORDER BY due_date LIMIT 1', userId, topicId);
}

/** Inicia (ou reinicia) o ciclo de revisões de um tópico. */
export async function scheduleReviewCycle(userId, concursoId, topicId, reason = 'estudo') {
  const iv = await intervals(userId, concursoId);
  const existing = await pendingFor(userId, topicId);
  const due = addDays(today(), iv[0]);
  if (existing) {
    // antecipa a revisão já existente quando o motivo é um erro/dificuldade
    if (reason !== 'estudo' && existing.due_date > due) await run('UPDATE reviews SET due_date = ?, reason = ? WHERE id = ?', due, reason, existing.id);
    return existing.id;
  }
  const r = await run('INSERT INTO reviews (user_id, concurso_id, topic_id, stage, reason, due_date, created_at) VALUES (?, ?, ?, 1, ?, ?, ?)', userId, concursoId, topicId, reason, due, nowLocal());
  return Number(r.lastInsertRowid);
}

/**
 * Conclui uma revisão. `result`: 'ok' avança para o próximo intervalo,
 * 'dificil' reinicia o ciclo (volta para o primeiro intervalo).
 */
export async function completeReview(userId, concursoId, reviewId, result = 'ok') {
  const r = await get('SELECT * FROM reviews WHERE id = ? AND user_id = ? AND concurso_id = ?', reviewId, userId, concursoId);
  if (!r) throw new Error('Revisão não encontrada');
  if (r.done_at) return null;
  await run('UPDATE reviews SET done_at = ? WHERE id = ?', nowLocal(), reviewId);
  const iv = await intervals(userId, concursoId);
  const nextStage = result === 'dificil' ? 1 : r.stage + 1;
  if (nextStage > iv.length) return null; // ciclo concluído
  const due = addDays(today(), iv[nextStage - 1]);
  await run('INSERT INTO reviews (user_id, concurso_id, topic_id, stage, reason, due_date, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)', userId, concursoId, r.topic_id, nextStage, result === 'dificil' ? 'dificil' : r.reason, due, nowLocal());
  return due;
}

/** Revisões pendentes até a data informada (inclui atrasadas). */
export async function dueReviews(userId, concursoId, until = today()) {
  return await all(
    `SELECT r.*, t.title AS topic, t.code, d.name AS discipline, d.id AS discipline_id,
       (SELECT COUNT(*) FROM answers a JOIN questions q ON q.id = a.question_id WHERE a.user_id = r.user_id AND q.topic_id = r.topic_id) AS answered,
       (SELECT COALESCE(SUM(a.is_correct),0) FROM answers a JOIN questions q ON q.id = a.question_id WHERE a.user_id = r.user_id AND q.topic_id = r.topic_id) AS correct,
       (SELECT COUNT(*) FROM questions q WHERE q.topic_id = r.topic_id AND COALESCE(q.source_ref, '') NOT LIKE 'Elite Concurso · Simulado %') AS questions_available
     FROM reviews r JOIN topics t ON t.id = r.topic_id JOIN disciplines d ON d.id = t.discipline_id
     WHERE r.user_id = ? AND r.concurso_id = ? AND r.done_at IS NULL AND r.due_date <= ?
     ORDER BY r.due_date, d.ordem`,
    userId, concursoId, until
  );
}

export async function upcomingReviews(userId, concursoId, days = 30) {
  return await all(
    `SELECT r.id, r.due_date, r.stage, r.reason, t.title AS topic, d.name AS discipline
     FROM reviews r JOIN topics t ON t.id = r.topic_id JOIN disciplines d ON d.id = t.discipline_id
     WHERE r.user_id = ? AND r.concurso_id = ? AND r.done_at IS NULL AND r.due_date > ? AND r.due_date <= ?
     ORDER BY r.due_date`,
    userId, concursoId, today(), addDays(today(), days)
  );
}

/**
 * Detecta assuntos com baixo desempenho e garante que tenham revisão agendada.
 * Chamado após responder questões / finalizar simulados.
 */
export async function ensureLowPerformanceReviews(userId, concursoId) {
  const s = await getSettings(userId, concursoId);
  const min = Math.max(3, Math.floor((s.minQuestoesDominio || 10) / 2));
  const weak = await all(
    `SELECT q.topic_id AS id FROM answers a JOIN questions q ON q.id = a.question_id
     WHERE a.user_id = ? AND a.concurso_id = ? AND q.topic_id IS NOT NULL
     GROUP BY q.topic_id HAVING COUNT(*) >= ? AND (1.0 * SUM(a.is_correct) / COUNT(*)) < 0.6`,
    userId, concursoId, min
  );
  for (const w of weak) if (!await pendingFor(userId, w.id)) await scheduleReviewCycle(userId, concursoId, w.id, 'baixo_desempenho');
  return weak.length;
}
