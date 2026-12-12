/**
 * Módulo de questões: cadastro, filtros, resposta e histórico.
 *
 * Origem da questão (campo `origin`):
 *  - 'oficial'          → questão real de prova anterior (banca, ano e fonte obrigatórios);
 *  - 'autoral_ia'       → questão inédita gerada por IA (identificada como autoral);
 *  - 'autoral_usuario'  → questão criada pelo próprio candidato.
 */
import { all, get, run, tx } from '../db.js';
import { nowLocal } from './dates.js';
import { scheduleReviewCycle, ensureLowPerformanceReviews } from './review.js';
import { logActivity, addPoints } from './gamification.js';

export const ORIGINS = ['oficial', 'inedita_fcc', 'apostila', 'autoral_ia', 'autoral_usuario'];
const LETTERS = ['A', 'B', 'C', 'D', 'E'];

export async function validateQuestion(concursoId, q) {
  const errors = [];
  if (!q.statement || String(q.statement).trim().length < 5) errors.push('Enunciado obrigatório');
  if (!ORIGINS.includes(q.origin)) errors.push('Origem inválida');
  if (q.origin === 'oficial') {
    if (!q.banca) errors.push('Questões oficiais exigem a banca');
    if (!q.ano) errors.push('Questões oficiais exigem o ano');
    if (!q.source_ref && !q.orgao) errors.push('Questões oficiais exigem a fonte (órgão/prova)');
  }
  const alts = Array.isArray(q.alternatives) ? q.alternatives.filter((a) => a && String(a.text || '').trim()) : [];
  if (alts.length < 2) errors.push('Informe ao menos duas alternativas (use "Certo"/"Errado" para questões C/E)');
  const letters = alts.map((a) => a.letter);
  if (!letters.includes(q.correct)) errors.push('O gabarito deve corresponder a uma das alternativas');
  if (q.discipline_id) {
    const d = await get('SELECT id FROM disciplines WHERE id = ? AND concurso_id = ?', q.discipline_id, concursoId);
    if (!d) errors.push('Disciplina não pertence a este concurso');
  }
  if (q.topic_id) {
    const t = await get('SELECT id, discipline_id FROM topics WHERE id = ? AND concurso_id = ?', q.topic_id, concursoId);
    if (!t) errors.push('Assunto não pertence a este concurso');
    else if (q.discipline_id && t.discipline_id !== Number(q.discipline_id)) errors.push('Assunto não pertence à disciplina informada');
  }
  return errors;
}

export function normalizeAlternatives(alts) {
  return (alts || [])
    .filter((a) => a && String(a.text || '').trim())
    .map((a, i) => ({ letter: a.letter || LETTERS[i] || String(i + 1), text: String(a.text).trim(), explanation: String(a.explanation || '').trim() }));
}

