/**
 * API de cada concurso: /api/c/:cid/...
 * Todas as rotas validam o concurso e filtram por usuário + concurso.
 */
import { Router } from 'express';
import { all, get, run, tx } from '../db.js';
import { getConcurso } from '../data/concursos.js';
import { getSettings, saveSettings, getUserName } from '../services/settings.js';
import { today, addDays, nowLocal, rangeDates, diffDays } from '../services/dates.js';
import * as syl from '../services/syllabus.js';
import { parseSyllabus, splitByDisciplines, countNodes } from '../services/syllabusParser.js';
import * as stats from '../services/stats.js';
import { generateSchedule, overdueItems, rescheduleItem } from '../services/planner.js';
import * as Q from '../services/questions.js';
import * as S from '../services/simulados.js';
import * as R from '../services/review.js';
import * as F from '../services/flashcards.js';
import * as G from '../services/gamification.js';
import * as AI from '../services/ai.js';

const r = Router({ mergeParams: true });

// valida concurso
r.use((req, res, next) => {
  const c = getConcurso(req.params.cid);
  if (!c) return res.status(404).json({ error: 'Concurso inexistente' });
  req.concurso = c;
  req.cid = c.id;
  req.uid = req.user.id;
  next();
});

const wrap = (fn) => async (req, res) => {
  try {
    const out = await fn(req, res);
    if (!res.headersSent) res.json(out ?? { ok: true });
  } catch (e) {
    if (!e.status && e.constructor !== Error) console.error(e);
    res.status(e.status || 400).json({ error: e.message || 'Erro' });
  }
};
const fail = (msg, status = 400) => Object.assign(new Error(msg), { status });

function ensureTopic(req, id) {
  const t = get('SELECT * FROM topics WHERE id = ? AND concurso_id = ?', Number(id), req.cid);
  if (!t) throw fail('Conteúdo não encontrado neste concurso', 404);
  return t;
}

function setTopicStatus(uid, topicId, patch) {
  run('INSERT OR IGNORE INTO user_topics (user_id, topic_id) VALUES (?, ?)', uid, topicId);
  const fields = Object.keys(patch);
  if (!fields.length) return;
  run(`UPDATE user_topics SET ${fields.map((f) => `${f} = ?`).join(', ')}, updated_at = ? WHERE user_id = ? AND topic_id = ?`, ...fields.map((f) => patch[f]), nowLocal(), uid, topicId);
}

