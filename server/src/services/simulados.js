/**
 * Módulo de simulados: completos (estrutura do edital cadastrada pelo
 * candidato), personalizados, do caderno de erros e periódicos.
 */
import { all, get, run, tx } from '../db.js';
import { getSettings } from './settings.js';
import { getConcurso } from '../data/concursos.js';
import { answerQuestion, hydrate } from './questions.js';
import { nowLocal } from './dates.js';
import { addPoints, logActivity, simuladoMedal } from './gamification.js';
import { ensureLowPerformanceReviews } from './review.js';

const shuffle = (a) => {
  const arr = [...a];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
};

function pickQuestions(userId, concursoId, { disciplineIds, topicIds, difficulty, origin, mode, count, banca }) {
  const where = ['q.concurso_id = ?'];
  const params = [concursoId];
  if (disciplineIds?.length) { where.push(`q.discipline_id IN (${disciplineIds.map(() => '?').join(',')})`); params.push(...disciplineIds.map(Number)); }
  if (topicIds?.length) {
    where.push(`q.topic_id IN (WITH RECURSIVE sub(id) AS (SELECT id FROM topics WHERE id IN (${topicIds.map(() => '?').join(',')}) UNION ALL SELECT t.id FROM topics t JOIN sub ON t.parent_id = sub.id) SELECT id FROM sub)`);
    params.push(...topicIds.map(Number));
  }
  if (difficulty) { where.push('q.difficulty = ?'); params.push(Number(difficulty)); }
  if (origin) { where.push('q.origin = ?'); params.push(origin); }
  if (mode === 'ineditas') { where.push('NOT EXISTS (SELECT 1 FROM answers a WHERE a.question_id = q.id AND a.user_id = ?)'); params.push(userId); }
  if (mode === 'resolvidas') { where.push('EXISTS (SELECT 1 FROM answers a WHERE a.question_id = q.id AND a.user_id = ?)'); params.push(userId); }
  // prioridade: questões oficiais da banca do concurso, depois não resolvidas
  const rows = all(
    `SELECT q.id, (q.origin = 'oficial') AS of, (q.banca = ?) AS mesma_banca,
       NOT EXISTS (SELECT 1 FROM answers a WHERE a.question_id = q.id AND a.user_id = ?) AS nova
     FROM questions q WHERE ${where.join(' AND ')}`,
    banca || '', userId, ...params
  );
  const scored = shuffle(rows).sort((a, b) => b.mesma_banca + b.of + b.nova - (a.mesma_banca + a.of + a.nova));
  return scored.slice(0, count).map((r) => r.id);
}

