/**
 * API de cada concurso: /api/c/:cid/...
 * Todas as rotas validam o concurso e filtram por usuário + concurso.
 */
import { Router } from 'express';
import { all, get, run, tx, batch } from '../db.js';
import { getConcurso } from '../data/concursos.js';
import { getSettings, saveSettings, getUserName } from '../services/settings.js';
import { today, addDays, nowLocal, rangeDates, diffDays } from '../services/dates.js';
import * as syl from '../services/syllabus.js';
import { parseSyllabus, splitByDisciplines, countNodes } from '../services/syllabusParser.js';
import * as stats from '../services/stats.js';
import { generateSchedule, overdueItems, rescheduleItem } from '../services/planner.js';
import * as Q from '../services/questions.js';
import * as S from '../services/simulados.js';
import * as N from '../services/nivelamento.js';
import * as E from '../data/elite/index.js';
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

async function ensureTopic(req, id) {
  const t = await get('SELECT * FROM topics WHERE id = ? AND concurso_id = ?', Number(id), req.cid);
  if (!t) throw fail('Conteúdo não encontrado neste concurso', 404);
  return t;
}

async function setTopicStatus(uid, topicId, patch) {
  await run('INSERT OR IGNORE INTO user_topics (user_id, topic_id) VALUES (?, ?)', uid, topicId);
  const fields = Object.keys(patch);
  if (!fields.length) return;
  await run(`UPDATE user_topics SET ${fields.map((f) => `${f} = ?`).join(', ')}, updated_at = ? WHERE user_id = ? AND topic_id = ?`, ...fields.map((f) => patch[f]), nowLocal(), uid, topicId);
}