function logSession(req, { date = today(), minutes, disciplineId = null, topicId = null, source }) {
  if (!minutes || minutes <= 0) return;
  run('INSERT INTO study_sessions (user_id, concurso_id, date, discipline_id, topic_id, minutes, source, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    req.uid, req.cid, date, disciplineId, topicId, Math.round(minutes), source, nowLocal());
}

// ---------------------------------------------------------------- info / config
r.get('/info', wrap((req) => ({
  concurso: req.concurso,
  settings: getSettings(req.uid, req.cid),
  ai: { configured: AI.aiConfigured(), model: AI.AI_MODEL },
  disciplines: syl.disciplinesOf(req.cid),
})));

r.get('/settings', wrap((req) => getSettings(req.uid, req.cid)));
r.put('/settings', wrap((req) => {
  const body = req.body || {};
  if (body.dataProva && !/^\d{4}-\d{2}-\d{2}$/.test(body.dataProva)) throw fail('Data da prova inválida');
  if (body.intervalosRevisao && (!Array.isArray(body.intervalosRevisao) || body.intervalosRevisao.some((n) => !(Number(n) > 0)))) throw fail('Intervalos de revisão inválidos');
  return saveSettings(req.uid, req.cid, body);
}));

// ---------------------------------------------------------------- dashboard
r.get('/dashboard', wrap((req) => {
  const { uid, cid } = req;
  const settings = getSettings(uid, cid);
  const prog = stats.topicProgress(uid, cid);
  const ans = stats.answersSummary(uid, cid);
  const last7 = stats.answersSummary(uid, cid, addDays(today(), -6));
  const minutesTotal = get('SELECT COALESCE(SUM(minutes),0) AS m FROM study_sessions WHERE user_id = ? AND concurso_id = ?', uid, cid).m;
  const week = stats.minutesByDay(uid, cid, addDays(today(), -6), today());
  const discStats = stats.disciplineStats(uid, cid);
  const st = stats.streak(uid, cid);
  const dueReviews = R.dueReviews(uid, cid);
  const todayItems = all(
    `SELECT s.*, d.name AS discipline FROM schedule_items s LEFT JOIN disciplines d ON d.id = s.discipline_id
     WHERE s.user_id = ? AND s.concurso_id = ? AND s.date = ? ORDER BY s.ordem`, uid, cid, today());
  const overdue = overdueItems(uid, cid);

  // Prioridades de hoje: revisões vencidas, assuntos fracos e conteúdos difíceis
  const priorities = [];
  for (const rv of dueReviews.slice(0, 6)) priorities.push({ type: 'revisao', topic_id: rv.topic_id, title: rv.topic, discipline: rv.discipline, reason: rv.due_date < today() ? `Revisão atrasada desde ${rv.due_date}` : `Revisão ${rv.stage}ª etapa (${rv.reason.replace('_', ' ')})` });
  for (const w of stats.weakTopics(uid, cid, 5)) if (w.pct < 70 && !priorities.some((p) => p.topic_id === w.id)) priorities.push({ type: 'desempenho', topic_id: w.id, title: w.title, discipline: w.discipline, reason: `${w.pct}% de acertos em ${w.total} questões` });
  for (const d of all(`SELECT t.id, t.title, dd.name AS discipline FROM user_topics ut JOIN topics t ON t.id = ut.topic_id JOIN disciplines dd ON dd.id = t.discipline_id WHERE ut.user_id = ? AND t.concurso_id = ? AND ut.difficult = 1 AND ut.status != 'concluido' LIMIT 3`, uid, cid))
    if (!priorities.some((p) => p.topic_id === d.id)) priorities.push({ type: 'dificil', topic_id: d.id, title: d.title, discipline: d.discipline, reason: 'Marcado como difícil' });

  return {
    userName: getUserName(uid),
    today: today(),
    dataProva: settings.dataProva,
    diasRestantes: Math.max(0, diffDays(today(), settings.dataProva)),
    certame: (req.concurso.cronograma || []).filter((e) => (e.fim || e.inicio) >= today()).slice(0, 4),
    horasEstudadas: Math.round((minutesTotal / 60) * 10) / 10,
    questoes: ans,
    ultimos7: { ...last7, minutos: week.reduce((s, d) => s + d.minutes, 0), dias: week },
    edital: prog,
    materiasEstudadas: discStats.filter((d) => d.concluidos + d.emAndamento > 0 || d.minutos > 0).length,
    totalMaterias: discStats.length,
    revisoesHoje: dueReviews.length,
    revisoesProximas: R.upcomingReviews(uid, cid, 7).length,
    streak: st,
    consistencia: stats.consistency(uid, cid),
    continuar: stats.lastActivity(uid, cid),
    prioridades: priorities.slice(0, 8),
    hoje: todayItems,
    atrasadas: overdue.length,
    charts: {
      evolucao: stats.accuracyTimeline(uid, cid),
      porDisciplina: discStats,
      horasSemana: stats.hoursByWeek(uid, cid, 8),
    },
    metas: G.goals(uid, cid, settings),
    pontos: G.totalPoints(uid, cid),
    temEdital: prog.total > 0,
    temCronograma: !!get('SELECT 1 FROM schedule_items WHERE user_id = ? AND concurso_id = ? LIMIT 1', uid, cid),
  };
}));

// ---------------------------------------------------------------- edital / disciplinas
r.get('/syllabus', wrap((req) => {
  const { uid, cid } = req;
  const topics = syl.topicsOf(cid);
  const ut = Object.fromEntries(all('SELECT ut.topic_id, ut.status, ut.difficult FROM user_topics ut JOIN topics t ON t.id = ut.topic_id WHERE ut.user_id = ? AND t.concurso_id = ?', uid, cid).map((x) => [x.topic_id, x]));
  const acc = Object.fromEntries(stats.accuracyByTopic(uid, cid).map((x) => [x.id, x]));
  const qcount = Object.fromEntries(all('SELECT topic_id, COUNT(*) AS n FROM questions WHERE concurso_id = ? AND topic_id IS NOT NULL GROUP BY topic_id', cid).map((x) => [x.topic_id, x.n]));
  const parentIds = new Set(topics.map((t) => t.parent_id).filter(Boolean));
  const ds = Object.fromEntries(stats.disciplineStats(uid, cid).map((d) => [d.id, d]));
  return syl.disciplinesOf(cid).map((d) => ({
    ...d,
    stats: ds[d.id],
    topics: topics.filter((t) => t.discipline_id === d.id).map((t) => ({
      ...t,
      leaf: !parentIds.has(t.id),
      status: ut[t.id]?.status || 'nao_iniciado',
      difficult: !!ut[t.id]?.difficult,
      answered: acc[t.id]?.total || 0,
      correct: acc[t.id]?.correct || 0,
      questions: qcount[t.id] || 0,
    })),
  }));
}));

r.post('/syllabus/preview', wrap((req) => {
  const { text, splitCommas, mode } = req.body || {};
  if (!text?.trim()) throw fail('Cole o texto do conteúdo programático');
  if (mode === 'completo') {
    const names = syl.disciplinesOf(req.cid).map((d) => d.name);
    const { sections, missing } = splitByDisciplines(text, names);
    const discs = syl.disciplinesOf(req.cid);
    return {
      missing,
      items: Object.entries(sections).map(([name, body]) => {
        const tree = parseSyllabus(body, { splitCommas });
        return { disciplineId: discs.find((d) => d.name === name).id, discipline: name, tree, count: countNodes(tree) };
      }),
    };
  }
  const tree = parseSyllabus(text, { splitCommas });
  return { tree, count: countNodes(tree) };
}));

r.post('/syllabus/import', wrap((req) => {
  const items = req.body?.items || [];
  if (!items.length) throw fail('Nada para importar');
  let total = 0;
  for (const it of items) total += syl.replaceDisciplineTree(req.cid, Number(it.disciplineId), it.tree || []);
  return { imported: total };
}));

r.get('/syllabus/export', wrap((req) => syl.exportTree(req.cid)));

r.get('/syllabus/oficial', wrap((req) => {
  const data = syl.officialSyllabus(req.cid);
  if (!data) return { fonte: null, disciplinas: [] };
  const count = (ns) => ns.reduce((a, n) => a + 1 + (n.children ? count(n.children) : 0), 0);
  return { fonte: data.fonte, disciplinas: data.disciplinas.map((d) => ({ discipline: d.discipline, count: count(d.topics) })) };
}));

r.post('/syllabus/restore', wrap((req) => {
  const ids = (req.body?.disciplineIds || []).map(Number);
  return { imported: syl.restoreOfficial(req.cid, ids) };
}));

r.post('/topics', wrap((req) => ({ id: syl.addTopic(req.cid, req.body || {}) })));
r.put('/topics/:id', wrap((req) => syl.updateTopic(req.cid, Number(req.params.id), req.body || {})));
r.delete('/topics/:id', wrap((req) => syl.deleteTopic(req.cid, Number(req.params.id))));

r.get('/topics/:id', wrap((req) => {
  const t = ensureTopic(req, req.params.id);
  const { path } = syl.topicPath(t.id);
  const disc = get('SELECT id, name FROM disciplines WHERE id = ?', t.discipline_id);
  const u = get('SELECT * FROM user_topics WHERE user_id = ? AND topic_id = ?', req.uid, t.id) || { status: 'nao_iniciado', notes: '', theory: '', summary: '', examples: '', difficult: 0 };
  const children = all('SELECT id, title, code FROM topics WHERE parent_id = ? ORDER BY ordem', t.id);
  const acc = get(`SELECT COUNT(*) AS total, COALESCE(SUM(a.is_correct),0) AS correct FROM answers a JOIN questions q ON q.id = a.question_id WHERE a.user_id = ? AND q.topic_id = ?`, req.uid, t.id);
  const history = all(`SELECT substr(a.answered_at,1,10) AS date, COUNT(*) AS total, SUM(a.is_correct) AS correct FROM answers a JOIN questions q ON q.id = a.question_id WHERE a.user_id = ? AND q.topic_id = ? GROUP BY date ORDER BY date`, req.uid, t.id);
  const minutes = get('SELECT COALESCE(SUM(minutes),0) AS m FROM study_sessions WHERE user_id = ? AND topic_id = ?', req.uid, t.id).m;
  const qAvail = get('SELECT COUNT(*) AS n FROM questions WHERE topic_id = ?', t.id).n;
  const reviews = all('SELECT id, stage, due_date, done_at, reason FROM reviews WHERE user_id = ? AND topic_id = ? ORDER BY id DESC LIMIT 10', req.uid, t.id);
  const settings = getSettings(req.uid, req.cid);
  G.logActivity(req.uid, req.cid, 'abriu_conteudo', t.id, t.discipline_id);
  return { topic: t, path, discipline: disc, user: u, children, accuracy: acc, dominio: stats.domainLevel(acc.correct, acc.total, settings.minQuestoesDominio), history, minutes, questionsAvailable: qAvail, reviews };
}));

r.put('/topics/:id/user', wrap((req) => {
  const t = ensureTopic(req, req.params.id);
  const allowed = ['status', 'notes', 'theory', 'summary', 'examples', 'difficult'];
  const patch = {};
  for (const k of allowed) if (k in (req.body || {})) patch[k] = k === 'difficult' ? (req.body[k] ? 1 : 0) : req.body[k];
  if (patch.status && !['nao_iniciado', 'em_andamento', 'concluido'].includes(patch.status)) throw fail('Status inválido');
  if (patch.status === 'concluido') patch.studied_at = nowLocal();
  setTopicStatus(req.uid, t.id, patch);
  if (patch.status === 'concluido') R.scheduleReviewCycle(req.uid, req.cid, t.id, 'estudo');
  if (patch.difficult === 1) R.scheduleReviewCycle(req.uid, req.cid, t.id, 'dificil');
  if (patch.status) G.logActivity(req.uid, req.cid, 'status', t.id, t.discipline_id);
}));

r.post('/topics/:id/studied', wrap((req) => {
  const t = ensureTopic(req, req.params.id);
  setTopicStatus(req.uid, t.id, { status: 'concluido', studied_at: nowLocal() });
  logSession(req, { minutes: Number(req.body?.minutes) || 0, disciplineId: t.discipline_id, topicId: t.id, source: 'conteudo' });
  R.scheduleReviewCycle(req.uid, req.cid, t.id, 'estudo');
  G.addPoints(req.uid, req.cid, 'conteudo', 10);
  G.logActivity(req.uid, req.cid, 'estudou', t.id, t.discipline_id);
}));

r.post('/topics/:id/review', wrap((req) => {
  const t = ensureTopic(req, req.params.id);
  return { id: R.scheduleReviewCycle(req.uid, req.cid, t.id, req.body?.reason || 'dificil') };
}));

// ---------------------------------------------------------------- cronograma
r.get('/schedule', wrap((req) => {
  const from = req.query.from || today();
  const to = req.query.to || addDays(from, 6);
  const items = all(
    `SELECT s.*, d.name AS discipline, t.code AS topic_code FROM schedule_items s LEFT JOIN disciplines d ON d.id = s.discipline_id LEFT JOIN topics t ON t.id = s.topic_id
     WHERE s.user_id = ? AND s.concurso_id = ? AND s.date BETWEEN ? AND ? ORDER BY s.date, s.ordem`,
    req.uid, req.cid, from, to
  );
  const settings = getSettings(req.uid, req.cid);
  const due = R.dueReviews(req.uid, req.cid, to);
  return { from, to, items, overdue: overdueItems(req.uid, req.cid).length, dataProva: settings.dataProva, reviewsDue: due.length };
}));

r.post('/schedule/generate', wrap((req) => generateSchedule(req.uid, req.cid)));
// redistribui conteúdos atrasados sem sobrecarregar os próximos dias (regenera a partir de hoje)
r.post('/schedule/redistribute', wrap((req) => generateSchedule(req.uid, req.cid)));
r.get('/schedule/overdue', wrap((req) => overdueItems(req.uid, req.cid)));

r.post('/schedule/items/:id/complete', wrap((req) => {
  const it = get('SELECT * FROM schedule_items WHERE id = ? AND user_id = ? AND concurso_id = ?', Number(req.params.id), req.uid, req.cid);
  if (!it) throw fail('Atividade não encontrada', 404);
  if (it.status === 'concluido') return { ok: true };
  const actual = req.body?.actualMinutes != null && req.body.actualMinutes !== '' ? Number(req.body.actualMinutes) : it.minutes;
  tx(() => {
    run(`UPDATE schedule_items SET status = 'concluido', actual_minutes = ?, completed_at = ? WHERE id = ?`, actual, nowLocal(), it.id);
    logSession(req, { date: it.date > today() ? today() : it.date, minutes: actual, disciplineId: it.discipline_id, topicId: it.topic_id, source: it.kind });
    if (it.topic_id && it.kind === 'estudo') {
      const remaining = get(`SELECT COUNT(*) AS n FROM schedule_items WHERE user_id = ? AND topic_id = ? AND kind = 'estudo' AND status != 'concluido'`, req.uid, it.topic_id).n;
      if (remaining === 0) {
        setTopicStatus(req.uid, it.topic_id, { status: 'concluido', studied_at: nowLocal() });
        R.scheduleReviewCycle(req.uid, req.cid, it.topic_id, 'estudo');
      } else {
        const cur = get('SELECT status FROM user_topics WHERE user_id = ? AND topic_id = ?', req.uid, it.topic_id);
        if (cur?.status !== 'concluido') setTopicStatus(req.uid, it.topic_id, { status: 'em_andamento' });
      }
    }
    G.addPoints(req.uid, req.cid, 'atividade', 5);
    G.logActivity(req.uid, req.cid, 'cronograma', it.topic_id, it.discipline_id);
  });
}));

r.post('/schedule/items/:id/uncomplete', wrap((req) => {
  const it = get('SELECT * FROM schedule_items WHERE id = ? AND user_id = ? AND concurso_id = ?', Number(req.params.id), req.uid, req.cid);
  if (!it || it.status !== 'concluido') return;
  tx(() => {
    run(`UPDATE schedule_items SET status = 'pendente', actual_minutes = NULL, completed_at = NULL WHERE id = ?`, it.id);
    // remove a sessão registrada por esta atividade (a mais recente equivalente)
    const s = get('SELECT id FROM study_sessions WHERE user_id = ? AND concurso_id = ? AND source = ? AND minutes = ? AND COALESCE(topic_id,0) = COALESCE(?,0) ORDER BY id DESC LIMIT 1', req.uid, req.cid, it.kind, it.actual_minutes ?? it.minutes, it.topic_id);
    if (s) run('DELETE FROM study_sessions WHERE id = ?', s.id);
  });
}));

r.post('/schedule/items/:id/reschedule', wrap((req) => ({ date: rescheduleItem(req.uid, req.cid, Number(req.params.id), req.body?.date || null) })));

r.post('/schedule/extra', wrap((req) => {
  const { date = today(), topicId, disciplineId, title, minutes, done } = req.body || {};
  const m = Number(minutes);
  if (!(m > 0)) throw fail('Informe os minutos');
  let discId = disciplineId ? Number(disciplineId) : null;
  let ttl = title;
  if (topicId) {
    const t = ensureTopic(req, topicId);
    discId = t.discipline_id;
    ttl ||= t.title;
  }
  if (discId && !get('SELECT 1 FROM disciplines WHERE id = ? AND concurso_id = ?', discId, req.cid)) throw fail('Disciplina inválida');
  if (!ttl) throw fail('Informe o título ou o conteúdo');
  const maxOrd = get('SELECT COALESCE(MAX(ordem), 0) AS m FROM schedule_items WHERE user_id = ? AND concurso_id = ? AND date = ?', req.uid, req.cid, date).m;
  const out = run(
    `INSERT INTO schedule_items (user_id, concurso_id, date, kind, discipline_id, topic_id, title, activity, minutes, questions, ordem, status, actual_minutes, completed_at)
     VALUES (?, ?, ?, 'extra', ?, ?, ?, 'Estudo extra', ?, 0, ?, ?, ?, ?)`,
    req.uid, req.cid, date, discId, topicId || null, ttl, m, maxOrd + 1, done ? 'concluido' : 'pendente', done ? m : null, done ? nowLocal() : null
  );
  if (done) {
    logSession(req, { date, minutes: m, disciplineId: discId, topicId: topicId || null, source: 'extra' });
    if (topicId) setTopicStatus(req.uid, Number(topicId), { status: 'em_andamento' });
  }
  return { id: Number(out.lastInsertRowid) };
}));

r.delete('/schedule/items/:id', wrap((req) => {
  run(`DELETE FROM schedule_items WHERE id = ? AND user_id = ? AND concurso_id = ? AND kind = 'extra' AND status != 'concluido'`, Number(req.params.id), req.uid, req.cid);
}));

r.post('/sessions', wrap((req) => {
  const { date = today(), minutes, disciplineId, topicId } = req.body || {};
  if (!(Number(minutes) > 0)) throw fail('Informe os minutos estudados');
  if (topicId) ensureTopic(req, topicId);
  logSession(req, { date, minutes: Number(minutes), disciplineId: disciplineId || null, topicId: topicId || null, source: 'manual' });
}));

// ---------------------------------------------------------------- calendário
r.get('/calendar', wrap((req) => {
  const month = req.query.month || today().slice(0, 7);
  const from = `${month}-01`;
  const [yy, mm] = month.split('-').map(Number);
  const nextMonth = mm === 12 ? `${yy + 1}-01-01` : `${yy}-${String(mm + 1).padStart(2, '0')}-01`;
  const to = addDays(nextMonth, -1);
  const settings = getSettings(req.uid, req.cid);
  const sched = all(`SELECT date, kind, status, minutes, title FROM schedule_items WHERE user_id = ? AND concurso_id = ? AND date BETWEEN ? AND ?`, req.uid, req.cid, from, to);
  const sess = Object.fromEntries(all('SELECT date, SUM(minutes) AS m FROM study_sessions WHERE user_id = ? AND concurso_id = ? AND date BETWEEN ? AND ? GROUP BY date', req.uid, req.cid, from, to).map((x) => [x.date, x.m]));
  const revs = all('SELECT due_date AS date, COUNT(*) AS n FROM reviews WHERE user_id = ? AND concurso_id = ? AND done_at IS NULL AND due_date BETWEEN ? AND ? GROUP BY due_date', req.uid, req.cid, from, to);
  const revMap = Object.fromEntries(revs.map((x) => [x.date, x.n]));
  const sims = Object.fromEntries(all(`SELECT substr(finished_at,1,10) AS date, COUNT(*) AS n FROM simulados WHERE user_id = ? AND concurso_id = ? AND finished_at IS NOT NULL AND substr(finished_at,1,10) BETWEEN ? AND ? GROUP BY date`, req.uid, req.cid, from, to).map((x) => [x.date, x.n]));
  const days = rangeDates(from, to).map((d) => {
    const items = sched.filter((s) => s.date === d);
    const important = [];
    if (d === settings.dataProva) important.push('Dia da prova');
    for (const ev of req.concurso.cronograma || []) {
      if (ev.prova && ev.inicio === settings.dataProva) continue;
      if (d === ev.inicio || (ev.fim && d === ev.fim)) important.push(ev.fim && ev.fim !== ev.inicio ? `${ev.evento} (${d === ev.inicio ? 'início' : 'fim'})` : ev.evento);
    }
    for (const f of settings.ferias || []) if (d === f.inicio) important.push('Início das férias');
    for (const f of settings.ferias || []) if (d === f.fim) important.push('Fim das férias');
    return {
      date: d,
      planned: items.filter((i) => i.kind !== 'extra').reduce((s, i) => s + i.minutes, 0),
      studyItems: items.filter((i) => i.kind === 'estudo').length,
      done: items.filter((i) => i.status === 'concluido').length,
      total: items.length,
      simulado: items.some((i) => i.kind === 'simulado'),
      simuladoFeito: sims[d] || 0,
      revisoes: revMap[d] || 0,
      studied: sess[d] || 0,
      semEstudo: settings.diasSemEstudo?.includes(d) || false,
      important,
    };
  });
  return { month, from, to, days, dataProva: settings.dataProva };
}));

// ---------------------------------------------------------------- questões
r.get('/questions', wrap((req) => Q.listQuestions(req.uid, req.cid, req.query)));
r.get('/questions/meta', wrap((req) => ({ bancas: Q.bancas(req.cid), anos: Q.anos(req.cid), total: get('SELECT COUNT(*) AS n FROM questions WHERE concurso_id = ?', req.cid).n })));
r.get('/questions/history', wrap((req) => Q.answerHistory(req.uid, req.cid, Number(req.query.limit) || 200)));
r.get('/questions/:id/full', wrap((req) => {
  // usado apenas para edição: exige que a questão já tenha sido respondida ou criada pelo usuário
  const q = Q.getQuestionFull(req.cid, Number(req.params.id));
  if (!q) throw fail('Questão não encontrada', 404);
  const answered = get('SELECT 1 FROM answers WHERE user_id = ? AND question_id = ?', req.uid, q.id);
  if (!answered && q.created_by !== req.uid) throw fail('Responda a questão para ver o gabarito', 403);
  return q;
}));
r.post('/questions', wrap((req) => ({ id: Q.createQuestion(req.cid, req.uid, req.body || {}) })));
r.put('/questions/:id', wrap((req) => Q.updateQuestion(req.cid, Number(req.params.id), req.body || {})));
r.delete('/questions/:id', wrap((req) => {
  run('DELETE FROM questions WHERE id = ? AND concurso_id = ? AND created_by = ?', Number(req.params.id), req.cid, req.uid);
}));
r.post('/questions/import', wrap((req) => {
  const list = Array.isArray(req.body) ? req.body : req.body?.questions;
  if (!Array.isArray(list)) throw fail('Envie um array JSON de questões');
  return Q.importQuestions(req.cid, req.uid, list);
}));
r.post('/questions/:id/answer', wrap((req) => {
  const { chosen, addToNotebook } = req.body || {};
  if (!chosen) throw fail('Selecione uma alternativa');
  return Q.answerQuestion(req.uid, req.cid, Number(req.params.id), chosen, { addToNotebook });
}));
r.post('/questions/:id/favorite', wrap((req) => ({ favorite: Q.toggleFavorite(req.uid, Number(req.params.id)) })));
r.post('/questions/generate', wrap(async (req) => {
  const { topicId, count = 5, difficulty = 2 } = req.body || {};
  const t = ensureTopic(req, topicId);
  const { path } = syl.topicPath(t.id);
  const disc = get('SELECT name FROM disciplines WHERE id = ?', t.discipline_id).name;
  const qs = await AI.generateQuestions(req.cid, { discipline: disc, topicPath: path.join(' > '), count: Math.min(10, Number(count) || 5), difficulty: Number(difficulty) || 2 });
  const ids = [];
  for (const q of qs) {
    try {
      ids.push(Q.createQuestion(req.cid, req.uid, { ...q, origin: 'autoral_ia', discipline_id: t.discipline_id, topic_id: t.id, source_ref: `Gerada por IA (${AI.AI_MODEL}) em ${today()}` }));
    } catch { /* ignora questão malformada */ }
  }
  return { created: ids.length, ids };
}));

// ---------------------------------------------------------------- caderno de erros
r.get('/notebook', wrap((req) => Q.errorNotebook(req.uid, req.cid, req.query)));
r.post('/notebook/:qid', wrap((req) => {
  if (!get('SELECT 1 FROM questions WHERE id = ? AND concurso_id = ?', Number(req.params.qid), req.cid)) throw fail('Questão inválida', 404);
  Q.addToErrorNotebook(req.uid, req.cid, Number(req.params.qid));
}));
r.put('/notebook/:qid', wrap((req) => { run('UPDATE error_notebook SET notes = ? WHERE user_id = ? AND question_id = ?', String(req.body?.notes || ''), req.uid, Number(req.params.qid)); }));
r.delete('/notebook/:qid', wrap((req) => { run('DELETE FROM error_notebook WHERE user_id = ? AND question_id = ?', req.uid, Number(req.params.qid)); }));

// ---------------------------------------------------------------- simulados
r.get('/simulados', wrap((req) => {
  const upcoming = all(`SELECT date, title, minutes, status FROM schedule_items WHERE user_id = ? AND concurso_id = ? AND kind = 'simulado' AND date >= ? ORDER BY date LIMIT 10`, req.uid, req.cid, today());
  return { items: S.listSimulados(req.uid, req.cid), programados: upcoming, estrutura: req.concurso.prova };
}));
r.post('/simulados', wrap((req) => S.createSimulado(req.uid, req.cid, req.body?.kind || 'personalizado', req.body?.config || {})));
r.get('/simulados/:id', wrap((req) => {
  const s = S.getSimulado(req.uid, req.cid, Number(req.params.id));
  if (!s) throw fail('Simulado não encontrado', 404);
  if (s.finished_at) {
    const prev = all(`SELECT id, title, finished_at, result FROM simulados WHERE user_id = ? AND concurso_id = ? AND finished_at IS NOT NULL AND id != ? ORDER BY finished_at DESC LIMIT 5`, req.uid, req.cid, s.id)
      .map((p) => ({ ...p, result: JSON.parse(p.result) }));
    s.anteriores = prev;
  }
  return s;
}));
r.put('/simulados/:id/progress', wrap((req) => S.saveProgress(req.uid, req.cid, Number(req.params.id), req.body?.answers)));
r.post('/simulados/:id/finish', wrap((req) => S.finishSimulado(req.uid, req.cid, Number(req.params.id), req.body?.answers || {}, req.body?.timeUsedSec)));
r.delete('/simulados/:id', wrap((req) => S.deleteSimulado(req.uid, req.cid, Number(req.params.id))));

// ---------------------------------------------------------------- revisões
r.get('/reviews', wrap((req) => ({ due: R.dueReviews(req.uid, req.cid), upcoming: R.upcomingReviews(req.uid, req.cid, 30), intervalos: getSettings(req.uid, req.cid).intervalosRevisao })));
r.post('/reviews/:id/complete', wrap((req) => {
  const rv = get('SELECT * FROM reviews WHERE id = ? AND user_id = ? AND concurso_id = ?', Number(req.params.id), req.uid, req.cid);
  if (!rv) throw fail('Revisão não encontrada', 404);
  const next = R.completeReview(req.uid, req.cid, rv.id, req.body?.result || 'ok');
  const t = get('SELECT discipline_id FROM topics WHERE id = ?', rv.topic_id);
  logSession(req, { minutes: Number(req.body?.minutes) || 0, disciplineId: t?.discipline_id, topicId: rv.topic_id, source: 'revisao' });
  G.addPoints(req.uid, req.cid, 'revisao', 5);
  G.logActivity(req.uid, req.cid, 'revisao', rv.topic_id, t?.discipline_id);
  return { next };
}));

// ---------------------------------------------------------------- flashcards
r.get('/flashcards', wrap((req) => F.listFlashcards(req.uid, req.cid, req.query)));
r.post('/flashcards', wrap((req) => ({ id: F.createFlashcard(req.uid, req.cid, req.body || {}) })));
r.put('/flashcards/:id', wrap((req) => F.updateFlashcard(req.uid, req.cid, Number(req.params.id), req.body || {})));
r.delete('/flashcards/:id', wrap((req) => F.deleteFlashcard(req.uid, req.cid, Number(req.params.id))));
r.post('/flashcards/:id/rate', wrap((req) => {
  const out = F.rateFlashcard(req.uid, req.cid, Number(req.params.id), req.body?.rating);
  G.addPoints(req.uid, req.cid, 'flashcard', 1);
  return out;
}));
r.post('/flashcards/generate', wrap(async (req) => {
  const t = ensureTopic(req, req.body?.topicId);
  const { path } = syl.topicPath(t.id);
  const disc = get('SELECT name FROM disciplines WHERE id = ?', t.discipline_id).name;
  const cards = await AI.generateFlashcards(req.cid, { discipline: disc, topicPath: path.join(' > '), count: Math.min(20, Number(req.body?.count) || 8) });
  let n = 0;
  for (const c of cards) { F.createFlashcard(req.uid, req.cid, { ...c, topic_id: t.id, origin: 'ia' }); n++; }
  return { created: n };
}));

// ---------------------------------------------------------------- assistente IA
function learnerContext(req) {
  const ds = stats.disciplineStats(req.uid, req.cid);
  const weak = stats.weakTopics(req.uid, req.cid, 8);
  const lines = ds.map((d) => `- ${d.name}: ${d.pctConclusao}% do conteúdo concluído; ${d.questoes} questões${d.pctAcertos != null ? `, ${d.pctAcertos}% de acertos` : ''}`);
  if (weak.length) lines.push('Assuntos com mais erros: ' + weak.map((w) => `${w.title} (${w.discipline}, ${w.pct}% em ${w.total})`).join('; '));
  const pend = stats.topicProgress(req.uid, req.cid);
  lines.push(`Edital: ${pend.concluido}/${pend.total} subtópicos concluídos.`);
  return lines.join('\n');
}

r.get('/ai/messages', wrap((req) => all('SELECT id, role, content, created_at FROM ai_messages WHERE user_id = ? AND concurso_id = ? ORDER BY id DESC LIMIT 60', req.uid, req.cid).reverse()));
r.delete('/ai/messages', wrap((req) => { run('DELETE FROM ai_messages WHERE user_id = ? AND concurso_id = ?', req.uid, req.cid); }));
r.post('/ai/chat', wrap(async (req) => {
  const msg = String(req.body?.message || '').trim();
  if (!msg) throw fail('Escreva sua pergunta');
  const hist = all('SELECT role, content FROM ai_messages WHERE user_id = ? AND concurso_id = ? ORDER BY id DESC LIMIT 20', req.uid, req.cid).reverse();
  // garante alternância começando por 'user'
  while (hist.length && hist[0].role !== 'user') hist.shift();
  const answer = await AI.chat(req.cid, [...hist, { role: 'user', content: msg }], learnerContext(req));
  run('INSERT INTO ai_messages (user_id, concurso_id, role, content, created_at) VALUES (?, ?, ?, ?, ?)', req.uid, req.cid, 'user', msg, nowLocal());
  run('INSERT INTO ai_messages (user_id, concurso_id, role, content, created_at) VALUES (?, ?, ?, ?, ?)', req.uid, req.cid, 'assistant', answer, nowLocal());
  return { answer };
}));

const AI_ACTIONS = {
  explicar: (p) => `Explique de forma didática e completa o assunto "${p}", com conceitos, detalhes cobrados em prova e pegadinhas comuns da banca.`,
  resumir: (p) => `Faça um resumo esquematizado e objetivo do assunto "${p}", ideal para revisão rápida antes da prova.`,
  mapa_mental: (p) => `Crie um mapa mental em formato de lista hierárquica (Markdown, com indentação) para o assunto "${p}".`,
  exemplos: (p) => `Apresente exemplos práticos e situações reais (preferencialmente do contexto bancário/tecnológico do cargo) que ilustrem o assunto "${p}".`,
  comparar: (p, extra) => `Compare de forma clara, em tabela quando possível, os conceitos semelhantes: ${extra || p}. Destaque diferenças que costumam ser cobradas em prova.`,
};

r.post('/ai/tool', wrap(async (req) => {
  const { action, topicId, extra, questionId } = req.body || {};
  let prompt;
  if (action === 'explicar_questao') {
    const q = Q.getQuestionFull(req.cid, Number(questionId));
    if (!q) throw fail('Questão não encontrada', 404);
    const last = get('SELECT chosen FROM answers WHERE user_id = ? AND question_id = ? ORDER BY id DESC LIMIT 1', req.uid, q.id);
    prompt = `Explique detalhadamente a resolução desta questão${q.origin === 'oficial' ? ` (${q.banca} ${q.ano})` : ' (questão autoral)'}.
Enunciado: ${q.statement}
Alternativas:
${q.alternatives.map((a) => `${a.letter}) ${a.text}`).join('\n')}
Gabarito: ${q.correct}${last?.chosen ? `\nO candidato marcou: ${last.chosen}. Explique por que essa escolha está ${last.chosen === q.correct ? 'correta' : 'errada'} e qual raciocínio leva ao gabarito.` : ''}`;
  } else if (action === 'lacunas' || action === 'recomendar') {
    prompt = action === 'lacunas'
      ? 'Com base nos meus dados de desempenho (no contexto), identifique minhas principais lacunas de conhecimento e explique o porquê de cada uma.'
      : 'Com base nos meus dados de desempenho (no contexto), recomende quais conteúdos devo reforçar nesta semana, em ordem de prioridade, com sugestão de tempo e tipo de atividade.';
    return { text: await AI.chat(req.cid, [{ role: 'user', content: prompt }], learnerContext(req)) };
  } else {
    const fn = AI_ACTIONS[action];
    if (!fn) throw fail('Ação inválida');
    let p = extra || '';
    if (topicId) {
      const t = ensureTopic(req, topicId);
      const disc = get('SELECT name FROM disciplines WHERE id = ?', t.discipline_id).name;
      p = `${disc} > ${syl.topicPath(t.id).path.join(' > ')}`;
    }
    if (!p) throw fail('Selecione um conteúdo ou descreva o tema');
    prompt = fn(p, extra);
  }
  return { text: await AI.ask(req.cid, prompt) };
}));

