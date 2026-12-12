/**
 * Módulo de simulados: completos (estrutura oficial do edital — ver
 * data/concursos.js › prova), personalizados, do caderno de erros e periódicos.
 *
 * Nota do simulado completo (conforme o edital): cada prova (Conhecimentos
 * Gerais e Específicos) vale de 0 a 10; a nota final é a média ponderada
 * (pesos do edital) e a aprovação exige nota igual ou superior à mínima.
 */
import { all, get, run, tx } from '../db.js';
import { getConcurso } from '../data/concursos.js';
import { answerQuestion, hydrate } from './questions.js';
import { nowLocal } from './dates.js';
import { addPoints, logActivity, simuladoMedal } from './gamification.js';
import { ensureLowPerformanceReviews } from './review.js';
import { simuladosElite, SIMULADO_REF } from '../data/elite/index.js';
import { pickNivelamento, diagnostico, TAMANHOS, MIN_POR_QUESTAO, porDisciplinaPara } from './nivelamento.js';

const shuffle = (a) => {
  const arr = [...a];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
};

async function pickQuestions(userId, concursoId, { disciplineIds, topicIds, difficulty, origin, mode, count, banca }) {
  const where = ['q.concurso_id = ?'];
  const params = [concursoId];
  if (disciplineIds?.length) { where.push(`q.discipline_id IN (${disciplineIds.map(() => '?').join(',')})`); params.push(...disciplineIds.map(Number)); }
  if (topicIds?.length) {
    where.push(`q.topic_id IN (WITH RECURSIVE sub(id) AS (SELECT id FROM topics WHERE id IN (${topicIds.map(() => '?').join(',')}) UNION ALL SELECT t.id FROM topics t JOIN sub ON t.parent_id = sub.id) SELECT id FROM sub)`);
    params.push(...topicIds.map(Number));
  }
  if (difficulty) { where.push('q.difficulty = ?'); params.push(Number(difficulty)); }
  if (origin) { where.push('q.origin = ?'); params.push(origin); }
  where.push("COALESCE(q.source_ref, '') NOT LIKE ?"); params.push(SIMULADO_REF + '%'); // reservadas aos simulados prontos
  if (mode === 'ineditas') { where.push('NOT EXISTS (SELECT 1 FROM answers a WHERE a.question_id = q.id AND a.user_id = ?)'); params.push(userId); }
  if (mode === 'resolvidas') { where.push('EXISTS (SELECT 1 FROM answers a WHERE a.question_id = q.id AND a.user_id = ?)'); params.push(userId); }
  // prioridade: questões oficiais da banca do concurso, depois não resolvidas
  const rows = await all(
    `SELECT q.id, (q.origin = 'oficial') AS of, (q.banca = ?) AS mesma_banca,
       NOT EXISTS (SELECT 1 FROM answers a WHERE a.question_id = q.id AND a.user_id = ?) AS nova
     FROM questions q WHERE ${where.join(' AND ')}`,
    banca || '', userId, ...params
  );
  const scored = shuffle(rows).sort((a, b) => b.mesma_banca + b.of + b.nova - (a.mesma_banca + a.of + a.nova));
  return scored.slice(0, count).map((r) => r.id);
}