export async function createQuestion(concursoId, userId, q) {
  const data = { ...q, alternatives: normalizeAlternatives(q.alternatives) };
  if (!data.discipline_id && data.topic_id) data.discipline_id = (await get('SELECT discipline_id FROM topics WHERE id = ?', data.topic_id))?.discipline_id;
  const errors = await validateQuestion(concursoId, data);
  if (errors.length) throw Object.assign(new Error(errors.join('; ')), { status: 400 });
  const r = await run(
    `INSERT INTO questions (concurso_id, discipline_id, topic_id, origin, banca, orgao, cargo, ano, source_ref, difficulty, statement, alternatives, correct, comment, created_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    concursoId, data.discipline_id || null, data.topic_id || null, data.origin, data.banca || null, data.orgao || null, data.cargo || null,
    data.ano ? Number(data.ano) : null, data.source_ref || null, Number(data.difficulty) || 2, String(data.statement).trim(),
    JSON.stringify(data.alternatives), data.correct, String(data.comment || '').trim(), userId, nowLocal()
  );
  return Number(r.lastInsertRowid);
}

export async function updateQuestion(concursoId, id, q) {
  const cur = await get('SELECT * FROM questions WHERE id = ? AND concurso_id = ?', id, concursoId);
  if (!cur) throw Object.assign(new Error('Questão não encontrada'), { status: 404 });
  const data = { ...hydrate(cur), ...q, alternatives: normalizeAlternatives(q.alternatives ?? JSON.parse(cur.alternatives)) };
  const errors = await validateQuestion(concursoId, data);
  if (errors.length) throw Object.assign(new Error(errors.join('; ')), { status: 400 });
  await run(
    `UPDATE questions SET discipline_id = ?, topic_id = ?, origin = ?, banca = ?, orgao = ?, cargo = ?, ano = ?, source_ref = ?, difficulty = ?, statement = ?, alternatives = ?, correct = ?, comment = ? WHERE id = ?`,
    data.discipline_id || null, data.topic_id || null, data.origin, data.banca || null, data.orgao || null, data.cargo || null, data.ano ? Number(data.ano) : null,
    data.source_ref || null, Number(data.difficulty) || 2, data.statement, JSON.stringify(data.alternatives), data.correct, data.comment || '', id
  );
}

export async function importQuestions(concursoId, userId, list) {
  const results = { inserted: 0, errors: [] };
  await tx(async () => {
    for (const [i, q] of list.entries()) {
      try {
        // permite informar disciplina/assunto por nome
        if (!q.discipline_id && q.discipline) {
          q.discipline_id = (await get('SELECT id FROM disciplines WHERE concurso_id = ? AND name = ?', concursoId, q.discipline))?.id;
        }
        if (!q.topic_id && q.topic && q.discipline_id) {
          q.topic_id = (await get('SELECT id FROM topics WHERE discipline_id = ? AND title = ?', q.discipline_id, q.topic))?.id;
        }
        await createQuestion(concursoId, userId, q);
        results.inserted++;
      } catch (e) {
        results.errors.push(`Questão ${i + 1}: ${e.message}`);
      }
    }
  });
  return results;
}

export function hydrate(q) {
  return { ...q, alternatives: typeof q.alternatives === 'string' ? JSON.parse(q.alternatives) : q.alternatives };
}

/** Lista questões com filtros. Não revela gabarito/comentário (enviado só após responder). */
export async function listQuestions(userId, concursoId, f = {}) {
  // as questões dos simulados prontos da Elite ficam só na seção de simulados
  const where = ['q.concurso_id = ?', "COALESCE(q.source_ref, '') NOT LIKE 'Elite Concurso · Simulado %'"];
  const params = [concursoId];
  if (f.discipline_id) { where.push('q.discipline_id = ?'); params.push(Number(f.discipline_id)); }
  if (f.topic_id) {
    // inclui subtópicos do assunto selecionado
    where.push(`q.topic_id IN (WITH RECURSIVE sub(id) AS (SELECT ? UNION ALL SELECT t.id FROM topics t JOIN sub ON t.parent_id = sub.id) SELECT id FROM sub)`);
    params.push(Number(f.topic_id));
  }
  if (f.banca) { where.push('q.banca = ?'); params.push(f.banca); }
  if (f.origin) { where.push('q.origin = ?'); params.push(f.origin); }
  if (f.difficulty) { where.push('q.difficulty = ?'); params.push(Number(f.difficulty)); }
  if (f.ano) { where.push('q.ano = ?'); params.push(Number(f.ano)); }
  if (f.status === 'resolvidas') where.push('EXISTS (SELECT 1 FROM answers a WHERE a.question_id = q.id AND a.user_id = ?)');
  if (f.status === 'nao_resolvidas') where.push('NOT EXISTS (SELECT 1 FROM answers a WHERE a.question_id = q.id AND a.user_id = ?)');
  if (f.status === 'erradas') where.push('(SELECT a.is_correct FROM answers a WHERE a.question_id = q.id AND a.user_id = ? ORDER BY a.id DESC LIMIT 1) = 0');
  if (f.status === 'favoritas') where.push('EXISTS (SELECT 1 FROM favorites fv WHERE fv.question_id = q.id AND fv.user_id = ?)');
  if (['resolvidas', 'nao_resolvidas', 'erradas', 'favoritas'].includes(f.status)) params.push(userId);
  if (f.q) { where.push('q.statement LIKE ?'); params.push(`%${f.q}%`); }

  const total = (await get(`SELECT COUNT(*) AS n FROM questions q WHERE ${where.join(' AND ')}`, ...params)).n;
  const limit = Math.min(100, Number(f.limit) || 20);
  const offset = Math.max(0, Number(f.offset) || 0);
  const rows = await all(
    `SELECT q.id, q.discipline_id, q.topic_id, q.origin, q.banca, q.orgao, q.cargo, q.ano, q.source_ref, q.difficulty, q.statement, q.alternatives,
       d.name AS discipline, t.title AS topic,
       (SELECT COUNT(*) FROM answers a WHERE a.question_id = q.id AND a.user_id = ?) AS times_answered,
       (SELECT a.is_correct FROM answers a WHERE a.question_id = q.id AND a.user_id = ? ORDER BY a.id DESC LIMIT 1) AS last_correct,
       EXISTS (SELECT 1 FROM favorites fv WHERE fv.question_id = q.id AND fv.user_id = ?) AS favorite
     FROM questions q LEFT JOIN disciplines d ON d.id = q.discipline_id LEFT JOIN topics t ON t.id = q.topic_id
     WHERE ${where.join(' AND ')} ORDER BY (q.origin = 'oficial') DESC, q.id DESC LIMIT ? OFFSET ?`,
    userId, userId, userId, ...params, limit, offset
  );
  return { total, items: rows.map((r) => stripAnswer(hydrate(r))) };
}

function stripAnswer(q) {
  return { ...q, alternatives: q.alternatives.map(({ letter, text }) => ({ letter, text })) };
}

export async function getQuestionFull(concursoId, id) {
  const q = await get(
    `SELECT q.*, d.name AS discipline, t.title AS topic FROM questions q LEFT JOIN disciplines d ON d.id = q.discipline_id LEFT JOIN topics t ON t.id = q.topic_id
     WHERE q.id = ? AND q.concurso_id = ?`,
    id, concursoId
  );
  return q ? hydrate(q) : null;
}

/** Registra a resposta e devolve correção, gabarito e explicações. */
export async function answerQuestion(userId, concursoId, questionId, chosen, { simuladoId = null, addToNotebook = null } = {}) {
  const q = await getQuestionFull(concursoId, questionId);
  if (!q) throw Object.assign(new Error('Questão não encontrada'), { status: 404 });
  const isCorrect = chosen != null && chosen === q.correct ? 1 : 0;
  await run('INSERT INTO answers (user_id, concurso_id, question_id, chosen, is_correct, simulado_id, answered_at) VALUES (?, ?, ?, ?, ?, ?, ?)', userId, concursoId, questionId, chosen ?? null, isCorrect, simuladoId, nowLocal());
  if (!simuladoId) {
    await logActivity(userId, concursoId, 'questao', q.topic_id, q.discipline_id);
    await addPoints(userId, concursoId, isCorrect ? 'acerto' : 'questao', isCorrect ? 2 : 1);
  }
  if (!isCorrect && chosen != null) {
    if (q.topic_id) await scheduleReviewCycle(userId, concursoId, q.topic_id, simuladoId ? 'simulado' : 'erro');
    if (addToNotebook) await addToErrorNotebook(userId, concursoId, questionId);
  }
  if (q.topic_id) await ensureLowPerformanceReviews(userId, concursoId);
  return { correct: !!isCorrect, chosen, answer: q.correct, comment: q.comment, alternatives: q.alternatives, inNotebook: !!await get('SELECT 1 FROM error_notebook WHERE user_id = ? AND question_id = ?', userId, questionId) };
}

export async function addToErrorNotebook(userId, concursoId, questionId) {
  await run('INSERT OR IGNORE INTO error_notebook (user_id, concurso_id, question_id, added_at) VALUES (?, ?, ?, ?)', userId, concursoId, questionId, nowLocal());
}

export async function toggleFavorite(userId, questionId) {
  const ex = await get('SELECT 1 FROM favorites WHERE user_id = ? AND question_id = ?', userId, questionId);
  if (ex) await run('DELETE FROM favorites WHERE user_id = ? AND question_id = ?', userId, questionId);
  else await run('INSERT INTO favorites (user_id, question_id) VALUES (?, ?)', userId, questionId);
  return !ex;
}

export async function answerHistory(userId, concursoId, limit = 100) {
  return await all(
    `SELECT a.id, a.question_id, a.chosen, a.is_correct, a.answered_at, a.simulado_id, q.correct, substr(q.statement, 1, 160) AS statement, d.name AS discipline, t.title AS topic, q.origin, q.banca, q.ano
     FROM answers a JOIN questions q ON q.id = a.question_id LEFT JOIN disciplines d ON d.id = q.discipline_id LEFT JOIN topics t ON t.id = q.topic_id
     WHERE a.user_id = ? AND a.concurso_id = ? ORDER BY a.id DESC LIMIT ?`,
    userId, concursoId, limit
  );
}

export async function errorNotebook(userId, concursoId, f = {}) {
  const where = ['e.user_id = ?', 'e.concurso_id = ?'];
  const params = [userId, concursoId];
  if (f.discipline_id) { where.push('q.discipline_id = ?'); params.push(Number(f.discipline_id)); }
  if (f.topic_id) { where.push('q.topic_id = ?'); params.push(Number(f.topic_id)); }
  const rows = (await all(
    `SELECT e.question_id, e.notes, e.added_at, q.statement, q.alternatives, q.correct, q.comment, q.origin, q.banca, q.ano, q.discipline_id, q.topic_id,
       d.name AS discipline, t.title AS topic,
       (SELECT COUNT(*) FROM answers a WHERE a.question_id = q.id AND a.user_id = e.user_id AND a.is_correct = 0) AS times_wrong,
       (SELECT a.chosen FROM answers a WHERE a.question_id = q.id AND a.user_id = e.user_id AND a.is_correct = 0 ORDER BY a.id DESC LIMIT 1) AS last_wrong_choice,
       (SELECT a.answered_at FROM answers a WHERE a.question_id = q.id AND a.user_id = e.user_id AND a.is_correct = 0 ORDER BY a.id DESC LIMIT 1) AS last_wrong_at
     FROM error_notebook e JOIN questions q ON q.id = e.question_id LEFT JOIN disciplines d ON d.id = q.discipline_id LEFT JOIN topics t ON t.id = q.topic_id
     WHERE ${where.join(' AND ')} ORDER BY times_wrong DESC, e.added_at DESC`,
    ...params
  )).map(hydrate);
  const byTopic = await all(
    `SELECT d.name AS discipline, t.title AS topic, q.topic_id, q.discipline_id, COUNT(*) AS n FROM error_notebook e JOIN questions q ON q.id = e.question_id
     LEFT JOIN disciplines d ON d.id = q.discipline_id LEFT JOIN topics t ON t.id = q.topic_id
     WHERE e.user_id = ? AND e.concurso_id = ? GROUP BY q.discipline_id, q.topic_id ORDER BY n DESC`,
    userId, concursoId
  );
  return { items: rows, byTopic };
}

export async function bancas(concursoId) {
  return (await all('SELECT DISTINCT banca FROM questions WHERE concurso_id = ? AND banca IS NOT NULL ORDER BY banca', concursoId)).map((r) => r.banca);
}
export async function anos(concursoId) {
  return (await all('SELECT DISTINCT ano FROM questions WHERE concurso_id = ? AND ano IS NOT NULL ORDER BY ano DESC', concursoId)).map((r) => r.ano);
}