// ---------------------------------------------------------------- relatórios
r.get('/reports', wrap((req) => {
  const { uid, cid } = req;
  const settings = getSettings(uid, cid);
  const prog = stats.topicProgress(uid, cid);
  const days = stats.minutesByDay(uid, cid, addDays(today(), -29), today());
  const sims = stats.simuladoHistory(uid, cid);
  const st = stats.streak(uid, cid);
  return {
    porDia: days,
    porSemana: stats.hoursByWeek(uid, cid, 12),
    porMes: stats.hoursByMonth(uid, cid),
    questoes: stats.answersSummary(uid, cid),
    evolucaoSemanal: stats.accuracyTimeline(uid, cid, 12),
    evolucaoDiaria: stats.accuracyDaily(uid, cid, 60),
    evolucaoMensal: all(`SELECT substr(answered_at,1,7) AS month, COUNT(*) AS total, SUM(is_correct) AS correct FROM answers WHERE user_id = ? AND concurso_id = ? GROUP BY month ORDER BY month`, uid, cid).map((m) => ({ ...m, pct: Math.round((m.correct / m.total) * 100) })),
    disciplinas: stats.disciplineStats(uid, cid),
    edital: prog,
    maisErros: stats.weakTopics(uid, cid, 15),
    dominioTopicos: all(
      `SELECT t.id, t.title, d.name AS discipline, COUNT(*) AS total, SUM(a.is_correct) AS correct FROM answers a JOIN questions q ON q.id = a.question_id JOIN topics t ON t.id = q.topic_id JOIN disciplines d ON d.id = t.discipline_id
       WHERE a.user_id = ? AND a.concurso_id = ? GROUP BY t.id ORDER BY d.ordem, t.ordem`, uid, cid
    ).map((x) => ({ ...x, pct: Math.round((x.correct / x.total) * 100), dominio: stats.domainLevel(x.correct, x.total, settings.minQuestoesDominio) })),
    simulados: sims.map((s) => ({ id: s.id, title: s.title, date: s.finished_at, pct: s.result.pct, acertos: s.result.acertos, total: s.result.total, nota: s.result.nota, medalha: s.result.medalha })),
    streak: st,
    consistencia: stats.consistency(uid, cid),
    conquistas: G.achievements(uid, cid, { topicsDone: prog.concluido, editalPct: prog.pct, bestStreak: st.best }),
    pontos: G.totalPoints(uid, cid),
    minQuestoesDominio: settings.minQuestoesDominio,
  };
}));