export async function createSimulado(userId, concursoId, kind, cfg = {}) {
  const banca = getConcurso(concursoId).banca;
  let ids = [];
  let title = cfg.title;
  let duration = cfg.minutes ? Number(cfg.minutes) : null;
  const warnings = [];

  if (kind === 'completo') {
    const prova = getConcurso(concursoId).prova;
    const discMap = new Map((await all('SELECT id, name FROM disciplines WHERE concurso_id = ?', concursoId)).map((d) => [d.name, d.id]));
    const discId = (nome) => discMap.get(nome);
    const blocos = [];
    for (const b of prova.provas) {
      const bloco = { nome: b.nome, peso: b.peso, questoesEdital: b.questoes, disciplineIds: b.disciplinas.map((d) => discId(d.nome)).filter(Boolean), ids: [] };
      const porDisciplina = b.disciplinas.every((d) => Number(d.questoes) > 0);
      const parts = porDisciplina
        ? b.disciplinas.map((d) => ({ label: d.nome, ids: [discId(d.nome)].filter(Boolean), n: d.questoes }))
        : [{ label: b.nome, ids: bloco.disciplineIds, n: b.questoes }];
      for (const part of parts) {
        const got = part.ids.length ? await pickQuestions(userId, concursoId, { disciplineIds: part.ids, count: part.n, banca, mode: cfg.mode }) : [];
        if (got.length < part.n) warnings.push(`${part.label}: ${got.length} de ${part.n} questões disponíveis no banco.`);
        bloco.ids.push(...got);
      }
      ids.push(...bloco.ids);
      blocos.push(bloco);
    }
    cfg = { ...cfg, blocos };
    title ||= 'Simulado completo (estrutura do edital)';
    duration = prova.duracaoMin;
  } else if (kind === 'elite') {
    const sim = simuladosElite(concursoId).find((x) => x.numero === Number(cfg.numero));
    if (!sim) throw Object.assign(new Error('Simulado não encontrado.'), { status: 404 });
    const rows = await all(
      `SELECT q.id, q.source_ref, d.name AS disc FROM questions q JOIN disciplines d ON d.id = q.discipline_id WHERE q.concurso_id = ? AND q.source_ref IN (${sim.refs.map(() => '?').join(',')})`,
      concursoId, ...sim.refs
    );
    const byRef = new Map(rows.map((r) => [r.source_ref, r]));
    const ordered = sim.refs.map((r) => byRef.get(r)).filter(Boolean);
    ids = ordered.map((r) => r.id);
    // mesma correção do simulado completo: nota por prova (escala e pesos do edital)
    const prova = getConcurso(concursoId).prova;
    const blocos = prova.provas.map((b) => {
      const nomes = new Set(b.disciplinas.map((d) => d.nome));
      return { nome: b.nome, peso: b.peso, questoesEdital: b.questoes, ids: ordered.filter((r) => nomes.has(r.disc)).map((r) => r.id) };
    });
    cfg = { numero: sim.numero, blocos };
    title = sim.titulo;
    duration = prova.duracaoMin;
  } else if (kind === 'nivelamento') {
    const tamanho = TAMANHOS[cfg.tamanho] ? cfg.tamanho : 'padrao';
    const nDisc = (await get('SELECT COUNT(*) AS n FROM disciplines WHERE concurso_id = ?', concursoId)).n;
    const r = await pickNivelamento(userId, concursoId, porDisciplinaPara(tamanho, nDisc));
    ids = r.ids;
    if (r.semQuestoes.length) warnings.push(`Sem questões no banco para: ${r.semQuestoes.join(', ')}. Essas disciplinas seguem o cronograma padrão.`);
    cfg = { tamanho };
    title = 'Simulado de nivelamento';
    duration = ids.length * MIN_POR_QUESTAO;
  } else if (kind === 'caderno_erros') {
    const rows = await all(
      `SELECT e.question_id AS id FROM error_notebook e JOIN questions q ON q.id = e.question_id WHERE e.user_id = ? AND e.concurso_id = ?
       ${cfg.disciplineIds?.length ? `AND q.discipline_id IN (${cfg.disciplineIds.map(() => '?').join(',')})` : ''}`,
      userId, concursoId, ...(cfg.disciplineIds || []).map(Number)
    );
    ids = shuffle(rows.map((r) => r.id)).slice(0, Number(cfg.count) || rows.length);
    title ||= 'Simulado do caderno de erros';
  } else {
    ids = await pickQuestions(userId, concursoId, {
      disciplineIds: cfg.disciplineIds, topicIds: cfg.topicIds, difficulty: cfg.difficulty, origin: cfg.origin, mode: cfg.mode, count: Math.min(200, Number(cfg.count) || 20), banca,
    });
    if (ids.length < (Number(cfg.count) || 20)) warnings.push(`Foram encontradas ${ids.length} questões com os filtros escolhidos.`);
    title ||= kind === 'periodico' ? 'Simulado periódico' : 'Simulado personalizado';
  }

  if (!ids.length) throw Object.assign(new Error('Nenhuma questão disponível com esses critérios. Cadastre questões no Banco de Questões (oficiais ou geradas por IA).'), { status: 400 });

  const r = await run(
    'INSERT INTO simulados (user_id, concurso_id, kind, title, config, question_ids, duration_min, started_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    userId, concursoId, kind, title, JSON.stringify({ ...cfg, progress: {} }), JSON.stringify(ids), duration, nowLocal()
  );
  return { id: Number(r.lastInsertRowid), warnings };
}