export function createSimulado(userId, concursoId, kind, cfg = {}) {
  const settings = getSettings(userId, concursoId);
  const banca = getConcurso(concursoId).banca;
  let ids = [];
  let title = cfg.title;
  let duration = cfg.minutes ? Number(cfg.minutes) : null;
  const warnings = [];

  if (kind === 'completo') {
    const est = settings.estruturaProva;
    if (!est?.disciplinas?.length) {
      throw Object.assign(new Error('A estrutura oficial da prova ainda não foi cadastrada. Informe em Configurações › Estrutura da prova os dados do edital (nº de questões por disciplina, duração e regras).'), { status: 400 });
    }
    for (const d of est.disciplinas) {
      const n = Number(d.questoes) || 0;
      if (!n) continue;
      const got = pickQuestions(userId, concursoId, { disciplineIds: [d.disciplineId], count: n, banca, mode: cfg.mode });
      if (got.length < n) {
        const name = get('SELECT name FROM disciplines WHERE id = ?', d.disciplineId)?.name;
        warnings.push(`${name}: ${got.length} de ${n} questões disponíveis no banco.`);
      }
      ids.push(...got);
    }
    title ||= 'Simulado completo (estrutura do edital)';
    duration = Number(est.duracaoMin) || duration;
  } else if (kind === 'caderno_erros') {
    const rows = all(
      `SELECT e.question_id AS id FROM error_notebook e JOIN questions q ON q.id = e.question_id WHERE e.user_id = ? AND e.concurso_id = ?
       ${cfg.disciplineIds?.length ? `AND q.discipline_id IN (${cfg.disciplineIds.map(() => '?').join(',')})` : ''}`,
      userId, concursoId, ...(cfg.disciplineIds || []).map(Number)
    );
    ids = shuffle(rows.map((r) => r.id)).slice(0, Number(cfg.count) || rows.length);
    title ||= 'Simulado do caderno de erros';
  } else {
    ids = pickQuestions(userId, concursoId, {
      disciplineIds: cfg.disciplineIds, topicIds: cfg.topicIds, difficulty: cfg.difficulty, origin: cfg.origin, mode: cfg.mode, count: Math.min(200, Number(cfg.count) || 20), banca,
    });
    if (ids.length < (Number(cfg.count) || 20)) warnings.push(`Foram encontradas ${ids.length} questões com os filtros escolhidos.`);
    title ||= kind === 'periodico' ? 'Simulado periódico' : 'Simulado personalizado';
  }

  if (!ids.length) throw Object.assign(new Error('Nenhuma questão disponível com esses critérios. Cadastre questões no Banco de Questões (oficiais ou geradas por IA).'), { status: 400 });

  const r = run(
    'INSERT INTO simulados (user_id, concurso_id, kind, title, config, question_ids, duration_min, started_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    userId, concursoId, kind, title, JSON.stringify({ ...cfg, progress: {} }), JSON.stringify(ids), duration, nowLocal()
  );
  return { id: Number(r.lastInsertRowid), warnings };
}

export function getSimulado(userId, concursoId, id) {
  const s = get('SELECT * FROM simulados WHERE id = ? AND user_id = ? AND concurso_id = ?', id, userId, concursoId);
  if (!s) return null;
  const ids = JSON.parse(s.question_ids);
  const finished = !!s.finished_at;
  const qs = ids.length
    ? all(
        `SELECT q.*, d.name AS discipline, t.title AS topic FROM questions q LEFT JOIN disciplines d ON d.id = q.discipline_id LEFT JOIN topics t ON t.id = q.topic_id
         WHERE q.id IN (${ids.map(() => '?').join(',')})`,
        ...ids
      ).map(hydrate)
    : [];
  const byId = Object.fromEntries(qs.map((q) => [q.id, q]));
  const chosen = finished
    ? Object.fromEntries(all('SELECT question_id, chosen FROM answers WHERE simulado_id = ?', id).map((a) => [a.question_id, a.chosen]))
    : JSON.parse(s.config).progress || {};
  const questions = ids.map((qid) => byId[qid]).filter(Boolean).map((q) => {
    const base = { id: q.id, statement: q.statement, discipline: q.discipline, discipline_id: q.discipline_id, topic: q.topic, origin: q.origin, banca: q.banca, ano: q.ano, orgao: q.orgao, source_ref: q.source_ref, chosen: chosen[q.id] ?? null };
    if (!finished) return { ...base, alternatives: q.alternatives.map(({ letter, text }) => ({ letter, text })) };
    return { ...base, alternatives: q.alternatives, correct: q.correct, comment: q.comment };
  });
  return { ...s, config: JSON.parse(s.config), result: s.result ? JSON.parse(s.result) : null, questions };
}

export function saveProgress(userId, concursoId, id, answers) {
  const s = get('SELECT config, finished_at FROM simulados WHERE id = ? AND user_id = ? AND concurso_id = ?', id, userId, concursoId);
  if (!s || s.finished_at) return;
  const cfg = JSON.parse(s.config);
  cfg.progress = answers || {};
  run('UPDATE simulados SET config = ? WHERE id = ?', JSON.stringify(cfg), id);
}