// ---------------------------------------------------------------- exportação
r.get('/export', wrap((req, res) => {
  const { uid, cid } = req;
  const data = {
    exportadoEm: nowLocal(),
    concurso: req.concurso.nomeCompleto,
    configuracoes: getSettings(uid, cid),
    edital: syl.exportTree(cid),
    progresso: all('SELECT ut.*, t.title FROM user_topics ut JOIN topics t ON t.id = ut.topic_id WHERE ut.user_id = ? AND t.concurso_id = ?', uid, cid),
    cronograma: all('SELECT * FROM schedule_items WHERE user_id = ? AND concurso_id = ? ORDER BY date, ordem', uid, cid),
    sessoesEstudo: all('SELECT * FROM study_sessions WHERE user_id = ? AND concurso_id = ? ORDER BY date', uid, cid),
    respostas: Q.answerHistory(uid, cid, 100000),
    cadernoErros: Q.errorNotebook(uid, cid).items,
    simulados: S.listSimulados(uid, cid),
    revisoes: all('SELECT * FROM reviews WHERE user_id = ? AND concurso_id = ?', uid, cid),
    flashcards: F.listFlashcards(uid, cid),
    questoesCadastradas: all('SELECT * FROM questions WHERE concurso_id = ? AND created_by = ?', cid, uid).map(Q.hydrate),
    relatorio: stats.disciplineStats(uid, cid),
  };
  res.setHeader('Content-Disposition', `attachment; filename="banestes-${cid}-${today()}.json"`);
  res.json(data);
}));