export async function getSimulado(userId, concursoId, id) {
  const s = await get('SELECT * FROM simulados WHERE id = ? AND user_id = ? AND concurso_id = ?', id, userId, concursoId);
  if (!s) return null;
  const ids = JSON.parse(s.question_ids);
  const finished = !!s.finished_at;
  const qs = ids.length
    ? (await all(
        `SELECT q.*, d.name AS discipline, t.title AS topic FROM questions q LEFT JOIN disciplines d ON d.id = q.discipline_id LEFT JOIN topics t ON t.id = q.topic_id
         WHERE q.id IN (${ids.map(() => '?').join(',')})`,
        ...ids
      )).map(hydrate)
    : [];
  const byId = Object.fromEntries(qs.map((q) => [q.id, q]));
  const chosen = finished
    ? Object.fromEntries((await all('SELECT question_id, chosen FROM answers WHERE simulado_id = ?', id)).map((a) => [a.question_id, a.chosen]))
    : JSON.parse(s.config).progress || {};
  const questions = ids.map((qid) => byId[qid]).filter(Boolean).map((q) => {
    const base = { id: q.id, statement: q.statement, discipline: q.discipline, discipline_id: q.discipline_id, topic: q.topic, origin: q.origin, banca: q.banca, ano: q.ano, orgao: q.orgao, source_ref: q.source_ref, chosen: chosen[q.id] ?? null };
    if (!finished) return { ...base, alternatives: q.alternatives.map(({ letter, text }) => ({ letter, text })) };
    return { ...base, alternatives: q.alternatives, correct: q.correct, comment: q.comment };
  });
  return { ...s, config: JSON.parse(s.config), result: s.result ? JSON.parse(s.result) : null, questions };
}

export async function saveProgress(userId, concursoId, id, answers) {
  const s = await get('SELECT config, finished_at FROM simulados WHERE id = ? AND user_id = ? AND concurso_id = ?', id, userId, concursoId);
  if (!s || s.finished_at) return;
  const cfg = JSON.parse(s.config);
  cfg.progress = answers || {};
  await run('UPDATE simulados SET config = ? WHERE id = ?', JSON.stringify(cfg), id);
}