async function logSession(req, { date = today(), minutes, disciplineId = null, topicId = null, source }) {
  if (!minutes || minutes <= 0) return;
  await run('INSERT INTO study_sessions (user_id, concurso_id, date, discipline_id, topic_id, minutes, source, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    req.uid, req.cid, date, disciplineId, topicId, Math.round(minutes), source, nowLocal());
}

// ---------------------------------------------------------------- info / config
r.get('/info', wrap(async (req) => ({
  concurso: req.concurso,
  settings: await getSettings(req.uid, req.cid),
  ai: { configured: AI.aiConfigured(), model: AI.AI_MODEL },
  disciplines: await syl.disciplinesOf(req.cid),
  apostila: E.temElite(req.cid),
})));

r.get('/settings', wrap(async (req) => await getSettings(req.uid, req.cid)));
r.put('/settings', wrap(async (req) => {
  const body = req.body || {};
  if (body.dataProva && !/^\d{4}-\d{2}-\d{2}$/.test(body.dataProva)) throw fail('Data da prova inválida');
  if (body.modoCronograma && !['padrao', 'nivelamento'].includes(body.modoCronograma)) throw fail('Tipo de cronograma inválido');
  if (body.intervalosRevisao && (!Array.isArray(body.intervalosRevisao) || body.intervalosRevisao.some((n) => !(Number(n) > 0)))) throw fail('Intervalos de revisão inválidos');
  return await saveSettings(req.uid, req.cid, body);
}));

// ---------------------------------------------------------------- dashboard
r.get('/dashboard', wrap(async (req) => {
  const { uid, cid } = req;
  const settings = await getSettings(uid, cid);
  const prog = await stats.topicProgress(uid, cid);
  const ans = await stats.answersSummary(uid, cid);
  const last7 = await stats.answersSummary(uid, cid, addDays(today(), -6));
  const minutesTotal = (await get('SELECT COALESCE(SUM(minutes),0) AS m FROM study_sessions WHERE user_id = ? AND concurso_id = ?', uid, cid)).m;
  const week = await stats.minutesByDay(uid, cid, addDays(today(), -6), today());
  const discStats = await stats.disciplineStats(uid, cid);
  const st = await stats.streak(uid, cid);
  const dueReviews = await R.dueReviews(uid, cid);
  const todayItems = await all(
    `SELECT s.*, d.name AS discipline FROM schedule_items s LEFT JOIN disciplines d ON d.id = s.discipline_id
     WHERE s.user_id = ? AND s.concurso_id = ? AND s.date = ? ORDER BY s.ordem`, uid, cid, today());
  const overdue = await overdueItems(uid, cid);

  // Prioridades de hoje: revisões vencidas, assuntos fracos e conteúdos difíceis
  const priorities = [];
  for (const rv of dueReviews.slice(0, 6)) priorities.push({ type: 'revisao', topic_id: rv.topic_id, title: rv.topic, discipline: rv.discipline, reason: rv.due_date < today() ? `Revisão atrasada desde ${rv.due_date}` : `Revisão ${rv.stage}ª etapa (${rv.reason.replace('_', ' ')})` });
  for (const w of await stats.weakTopics(uid, cid, 5)) if (w.pct < 70 && !priorities.some((p) => p.topic_id === w.id)) priorities.push({ type: 'desempenho', topic_id: w.id, title: w.title, discipline: w.discipline, reason: `${w.pct}% de acertos em ${w.total} questões` });
  for (const d of await all(`SELECT t.id, t.title, dd.name AS discipline FROM user_topics ut JOIN topics t ON t.id = ut.topic_id JOIN disciplines dd ON dd.id = t.discipline_id WHERE ut.user_id = ? AND t.concurso_id = ? AND ut.difficult = 1 AND ut.status != 'concluido' LIMIT 3`, uid, cid))
    if (!priorities.some((p) => p.topic_id === d.id)) priorities.push({ type: 'dificil', topic_id: d.id, title: d.title, discipline: d.discipline, reason: 'Marcado como difícil' });

  return {
    userName: await getUserName(uid),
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
    revisoesProximas: (await R.upcomingReviews(uid, cid, 7)).length,
    streak: st,
    consistencia: await stats.consistency(uid, cid),
    continuar: await stats.lastActivity(uid, cid),
    prioridades: priorities.slice(0, 8),
    hoje: todayItems,
    atrasadas: overdue.length,
    charts: {
      evolucao: await stats.accuracyTimeline(uid, cid),
      porDisciplina: discStats,
      horasSemana: await stats.hoursByWeek(uid, cid, 8),
    },
    metas: await G.goals(uid, cid, settings),
    pontos: await G.totalPoints(uid, cid),
    temEdital: prog.total > 0,
    temCronograma: !!await get('SELECT 1 FROM schedule_items WHERE user_id = ? AND concurso_id = ? LIMIT 1', uid, cid),
  };
}));

// ---------------------------------------------------------------- edital / disciplinas
r.get('/syllabus', wrap(async (req) => {
  const { uid, cid } = req;
  const topics = await syl.topicsOf(cid);
  const ut = Object.fromEntries((await all('SELECT ut.topic_id, ut.status, ut.difficult FROM user_topics ut JOIN topics t ON t.id = ut.topic_id WHERE ut.user_id = ? AND t.concurso_id = ?', uid, cid)).map((x) => [x.topic_id, x]));
  const acc = Object.fromEntries((await stats.accuracyByTopic(uid, cid)).map((x) => [x.id, x]));
  const qcount = Object.fromEntries((await all("SELECT topic_id, COUNT(*) AS n FROM questions WHERE concurso_id = ? AND topic_id IS NOT NULL AND COALESCE(source_ref, '') NOT LIKE 'Elite Concurso · Simulado %' GROUP BY topic_id", cid)).map((x) => [x.topic_id, x.n]));
  const parentIds = new Set(topics.map((t) => t.parent_id).filter(Boolean));
  const ds = Object.fromEntries((await stats.disciplineStats(uid, cid)).map((d) => [d.id, d]));
  return (await syl.disciplinesOf(cid)).map((d) => ({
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

r.post('/syllabus/preview', wrap(async (req) => {
  const { text, splitCommas, mode } = req.body || {};
  if (!text?.trim()) throw fail('Cole o texto do conteúdo programático');
  if (mode === 'completo') {
    const names = (await syl.disciplinesOf(req.cid)).map((d) => d.name);
    const { sections, missing } = splitByDisciplines(text, names);
    const discs = await syl.disciplinesOf(req.cid);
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

r.post('/syllabus/import', wrap(async (req) => {
  const items = req.body?.items || [];
  if (!items.length) throw fail('Nada para importar');
  let total = 0;
  for (const it of items) total += await syl.replaceDisciplineTree(req.cid, Number(it.disciplineId), it.tree || []);
  return { imported: total };
}));

r.get('/syllabus/export', wrap(async (req) => await syl.exportTree(req.cid)));

r.get('/syllabus/oficial', wrap(async (req) => {
  const data = await syl.officialSyllabus(req.cid);
  if (!data) return { fonte: null, disciplinas: [] };
  const count = (ns) => ns.reduce((a, n) => a + 1 + (n.children ? count(n.children) : 0), 0);
  return { fonte: data.fonte, disciplinas: data.disciplinas.map((d) => ({ discipline: d.discipline, count: count(d.topics) })) };
}));

r.post('/syllabus/restore', wrap(async (req) => {
  const ids = (req.body?.disciplineIds || []).map(Number);
  return { imported: await syl.restoreOfficial(req.cid, ids) };
}));

r.post('/topics', wrap(async (req) => ({ id: await syl.addTopic(req.cid, req.body || {}) })));
r.put('/topics/:id', wrap(async (req) => await syl.updateTopic(req.cid, Number(req.params.id), req.body || {})));
r.delete('/topics/:id', wrap(async (req) => await syl.deleteTopic(req.cid, Number(req.params.id))));

r.get('/topics/:id', wrap(async (req) => {
  const t = await ensureTopic(req, req.params.id);
  const { path } = await syl.topicPath(t.id);
  const disc = await get('SELECT id, name FROM disciplines WHERE id = ?', t.discipline_id);
  const u = await get('SELECT * FROM user_topics WHERE user_id = ? AND topic_id = ?', req.uid, t.id) || { status: 'nao_iniciado', notes: '', theory: '', summary: '', examples: '', difficult: 0 };
  const children = await all('SELECT id, title, code FROM topics WHERE parent_id = ? ORDER BY ordem', t.id);
  const acc = await get(`SELECT COUNT(*) AS total, COALESCE(SUM(a.is_correct),0) AS correct FROM answers a JOIN questions q ON q.id = a.question_id WHERE a.user_id = ? AND q.topic_id = ?`, req.uid, t.id);
  const history = await all(`SELECT substr(a.answered_at,1,10) AS date, COUNT(*) AS total, SUM(a.is_correct) AS correct FROM answers a JOIN questions q ON q.id = a.question_id WHERE a.user_id = ? AND q.topic_id = ? GROUP BY date ORDER BY date`, req.uid, t.id);
  const minutes = (await get('SELECT COALESCE(SUM(minutes),0) AS m FROM study_sessions WHERE user_id = ? AND topic_id = ?', req.uid, t.id)).m;
  const qAvail = (await get("SELECT COUNT(*) AS n FROM questions WHERE topic_id = ? AND COALESCE(source_ref, '') NOT LIKE 'Elite Concurso · Simulado %'", t.id)).n;
  const reviews = await all('SELECT id, stage, due_date, done_at, reason FROM reviews WHERE user_id = ? AND topic_id = ? ORDER BY id DESC LIMIT 10', req.uid, t.id);
  const settings = await getSettings(req.uid, req.cid);
  await G.logActivity(req.uid, req.cid, 'abriu_conteudo', t.id, t.discipline_id);
  const apostila = E.secoesDoTopico(req.cid, disc?.name, t.title);
  return { apostila, topic: t, path, discipline: disc, user: u, children, accuracy: acc, dominio: stats.domainLevel(acc.correct, acc.total, settings.minQuestoesDominio), history, minutes, questionsAvailable: qAvail, reviews };
}));

r.put('/topics/:id/user', wrap(async (req) => {
  const t = await ensureTopic(req, req.params.id);
  const allowed = ['status', 'notes', 'theory', 'summary', 'examples', 'difficult'];
  const patch = {};
  for (const k of allowed) if (k in (req.body || {})) patch[k] = k === 'difficult' ? (req.body[k] ? 1 : 0) : req.body[k];
  if (patch.status && !['nao_iniciado', 'em_andamento', 'concluido'].includes(patch.status)) throw fail('Status inválido');
  if (patch.status === 'concluido') patch.studied_at = nowLocal();
  await setTopicStatus(req.uid, t.id, patch);
  if (patch.status === 'concluido') await R.scheduleReviewCycle(req.uid, req.cid, t.id, 'estudo');
  if (patch.difficult === 1) await R.scheduleReviewCycle(req.uid, req.cid, t.id, 'dificil');
  if (patch.status) await G.logActivity(req.uid, req.cid, 'status', t.id, t.discipline_id);
}));

r.post('/topics/:id/studied', wrap(async (req) => {
  const t = await ensureTopic(req, req.params.id);
  await setTopicStatus(req.uid, t.id, { status: 'concluido', studied_at: nowLocal() });
  await logSession(req, { minutes: Number(req.body?.minutes) || 0, disciplineId: t.discipline_id, topicId: t.id, source: 'conteudo' });
  await R.scheduleReviewCycle(req.uid, req.cid, t.id, 'estudo');
  await G.addPoints(req.uid, req.cid, 'conteudo', 10);
  await G.logActivity(req.uid, req.cid, 'estudou', t.id, t.discipline_id);
}));

r.post('/topics/:id/review', wrap(async (req) => {
  const t = await ensureTopic(req, req.params.id);
  return { id: await R.scheduleReviewCycle(req.uid, req.cid, t.id, req.body?.reason || 'dificil') };
}));

// ---------------------------------------------------------------- cronograma
r.get('/schedule', wrap(async (req) => {
  const from = req.query.from || today();
  const to = req.query.to || addDays(from, 6);
  const items = await all(
    `SELECT s.*, d.name AS discipline, t.code AS topic_code FROM schedule_items s LEFT JOIN disciplines d ON d.id = s.discipline_id LEFT JOIN topics t ON t.id = s.topic_id
     WHERE s.user_id = ? AND s.concurso_id = ? AND s.date BETWEEN ? AND ? ORDER BY s.date, s.ordem`,
    req.uid, req.cid, from, to
  );
  const settings = await getSettings(req.uid, req.cid);
  const due = await R.dueReviews(req.uid, req.cid, to);
  return { from, to, items, overdue: (await overdueItems(req.uid, req.cid)).length, dataProva: settings.dataProva, reviewsDue: due.length };
}));

r.post('/schedule/generate', wrap(async (req) => await generateSchedule(req.uid, req.cid)));
// redistribui conteúdos atrasados sem sobrecarregar os próximos dias (regenera a partir de hoje)
r.post('/schedule/redistribute', wrap(async (req) => await generateSchedule(req.uid, req.cid)));
r.get('/schedule/overdue', wrap(async (req) => await overdueItems(req.uid, req.cid)));

r.post('/schedule/items/:id/complete', wrap(async (req) => {
  const it = await get('SELECT * FROM schedule_items WHERE id = ? AND user_id = ? AND concurso_id = ?', Number(req.params.id), req.uid, req.cid);
  if (!it) throw fail('Atividade não encontrada', 404);
  if (it.status === 'concluido') return { ok: true };
  const actual = req.body?.actualMinutes != null && req.body.actualMinutes !== '' ? Number(req.body.actualMinutes) : it.minutes;
  await tx(async () => {
    await run(`UPDATE schedule_items SET status = 'concluido', actual_minutes = ?, completed_at = ? WHERE id = ?`, actual, nowLocal(), it.id);
    await logSession(req, { date: it.date > today() ? today() : it.date, minutes: actual, disciplineId: it.discipline_id, topicId: it.topic_id, source: it.kind });
    if (it.topic_id && it.kind === 'estudo') {
      const remaining = (await get(`SELECT COUNT(*) AS n FROM schedule_items WHERE user_id = ? AND topic_id = ? AND kind = 'estudo' AND status != 'concluido'`, req.uid, it.topic_id)).n;
      if (remaining === 0) {
        await setTopicStatus(req.uid, it.topic_id, { status: 'concluido', studied_at: nowLocal() });
        await R.scheduleReviewCycle(req.uid, req.cid, it.topic_id, 'estudo');
      } else {
        const cur = await get('SELECT status FROM user_topics WHERE user_id = ? AND topic_id = ?', req.uid, it.topic_id);
        if (cur?.status !== 'concluido') await setTopicStatus(req.uid, it.topic_id, { status: 'em_andamento' });
      }
    }
    await G.addPoints(req.uid, req.cid, 'atividade', 5);
    await G.logActivity(req.uid, req.cid, 'cronograma', it.topic_id, it.discipline_id);
  });
}));

r.post('/schedule/items/:id/uncomplete', wrap(async (req) => {
  const it = await get('SELECT * FROM schedule_items WHERE id = ? AND user_id = ? AND concurso_id = ?', Number(req.params.id), req.uid, req.cid);
  if (!it || it.status !== 'concluido') return;
  await tx(async () => {
    await run(`UPDATE schedule_items SET status = 'pendente', actual_minutes = NULL, completed_at = NULL WHERE id = ?`, it.id);
    // remove a sessão registrada por esta atividade (a mais recente equivalente)
    const s = await get('SELECT id FROM study_sessions WHERE user_id = ? AND concurso_id = ? AND source = ? AND minutes = ? AND COALESCE(topic_id,0) = COALESCE(?,0) ORDER BY id DESC LIMIT 1', req.uid, req.cid, it.kind, it.actual_minutes ?? it.minutes, it.topic_id);
    if (s) await run('DELETE FROM study_sessions WHERE id = ?', s.id);
  });
}));

r.post('/schedule/items/:id/reschedule', wrap(async (req) => ({ date: await rescheduleItem(req.uid, req.cid, Number(req.params.id), req.body?.date || null) })));

r.post('/schedule/extra', wrap(async (req) => {
  const { date = today(), topicId, disciplineId, title, minutes, done } = req.body || {};
  const m = Number(minutes);
  if (!(m > 0)) throw fail('Informe os minutos');
  let discId = disciplineId ? Number(disciplineId) : null;
  let ttl = title;
  if (topicId) {
    const t = await ensureTopic(req, topicId);
    discId = t.discipline_id;
    ttl ||= t.title;
  }
  if (discId && !await get('SELECT 1 FROM disciplines WHERE id = ? AND concurso_id = ?', discId, req.cid)) throw fail('Disciplina inválida');
  if (!ttl) throw fail('Informe o título ou o conteúdo');
  const maxOrd = (await get('SELECT COALESCE(MAX(ordem), 0) AS m FROM schedule_items WHERE user_id = ? AND concurso_id = ? AND date = ?', req.uid, req.cid, date)).m;
  const out = await run(
    `INSERT INTO schedule_items (user_id, concurso_id, date, kind, discipline_id, topic_id, title, activity, minutes, questions, ordem, status, actual_minutes, completed_at)
     VALUES (?, ?, ?, 'extra', ?, ?, ?, 'Estudo extra', ?, 0, ?, ?, ?, ?)`,
    req.uid, req.cid, date, discId, topicId || null, ttl, m, maxOrd + 1, done ? 'concluido' : 'pendente', done ? m : null, done ? nowLocal() : null
  );
  if (done) {
    await logSession(req, { date, minutes: m, disciplineId: discId, topicId: topicId || null, source: 'extra' });
    if (topicId) await setTopicStatus(req.uid, Number(topicId), { status: 'em_andamento' });
  }
  return { id: Number(out.lastInsertRowid) };
}));

r.delete('/schedule/items/:id', wrap(async (req) => {
  await run(`DELETE FROM schedule_items WHERE id = ? AND user_id = ? AND concurso_id = ? AND kind = 'extra' AND status != 'concluido'`, Number(req.params.id), req.uid, req.cid);
}));

r.post('/sessions', wrap(async (req) => {
  const { date = today(), minutes, disciplineId, topicId } = req.body || {};
  if (!(Number(minutes) > 0)) throw fail('Informe os minutos estudados');
  if (topicId) await ensureTopic(req, topicId);
  await logSession(req, { date, minutes: Number(minutes), disciplineId: disciplineId || null, topicId: topicId || null, source: 'manual' });
}));

// ---------------------------------------------------------------- calendário
r.get('/calendar', wrap(async (req) => {
  const month = req.query.month || today().slice(0, 7);
  const from = `${month}-01`;
  const [yy, mm] = month.split('-').map(Number);
  const nextMonth = mm === 12 ? `${yy + 1}-01-01` : `${yy}-${String(mm + 1).padStart(2, '0')}-01`;
  const to = addDays(nextMonth, -1);
  const settings = await getSettings(req.uid, req.cid);
  const sched = await all(`SELECT date, kind, status, minutes, title FROM schedule_items WHERE user_id = ? AND concurso_id = ? AND date BETWEEN ? AND ?`, req.uid, req.cid, from, to);
  const sess = Object.fromEntries((await all('SELECT date, SUM(minutes) AS m FROM study_sessions WHERE user_id = ? AND concurso_id = ? AND date BETWEEN ? AND ? GROUP BY date', req.uid, req.cid, from, to)).map((x) => [x.date, x.m]));
  const revs = await all('SELECT due_date AS date, COUNT(*) AS n FROM reviews WHERE user_id = ? AND concurso_id = ? AND done_at IS NULL AND due_date BETWEEN ? AND ? GROUP BY due_date', req.uid, req.cid, from, to);
  const revMap = Object.fromEntries(revs.map((x) => [x.date, x.n]));
  const sims = Object.fromEntries((await all(`SELECT substr(finished_at,1,10) AS date, COUNT(*) AS n FROM simulados WHERE user_id = ? AND concurso_id = ? AND finished_at IS NOT NULL AND substr(finished_at,1,10) BETWEEN ? AND ? GROUP BY date`, req.uid, req.cid, from, to)).map((x) => [x.date, x.n]));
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
r.get('/questions', wrap(async (req) => await Q.listQuestions(req.uid, req.cid, req.query)));
r.get('/questions/meta', wrap(async (req) => ({ bancas: await Q.bancas(req.cid), anos: await Q.anos(req.cid), total: (await get("SELECT COUNT(*) AS n FROM questions WHERE concurso_id = ? AND COALESCE(source_ref, '') NOT LIKE 'Elite Concurso · Simulado %'", req.cid)).n })));
r.get('/questions/history', wrap(async (req) => await Q.answerHistory(req.uid, req.cid, Number(req.query.limit) || 200)));
r.get('/questions/:id/full', wrap(async (req) => {
  // usado apenas para edição: exige que a questão já tenha sido respondida ou criada pelo usuário
  const q = await Q.getQuestionFull(req.cid, Number(req.params.id));
  if (!q) throw fail('Questão não encontrada', 404);
  const answered = await get('SELECT 1 FROM answers WHERE user_id = ? AND question_id = ?', req.uid, q.id);
  if (!answered && q.created_by !== req.uid) throw fail('Responda a questão para ver o gabarito', 403);
  return q;
}));
r.post('/questions', wrap(async (req) => ({ id: await Q.createQuestion(req.cid, req.uid, req.body || {}) })));
r.put('/questions/:id', wrap(async (req) => await Q.updateQuestion(req.cid, Number(req.params.id), req.body || {})));
r.delete('/questions/:id', wrap(async (req) => {
  const q = await get('SELECT id FROM questions WHERE id = ? AND concurso_id = ? AND created_by = ?', Number(req.params.id), req.cid, req.uid);
  if (q) {
    await batch([
      ['DELETE FROM answers WHERE question_id = ?', q.id],
      ['DELETE FROM favorites WHERE question_id = ?', q.id],
      ['DELETE FROM error_notebook WHERE question_id = ?', q.id],
      ['DELETE FROM questions WHERE id = ?', q.id],
    ]);
  }
}));
r.post('/questions/import', wrap(async (req) => {
  const list = Array.isArray(req.body) ? req.body : req.body?.questions;
  if (!Array.isArray(list)) throw fail('Envie um array JSON de questões');
  return await Q.importQuestions(req.cid, req.uid, list);
}));
r.post('/questions/:id/answer', wrap(async (req) => {
  const { chosen, addToNotebook } = req.body || {};
  if (!chosen) throw fail('Selecione uma alternativa');
  return await Q.answerQuestion(req.uid, req.cid, Number(req.params.id), chosen, { addToNotebook });
}));
r.post('/questions/:id/favorite', wrap(async (req) => ({ favorite: await Q.toggleFavorite(req.uid, Number(req.params.id)) })));
r.post('/questions/generate', wrap(async (req) => {
  const { topicId, count = 5, difficulty = 2 } = req.body || {};
  const t = await ensureTopic(req, topicId);
  const { path } = await syl.topicPath(t.id);
  const disc = (await get('SELECT name FROM disciplines WHERE id = ?', t.discipline_id)).name;
  const qs = await AI.generateQuestions(req.cid, { discipline: disc, topicPath: path.join(' > '), count: Math.min(10, Number(count) || 5), difficulty: Number(difficulty) || 2 });
  const ids = [];
  for (const q of qs) {
    try {
      ids.push(await Q.createQuestion(req.cid, req.uid, { ...q, origin: 'autoral_ia', discipline_id: t.discipline_id, topic_id: t.id, source_ref: `Gerada por IA (${AI.AI_MODEL}) em ${today()}` }));
    } catch { /* ignora questão malformada */ }
  }
  return { created: ids.length, ids };
}));

// ---------------------------------------------------------------- caderno de erros
r.get('/notebook', wrap(async (req) => await Q.errorNotebook(req.uid, req.cid, req.query)));
r.post('/notebook/:qid', wrap(async (req) => {
  if (!await get('SELECT 1 FROM questions WHERE id = ? AND concurso_id = ?', Number(req.params.qid), req.cid)) throw fail('Questão inválida', 404);
  await Q.addToErrorNotebook(req.uid, req.cid, Number(req.params.qid));
}));
r.put('/notebook/:qid', wrap(async (req) => { await run('UPDATE error_notebook SET notes = ? WHERE user_id = ? AND question_id = ?', String(req.body?.notes || ''), req.uid, Number(req.params.qid)); }));
r.delete('/notebook/:qid', wrap(async (req) => { await run('DELETE FROM error_notebook WHERE user_id = ? AND question_id = ?', req.uid, Number(req.params.qid)); }));

// ---------------------------------------------------------------- simulados
r.get('/simulados', wrap(async (req) => {
  const upcoming = await all(`SELECT date, title, minutes, status FROM schedule_items WHERE user_id = ? AND concurso_id = ? AND kind = 'simulado' AND date >= ? ORDER BY date LIMIT 10`, req.uid, req.cid, today());
  const items = await S.listSimulados(req.uid, req.cid);
  const prontos = E.simuladosElite(req.cid).map((p) => {
    const feitos = items.filter((s) => s.kind === 'elite' && s.title === p.titulo);
    const ultimo = feitos.find((s) => s.finished_at);
    return { numero: p.numero, titulo: p.titulo, questoes: p.refs.length, emAndamento: feitos.find((s) => !s.finished_at)?.id || null, ultimo: ultimo ? { id: ultimo.id, nota: ultimo.result?.nota, pct: ultimo.result?.pct, data: ultimo.finished_at } : null };
  });
  return { items, prontos, programados: upcoming, estrutura: req.concurso.prova };
}));
// ---------------------------------------------------------------- apostila (material da Elite Concurso)
const linkTopicos = async (cid, disciplina, titulos) => {
  const rows = await all(
    `SELECT t.id, t.title FROM topics t JOIN disciplines d ON d.id = t.discipline_id WHERE t.concurso_id = ? AND d.name = ?`,
    cid, disciplina
  );
  return titulos.map((x) => rows.find((r) => r.title === x)).filter(Boolean);
};
r.get('/apostila', wrap(async (req) => {
  const sumario = E.sumarioApostila(req.cid);
  if (!sumario) throw fail('Apostila não disponível para este concurso', 404);
  return { capitulos: sumario };
}));
r.get('/apostila/:num', wrap(async (req) => {
  const s = E.secaoApostila(req.cid, req.params.num);
  if (!s) throw fail('Seção não encontrada', 404);
  const topicos = await linkTopicos(req.cid, s.disciplina, s.topicos);
  const questoes = topicos.length
    ? (await get(`SELECT COUNT(*) AS n FROM questions WHERE topic_id IN (${topicos.map(() => '?').join(',')}) AND COALESCE(source_ref, '') NOT LIKE ?`, ...topicos.map((t) => t.id), E.SIMULADO_REF + '%')).n
    : 0;
  const disc = await get('SELECT id FROM disciplines WHERE concurso_id = ? AND name = ?', req.cid, s.disciplina);
  return { ...s, topicos, questoes, discipline_id: disc?.id || null };
}));

r.get('/nivelamento', wrap(async (req) => {
  const settings = await getSettings(req.uid, req.cid);
  const n = await N.ultimoNivelamento(req.uid, req.cid);
  const nDisc = (await all('SELECT COUNT(*) AS n FROM disciplines WHERE concurso_id = ?', req.cid))[0].n;
  return {
    ...n,
    modoCronograma: settings.modoCronograma,
    tamanhos: Object.keys(N.TAMANHOS).map((k) => {
      const porDisciplina = N.porDisciplinaPara(k, nDisc);
      return { key: k, porDisciplina, questoes: porDisciplina * nDisc, minutos: porDisciplina * nDisc * N.MIN_POR_QUESTAO };
    }),
    niveis: N.NIVEL_LABEL,
  };
}));
r.post('/simulados', wrap(async (req) => await S.createSimulado(req.uid, req.cid, req.body?.kind || 'personalizado', req.body?.config || {})));
r.get('/simulados/:id', wrap(async (req) => {
  const s = await S.getSimulado(req.uid, req.cid, Number(req.params.id));
  if (!s) throw fail('Simulado não encontrado', 404);
  if (s.finished_at) {
    const prev = (await all(`SELECT id, title, finished_at, result FROM simulados WHERE user_id = ? AND concurso_id = ? AND finished_at IS NOT NULL AND id != ? ORDER BY finished_at DESC LIMIT 5`, req.uid, req.cid, s.id))
      .map((p) => ({ ...p, result: JSON.parse(p.result) }));
    s.anteriores = prev;
  }
  return s;
}));
r.put('/simulados/:id/progress', wrap(async (req) => await S.saveProgress(req.uid, req.cid, Number(req.params.id), req.body?.answers)));
r.post('/simulados/:id/finish', wrap(async (req) => await S.finishSimulado(req.uid, req.cid, Number(req.params.id), req.body?.answers || {}, req.body?.timeUsedSec)));
r.delete('/simulados/:id', wrap(async (req) => await S.deleteSimulado(req.uid, req.cid, Number(req.params.id))));

// ---------------------------------------------------------------- revisões
r.get('/reviews', wrap(async (req) => ({ due: await R.dueReviews(req.uid, req.cid), upcoming: await R.upcomingReviews(req.uid, req.cid, 30), intervalos: (await getSettings(req.uid, req.cid)).intervalosRevisao })));
r.post('/reviews/:id/complete', wrap(async (req) => {
  const rv = await get('SELECT * FROM reviews WHERE id = ? AND user_id = ? AND concurso_id = ?', Number(req.params.id), req.uid, req.cid);
  if (!rv) throw fail('Revisão não encontrada', 404);
  const next = await R.completeReview(req.uid, req.cid, rv.id, req.body?.result || 'ok');
  const t = await get('SELECT discipline_id FROM topics WHERE id = ?', rv.topic_id);
  await logSession(req, { minutes: Number(req.body?.minutes) || 0, disciplineId: t?.discipline_id, topicId: rv.topic_id, source: 'revisao' });
  await G.addPoints(req.uid, req.cid, 'revisao', 5);
  await G.logActivity(req.uid, req.cid, 'revisao', rv.topic_id, t?.discipline_id);
  return { next };
}));

// ---------------------------------------------------------------- flashcards
r.get('/flashcards', wrap(async (req) => await F.listFlashcards(req.uid, req.cid, req.query)));
r.post('/flashcards', wrap(async (req) => ({ id: await F.createFlashcard(req.uid, req.cid, req.body || {}) })));
r.put('/flashcards/:id', wrap(async (req) => await F.updateFlashcard(req.uid, req.cid, Number(req.params.id), req.body || {})));
r.delete('/flashcards/:id', wrap(async (req) => await F.deleteFlashcard(req.uid, req.cid, Number(req.params.id))));
r.post('/flashcards/:id/rate', wrap(async (req) => {
  const out = await F.rateFlashcard(req.uid, req.cid, Number(req.params.id), req.body?.rating);
  await G.addPoints(req.uid, req.cid, 'flashcard', 1);
  return out;
}));
r.post('/flashcards/generate', wrap(async (req) => {
  const t = await ensureTopic(req, req.body?.topicId);
  const { path } = await syl.topicPath(t.id);
  const disc = (await get('SELECT name FROM disciplines WHERE id = ?', t.discipline_id)).name;
  const cards = await AI.generateFlashcards(req.cid, { discipline: disc, topicPath: path.join(' > '), count: Math.min(20, Number(req.body?.count) || 8) });
  let n = 0;
  for (const c of cards) { await F.createFlashcard(req.uid, req.cid, { ...c, topic_id: t.id, origin: 'ia' }); n++; }
  return { created: n };
}));

// ---------------------------------------------------------------- assistente IA
async function learnerContext(req) {
  const ds = await stats.disciplineStats(req.uid, req.cid);
  const weak = await stats.weakTopics(req.uid, req.cid, 8);
  const lines = ds.map((d) => `- ${d.name}: ${d.pctConclusao}% do conteúdo concluído; ${d.questoes} questões${d.pctAcertos != null ? `, ${d.pctAcertos}% de acertos` : ''}`);
  if (weak.length) lines.push('Assuntos com mais erros: ' + weak.map((w) => `${w.title} (${w.discipline}, ${w.pct}% em ${w.total})`).join('; '));
  const pend = await stats.topicProgress(req.uid, req.cid);
  lines.push(`Edital: ${pend.concluido}/${pend.total} subtópicos concluídos.`);
  return lines.join('\n');
}

r.get('/ai/messages', wrap(async (req) => (await all('SELECT id, role, content, created_at FROM ai_messages WHERE user_id = ? AND concurso_id = ? ORDER BY id DESC LIMIT 60', req.uid, req.cid)).reverse()));
r.delete('/ai/messages', wrap(async (req) => { await run('DELETE FROM ai_messages WHERE user_id = ? AND concurso_id = ?', req.uid, req.cid); }));
r.post('/ai/chat', wrap(async (req) => {
  const msg = String(req.body?.message || '').trim();
  if (!msg) throw fail('Escreva sua pergunta');
  const hist = (await all('SELECT role, content FROM ai_messages WHERE user_id = ? AND concurso_id = ? ORDER BY id DESC LIMIT 20', req.uid, req.cid)).reverse();
  // garante alternância começando por 'user'
  while (hist.length && hist[0].role !== 'user') hist.shift();
  const answer = await AI.chat(req.cid, [...hist, { role: 'user', content: msg }], await learnerContext(req));
  await run('INSERT INTO ai_messages (user_id, concurso_id, role, content, created_at) VALUES (?, ?, ?, ?, ?)', req.uid, req.cid, 'user', msg, nowLocal());
  await run('INSERT INTO ai_messages (user_id, concurso_id, role, content, created_at) VALUES (?, ?, ?, ?, ?)', req.uid, req.cid, 'assistant', answer, nowLocal());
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
    const q = await Q.getQuestionFull(req.cid, Number(questionId));
    if (!q) throw fail('Questão não encontrada', 404);
    const last = await get('SELECT chosen FROM answers WHERE user_id = ? AND question_id = ? ORDER BY id DESC LIMIT 1', req.uid, q.id);
    prompt = `Explique detalhadamente a resolução desta questão${q.origin === 'oficial' ? ` (${q.banca} ${q.ano})` : ' (questão autoral)'}.
Enunciado: ${q.statement}
Alternativas:
${q.alternatives.map((a) => `${a.letter}) ${a.text}`).join('\n')}
Gabarito: ${q.correct}${last?.chosen ? `\nO candidato marcou: ${last.chosen}. Explique por que essa escolha está ${last.chosen === q.correct ? 'correta' : 'errada'} e qual raciocínio leva ao gabarito.` : ''}`;
  } else if (action === 'lacunas' || action === 'recomendar') {
    prompt = action === 'lacunas'
      ? 'Com base nos meus dados de desempenho (no contexto), identifique minhas principais lacunas de conhecimento e explique o porquê de cada uma.'
      : 'Com base nos meus dados de desempenho (no contexto), recomende quais conteúdos devo reforçar nesta semana, em ordem de prioridade, com sugestão de tempo e tipo de atividade.';
    return { text: await AI.chat(req.cid, [{ role: 'user', content: prompt }], await learnerContext(req)) };
  } else {
    const fn = AI_ACTIONS[action];
    if (!fn) throw fail('Ação inválida');
    let p = extra || '';
    if (topicId) {
      const t = await ensureTopic(req, topicId);
      const disc = (await get('SELECT name FROM disciplines WHERE id = ?', t.discipline_id)).name;
      p = `${disc} > ${(await syl.topicPath(t.id)).path.join(' > ')}`;
    }
    if (!p) throw fail('Selecione um conteúdo ou descreva o tema');
    prompt = fn(p, extra);
  }
  return { text: await AI.ask(req.cid, prompt) };
}));

// ---------------------------------------------------------------- relatórios
r.get('/reports', wrap(async (req) => {
  const { uid, cid } = req;
  const settings = await getSettings(uid, cid);
  const prog = await stats.topicProgress(uid, cid);
  const days = await stats.minutesByDay(uid, cid, addDays(today(), -29), today());
  const sims = await stats.simuladoHistory(uid, cid);
  const st = await stats.streak(uid, cid);
  return {
    porDia: days,
    porSemana: await stats.hoursByWeek(uid, cid, 12),
    porMes: await stats.hoursByMonth(uid, cid),
    questoes: await stats.answersSummary(uid, cid),
    evolucaoSemanal: await stats.accuracyTimeline(uid, cid, 12),
    evolucaoDiaria: await stats.accuracyDaily(uid, cid, 60),
    evolucaoMensal: (await all(`SELECT substr(answered_at,1,7) AS month, COUNT(*) AS total, SUM(is_correct) AS correct FROM answers WHERE user_id = ? AND concurso_id = ? GROUP BY month ORDER BY month`, uid, cid)).map((m) => ({ ...m, pct: Math.round((m.correct / m.total) * 100) })),
    disciplinas: await stats.disciplineStats(uid, cid),
    edital: prog,
    maisErros: await stats.weakTopics(uid, cid, 15),
    dominioTopicos: (await all(
      `SELECT t.id, t.title, d.name AS discipline, COUNT(*) AS total, SUM(a.is_correct) AS correct FROM answers a JOIN questions q ON q.id = a.question_id JOIN topics t ON t.id = q.topic_id JOIN disciplines d ON d.id = t.discipline_id
       WHERE a.user_id = ? AND a.concurso_id = ? GROUP BY t.id ORDER BY d.ordem, t.ordem`, uid, cid
    )).map((x) => ({ ...x, pct: Math.round((x.correct / x.total) * 100), dominio: stats.domainLevel(x.correct, x.total, settings.minQuestoesDominio) })),
    simulados: sims.map((s) => ({ id: s.id, title: s.title, date: s.finished_at, pct: s.result.pct, acertos: s.result.acertos, total: s.result.total, nota: s.result.nota, medalha: s.result.medalha })),
    streak: st,
    consistencia: await stats.consistency(uid, cid),
    conquistas: await G.achievements(uid, cid, { topicsDone: prog.concluido, editalPct: prog.pct, bestStreak: st.best }),
    pontos: await G.totalPoints(uid, cid),
    minQuestoesDominio: settings.minQuestoesDominio,
  };
}));

// ---------------------------------------------------------------- exportação
r.get('/export', wrap(async (req, res) => {
  const { uid, cid } = req;
  const data = {
    exportadoEm: nowLocal(),
    concurso: req.concurso.nomeCompleto,
    configuracoes: await getSettings(uid, cid),
    edital: await syl.exportTree(cid),
    progresso: await all('SELECT ut.*, t.title FROM user_topics ut JOIN topics t ON t.id = ut.topic_id WHERE ut.user_id = ? AND t.concurso_id = ?', uid, cid),
    cronograma: await all('SELECT * FROM schedule_items WHERE user_id = ? AND concurso_id = ? ORDER BY date, ordem', uid, cid),
    sessoesEstudo: await all('SELECT * FROM study_sessions WHERE user_id = ? AND concurso_id = ? ORDER BY date', uid, cid),
    respostas: await Q.answerHistory(uid, cid, 100000),
    cadernoErros: (await Q.errorNotebook(uid, cid)).items,
    simulados: await S.listSimulados(uid, cid),
    revisoes: await all('SELECT * FROM reviews WHERE user_id = ? AND concurso_id = ?', uid, cid),
    flashcards: await F.listFlashcards(uid, cid),
    questoesCadastradas: (await all('SELECT * FROM questions WHERE concurso_id = ? AND created_by = ?', cid, uid)).map(Q.hydrate),
    relatorio: await stats.disciplineStats(uid, cid),
  };
  res.setHeader('Content-Disposition', `attachment; filename="banestes-${cid}-${today()}.json"`);
  res.json(data);
}));

r.get('/export/csv', wrap(async (req, res) => {
  const type = req.query.type || 'desempenho';
  let rows;
  if (type === 'sessoes') rows = await all('SELECT s.date AS data, d.name AS disciplina, t.title AS conteudo, s.minutes AS minutos, s.source AS origem FROM study_sessions s LEFT JOIN disciplines d ON d.id = s.discipline_id LEFT JOIN topics t ON t.id = s.topic_id WHERE s.user_id = ? AND s.concurso_id = ? ORDER BY s.date', req.uid, req.cid);
  else if (type === 'respostas') rows = (await Q.answerHistory(req.uid, req.cid, 100000)).map((a) => ({ data: a.answered_at, disciplina: a.discipline, assunto: a.topic, resposta: a.chosen, gabarito: a.correct, acertou: a.is_correct ? 'sim' : 'não', origem: a.origin, banca: a.banca, ano: a.ano }));
  else rows = (await stats.disciplineStats(req.uid, req.cid)).map((d) => ({ disciplina: d.name, subtopicos: d.topics, concluidos: d.concluidos, conclusao_pct: d.pctConclusao, questoes: d.questoes, acertos: d.acertos, acertos_pct: d.pctAcertos ?? '', dominio: d.dominio.label, minutos_estudados: d.minutos }));
  const cols = rows.length ? Object.keys(rows[0]) : ['sem_dados'];
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const csv = '﻿' + [cols.join(';'), ...rows.map((row) => cols.map((c) => esc(row[c])).join(';'))].join('\n');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="banestes-${req.cid}-${type}-${today()}.csv"`);
  res.send(csv);
}));

export default r;