r.get('/export/csv', wrap((req, res) => {
  const type = req.query.type || 'desempenho';
  let rows;
  if (type === 'sessoes') rows = all('SELECT s.date AS data, d.name AS disciplina, t.title AS conteudo, s.minutes AS minutos, s.source AS origem FROM study_sessions s LEFT JOIN disciplines d ON d.id = s.discipline_id LEFT JOIN topics t ON t.id = s.topic_id WHERE s.user_id = ? AND s.concurso_id = ? ORDER BY s.date', req.uid, req.cid);
  else if (type === 'respostas') rows = Q.answerHistory(req.uid, req.cid, 100000).map((a) => ({ data: a.answered_at, disciplina: a.discipline, assunto: a.topic, resposta: a.chosen, gabarito: a.correct, acertou: a.is_correct ? 'sim' : 'não', origem: a.origin, banca: a.banca, ano: a.ano }));
  else rows = stats.disciplineStats(req.uid, req.cid).map((d) => ({ disciplina: d.name, subtopicos: d.topics, concluidos: d.concluidos, conclusao_pct: d.pctConclusao, questoes: d.questoes, acertos: d.acertos, acertos_pct: d.pctAcertos ?? '', dominio: d.dominio.label, minutos_estudados: d.minutos }));
  const cols = rows.length ? Object.keys(rows[0]) : ['sem_dados'];
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const csv = '﻿' + [cols.join(';'), ...rows.map((row) => cols.map((c) => esc(row[c])).join(';'))].join('\n');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="banestes-${req.cid}-${type}-${today()}.csv"`);
  res.send(csv);
}));

export default r;