export async function finishSimulado(userId, concursoId, id, answers, timeUsedSec) {
  const s = await get('SELECT * FROM simulados WHERE id = ? AND user_id = ? AND concurso_id = ?', id, userId, concursoId);
  if (!s) throw Object.assign(new Error('Simulado não encontrado'), { status: 404 });
  if (s.finished_at) return JSON.parse(s.result);
  const ids = JSON.parse(s.question_ids);
  const cfg = JSON.parse(s.config);
  const blocos = Array.isArray(cfg.blocos) ? cfg.blocos : null;
  const prova = getConcurso(concursoId).prova;
  const result = await tx(async () => {
    const byDisc = {};
    const byTopic = {};
    let acertos = 0, erros = 0, branco = 0;
    const corretas = new Set();
    const respostas = [];
    for (const qid of ids) {
      const chosen = answers?.[qid] ?? null;
      const q = await get('SELECT q.discipline_id, q.topic_id, d.name AS discipline, t.title AS topic FROM questions q LEFT JOIN disciplines d ON d.id = q.discipline_id LEFT JOIN topics t ON t.id = q.topic_id WHERE q.id = ?', qid);
      if (!q) continue;
      const r = await answerQuestion(userId, concursoId, qid, chosen, { simuladoId: id, addToNotebook: true });
      respostas.push({ topic_id: q.topic_id, correct: chosen != null && !!r.correct });
      const key = q.discipline_id || 0;
      const b = (byDisc[key] ||= { discipline_id: q.discipline_id, discipline: q.discipline || 'Sem disciplina', total: 0, acertos: 0, erros: 0, branco: 0 });
      b.total++;
      if (chosen == null) { branco++; b.branco++; }
      else if (r.correct) { acertos++; b.acertos++; corretas.add(qid); }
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
      nota: acertos,
      notaMax: total,
      pesosAplicados: false,
      tempoSeg: Number(timeUsedSec) || 0,
      porDisciplina: Object.values(byDisc).map((d) => ({ ...d, pct: d.total ? Math.round((d.acertos / d.total) * 100) : 0 })),
      reforco: Object.values(byTopic).sort((a, b) => b.erros - a.erros).slice(0, 10),
      medalha: simuladoMedal(pct),
    };
    if (s.kind === 'nivelamento') {
      res.nivelamento = diagnostico(res.porDisciplina, respostas, await all('SELECT id, name FROM disciplines WHERE concurso_id = ? ORDER BY ordem', concursoId));
    }
    // Simulado completo: critério oficial do edital (escala 0–10 por prova, média ponderada, nota mínima).
    if (blocos) {
      const provas = blocos.map((b) => {
        const acert = b.ids.filter((qid) => corretas.has(qid)).length;
        const nota = b.ids.length ? (prova.escala * acert) / b.ids.length : 0;
        return { nome: b.nome, peso: b.peso, questoes: b.ids.length, questoesEdital: b.questoesEdital, acertos: acert, nota: Math.round(nota * 100) / 100 };
      });
      const somaPesos = provas.reduce((a, p) => a + p.peso, 0) || 1;
      const final = provas.reduce((a, p) => a + p.nota * p.peso, 0) / somaPesos;
      Object.assign(res, {
        nota: Math.round(final * 100) / 100,
        notaMax: prova.escala,
        pesosAplicados: true,
        provas,
        completoConformeEdital: provas.every((p) => p.questoes === p.questoesEdital),
        criterio: { notaMinimaTotal: prova.notaMinima, atingiu: final >= prova.notaMinima, fonte: prova.fonte },
      });
    }
    await run('UPDATE simulados SET finished_at = ?, time_used_sec = ?, result = ? WHERE id = ?', nowLocal(), res.tempoSeg, JSON.stringify(res), id);
    return res;
  });
  await addPoints(userId, concursoId, 'simulado', 20 + result.acertos);
  await logActivity(userId, concursoId, 'simulado');
  await ensureLowPerformanceReviews(userId, concursoId);
  return result;
}

export async function listSimulados(userId, concursoId) {
  return (await all(
    'SELECT id, kind, title, started_at, finished_at, duration_min, time_used_sec, result, json_array_length(question_ids) AS n FROM simulados WHERE user_id = ? AND concurso_id = ? ORDER BY id DESC',
    userId, concursoId
  )).map((s) => ({ ...s, result: s.result ? JSON.parse(s.result) : null }));
}

export async function deleteSimulado(userId, concursoId, id) {
  await run('DELETE FROM simulados WHERE id = ? AND user_id = ? AND concurso_id = ? AND finished_at IS NULL', id, userId, concursoId);
}