export function finishSimulado(userId, concursoId, id, answers, timeUsedSec) {
  const s = get('SELECT * FROM simulados WHERE id = ? AND user_id = ? AND concurso_id = ?', id, userId, concursoId);
  if (!s) throw Object.assign(new Error('Simulado não encontrado'), { status: 404 });
  if (s.finished_at) return JSON.parse(s.result);
  const ids = JSON.parse(s.question_ids);
  const settings = getSettings(userId, concursoId);
  const est = s.kind === 'completo' ? settings.estruturaProva : null;
  const pesoDisc = Object.fromEntries((est?.disciplinas || []).map((d) => [d.disciplineId, Number(d.peso) || 1]));

  const result = tx(() => {
    const byDisc = {};
    const byTopic = {};
    let acertos = 0, erros = 0, branco = 0, nota = 0, notaMax = 0;
    for (const qid of ids) {
      const chosen = answers?.[qid] ?? null;
      const q = get('SELECT q.discipline_id, q.topic_id, d.name AS discipline, t.title AS topic FROM questions q LEFT JOIN disciplines d ON d.id = q.discipline_id LEFT JOIN topics t ON t.id = q.topic_id WHERE q.id = ?', qid);
      if (!q) continue;
      const r = answerQuestion(userId, concursoId, qid, chosen, { simuladoId: id, addToNotebook: true });
      const peso = est ? pesoDisc[q.discipline_id] || 1 : 1;
      notaMax += peso;
      const key = q.discipline_id || 0;
      const b = (byDisc[key] ||= { discipline_id: q.discipline_id, discipline: q.discipline || 'Sem disciplina', total: 0, acertos: 0, erros: 0, branco: 0 });
      b.total++;
      if (chosen == null) { branco++; b.branco++; }
      else if (r.correct) { acertos++; b.acertos++; nota += peso; }
      else { erros++; b.erros++; }
      if (q.topic_id && !r.correct) {
        const tb = (byTopic[q.topic_id] ||= { topic_id: q.topic_id, topic: q.topic, discipline: q.discipline, erros: 0 });
        tb.erros++;
      }
    }
    const total = ids.length;
    const pct = total ? Math.round((acertos / total) * 100) : 0;
    const res = {
      total, acertos, erros, branco, pct,
      nota: Math.round(nota * 100) / 100,
      notaMax: Math.round(notaMax * 100) / 100,
      pesosAplicados: !!est,
      tempoSeg: Number(timeUsedSec) || 0,
      porDisciplina: Object.values(byDisc).map((d) => ({ ...d, pct: d.total ? Math.round((d.acertos / d.total) * 100) : 0 })),
      reforco: Object.values(byTopic).sort((a, b) => b.erros - a.erros).slice(0, 10),
      medalha: simuladoMedal(pct),
    };
    // Critérios de aprovação: somente se cadastrados pelo candidato a partir do edital
    if (est?.notaMinimaTotal != null && est.notaMinimaTotal !== '') {
      res.criterio = { notaMinimaTotal: Number(est.notaMinimaTotal), atingiu: res.nota >= Number(est.notaMinimaTotal) };
    }
    run('UPDATE simulados SET finished_at = ?, time_used_sec = ?, result = ? WHERE id = ?', nowLocal(), res.tempoSeg, JSON.stringify(res), id);
    return res;
  });
  addPoints(userId, concursoId, 'simulado', 20 + result.acertos);
  logActivity(userId, concursoId, 'simulado');
  ensureLowPerformanceReviews(userId, concursoId);
  return result;
}

export function listSimulados(userId, concursoId) {
  return all(
    'SELECT id, kind, title, started_at, finished_at, duration_min, time_used_sec, result, json_array_length(question_ids) AS n FROM simulados WHERE user_id = ? AND concurso_id = ? ORDER BY id DESC',
    userId, concursoId
  ).map((s) => ({ ...s, result: s.result ? JSON.parse(s.result) : null }));
}

export function deleteSimulado(userId, concursoId, id) {
  run('DELETE FROM simulados WHERE id = ? AND user_id = ? AND concurso_id = ? AND finished_at IS NULL', id, userId, concursoId);
}
