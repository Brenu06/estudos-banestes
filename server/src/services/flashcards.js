/**
 * Flashcards com agendamento automático (algoritmo inspirado no SM-2).
 * Avaliações: 'facil' | 'medio' | 'dificil'.
 */
import { all, get, run } from '../db.js';
import { today, addDays, nowLocal } from './dates.js';

export async function listFlashcards(userId, concursoId, f = {}) {
  const where = ['f.user_id = ?', 'f.concurso_id = ?'];
  const params = [userId, concursoId];
  if (f.discipline_id) { where.push('f.discipline_id = ?'); params.push(Number(f.discipline_id)); }
  if (f.topic_id) { where.push('f.topic_id = ?'); params.push(Number(f.topic_id)); }
  if (f.due === '1') { where.push('f.due_date <= ?'); params.push(today()); }
  return await all(
    `SELECT f.*, d.name AS discipline, t.title AS topic FROM flashcards f LEFT JOIN disciplines d ON d.id = f.discipline_id LEFT JOIN topics t ON t.id = f.topic_id
     WHERE ${where.join(' AND ')} ORDER BY f.due_date, f.id`,
    ...params
  );
}

export async function createFlashcard(userId, concursoId, c) {
  if (!c.front?.trim() || !c.back?.trim()) throw Object.assign(new Error('Frente e verso são obrigatórios'), { status: 400 });
  let disciplineId = c.discipline_id ? Number(c.discipline_id) : null;
  if (c.topic_id) {
    const t = await get('SELECT discipline_id FROM topics WHERE id = ? AND concurso_id = ?', c.topic_id, concursoId);
    if (!t) throw Object.assign(new Error('Assunto inválido'), { status: 400 });
    disciplineId = t.discipline_id;
  }
  if (disciplineId && !await get('SELECT 1 FROM disciplines WHERE id = ? AND concurso_id = ?', disciplineId, concursoId)) {
    throw Object.assign(new Error('Disciplina inválida'), { status: 400 });
  }
  const r = await run(
    'INSERT INTO flashcards (user_id, concurso_id, discipline_id, topic_id, front, back, difficulty, origin, due_date, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    userId, concursoId, disciplineId, c.topic_id || null, c.front.trim(), c.back.trim(), Number(c.difficulty) || 2, c.origin === 'ia' ? 'ia' : 'manual', today(), nowLocal()
  );
  return Number(r.lastInsertRowid);
}

export async function updateFlashcard(userId, concursoId, id, c) {
  await run('UPDATE flashcards SET front = COALESCE(?, front), back = COALESCE(?, back), difficulty = COALESCE(?, difficulty) WHERE id = ? AND user_id = ? AND concurso_id = ?',
    c.front ?? null, c.back ?? null, c.difficulty ? Number(c.difficulty) : null, id, userId, concursoId);
}

export async function deleteFlashcard(userId, concursoId, id) {
  await run('DELETE FROM flashcards WHERE id = ? AND user_id = ? AND concurso_id = ?', id, userId, concursoId);
}

export async function rateFlashcard(userId, concursoId, id, rating) {
  const c = await get('SELECT * FROM flashcards WHERE id = ? AND user_id = ? AND concurso_id = ?', id, userId, concursoId);
  if (!c) throw Object.assign(new Error('Cartão não encontrado'), { status: 404 });
  let { ease, interval_days: interval, reps } = c;
  if (rating === 'dificil') {
    reps = 0;
    interval = 1;
    ease = Math.max(1.3, ease - 0.2);
  } else {
    reps += 1;
    if (rating === 'facil') ease = Math.min(3.0, ease + 0.15);
    const mult = rating === 'facil' ? ease * 1.3 : ease;
    interval = reps === 1 ? (rating === 'facil' ? 4 : 2) : reps === 2 ? (rating === 'facil' ? 10 : 6) : Math.round(interval * mult);
  }
  const due = addDays(today(), interval);
  const difficulty = rating === 'facil' ? 1 : rating === 'medio' ? 2 : 3;
  await run('UPDATE flashcards SET ease = ?, interval_days = ?, reps = ?, due_date = ?, last_rating = ?, difficulty = ? WHERE id = ?', ease, interval, reps, due, rating, difficulty, id);
  return { due, interval };
}
