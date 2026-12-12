import crypto from 'node:crypto';
/**
 * Camada de banco de dados (SQLite / libSQL via `@libsql/client`).
 *
 * - Desenvolvimento e testes: arquivo SQLite local (DATA_DIR/banestes.db).
 * - Produção: banco Turso (libSQL na nuvem), definido por TURSO_DATABASE_URL
 *   e TURSO_AUTH_TOKEN — permite hospedar o app em serviços sem disco
 *   persistente (ex.: Render, plano gratuito).
 *
 * Todas as tabelas de dados do candidato possuem `user_id` e `concurso_id`,
 * garantindo a separação completa entre os dois concursos.
 *
 * As funções all/get/run são assíncronas. Dentro de `tx(fn)` elas usam
 * automaticamente a transação aberta (AsyncLocalStorage).
 */
import { createClient } from '@libsql/client';
import { AsyncLocalStorage } from 'node:async_hooks';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CONCURSOS } from './data/concursos.js';

const here = path.dirname(fileURLToPath(import.meta.url));
export const DATA_DIR = process.env.DATA_DIR || path.join(here, '..', 'data');
const SYLLABUS_DIR = path.join(here, 'data', 'syllabus');
const REMOTE_URL = process.env.TURSO_DATABASE_URL || '';
let url = REMOTE_URL;
if (!url) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  url = 'file:' + (process.env.DB_FILE || path.join(DATA_DIR, 'banestes.db'));
}
export const isRemote = !!REMOTE_URL;
export const client = createClient({ url, authToken: process.env.TURSO_AUTH_TOKEN || undefined });

const als = new AsyncLocalStorage();
const norm = (v) => (v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : v);
const conn = () => als.getStore() || client;
const exec = (sql, params) => conn().execute({ sql, args: params.map(norm) });

/** Todas as linhas da consulta, como objetos simples. */
export async function all(sql, ...params) {
  const rs = await exec(sql, params);
  return rs.rows.map((r) => ({ ...r }));
}
/** Primeira linha da consulta (ou undefined). */
export async function get(sql, ...params) {
  const rs = await exec(sql, params);
  return rs.rows[0] ? { ...rs.rows[0] } : undefined;
}
/** Executa uma instrução de escrita. */
export async function run(sql, ...params) {
  const rs = await exec(sql, params);
  return { changes: rs.rowsAffected, lastInsertRowid: rs.lastInsertRowid != null ? Number(rs.lastInsertRowid) : undefined };
}
/** Várias instruções de escrita numa única ida ao banco: [[sql, ...params], ...] */
export async function batch(statements) {
  if (!statements.length) return;
  const stmts = statements.map(([sql, ...params]) => ({ sql, args: params.map(norm) }));
  const t = als.getStore();
  if (t) await t.batch(stmts);
  else await client.batch(stmts, 'write');
}

/** Executa `fn` (assíncrona) dentro de uma transação de escrita. */
export async function tx(fn) {
  if (als.getStore()) return fn();
  const t = await client.transaction('write');
  try {
    const r = await als.run(t, fn);
    await t.commit();
    return r;
  } catch (e) {
    await t.rollback().catch(() => {});
    throw e;
  } finally {
    t.close();
  }
}

/**
 * Instruções para inserir uma árvore de tópicos com IDs definidos de antemão
 * (permite gravar centenas de tópicos numa só ida ao banco).
 */
export function topicTreeStatements(concursoId, disciplineId, tree, firstId) {
  const out = [];
  let id = firstId;
  let ordem = 0;
  const walk = (nodes, parentId, depth) => {
    for (const n of nodes) {
      const title = String(n.title || '').trim();
      if (!title) continue;
      const myId = id++;
      out.push(['INSERT INTO topics (id, concurso_id, discipline_id, parent_id, code, title, ordem, depth, difficulty) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        myId, concursoId, disciplineId, parentId, n.code || null, title, ++ordem, depth, Number(n.difficulty) || 2]);
      if (n.children?.length) walk(n.children, myId, depth + 1);
    }
  };
  walk(tree, null, 0);
  return out;
}

/**
 * Limpa explicitamente o que depende dos tópicos removidos (não dependemos de
 * PRAGMA foreign_keys, que pode estar desligado no banco remoto).
 */
export function topicCleanupStatements(ids) {
  if (!ids.length) return [];
  const out = [];
  for (let i = 0; i < ids.length; i += 500) {
    const part = ids.slice(i, i + 500);
    const q = part.map(() => '?').join(',');
    for (const t of ['user_topics', 'schedule_items', 'reviews']) out.push([`DELETE FROM ${t} WHERE topic_id IN (${q})`, ...part]);
    for (const t of ['study_sessions', 'questions', 'flashcards', 'activity_log']) out.push([`UPDATE ${t} SET topic_id = NULL WHERE topic_id IN (${q})`, ...part]);
  }
  return out;
}

export async function nextTopicId() {
  return ((await get('SELECT MAX(id) AS m FROM topics'))?.m || 0) + 1;
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS app_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Conteúdo programático (hierarquia: disciplina > assunto > subtópico ...)
CREATE TABLE IF NOT EXISTS disciplines (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  concurso_id TEXT NOT NULL,
  name TEXT NOT NULL,
  ordem INTEGER NOT NULL,
  UNIQUE (concurso_id, name)
);

CREATE TABLE IF NOT EXISTS topics (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  concurso_id TEXT NOT NULL,
  discipline_id INTEGER NOT NULL REFERENCES disciplines(id) ON DELETE CASCADE,
  parent_id INTEGER REFERENCES topics(id) ON DELETE CASCADE,
  code TEXT,
  title TEXT NOT NULL,
  ordem INTEGER NOT NULL,
  depth INTEGER NOT NULL DEFAULT 0,
  difficulty INTEGER NOT NULL DEFAULT 2       -- 1 fácil, 2 médio, 3 difícil
);
CREATE INDEX IF NOT EXISTS idx_topics_disc ON topics(discipline_id);

-- Progresso do candidato por tópico
CREATE TABLE IF NOT EXISTS user_topics (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  topic_id INTEGER NOT NULL REFERENCES topics(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'nao_iniciado', -- nao_iniciado | em_andamento | concluido
  difficult INTEGER NOT NULL DEFAULT 0,        -- marcado como difícil pelo candidato
  notes TEXT NOT NULL DEFAULT '',
  theory TEXT NOT NULL DEFAULT '',
  summary TEXT NOT NULL DEFAULT '',
  examples TEXT NOT NULL DEFAULT '',
  studied_at TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, topic_id)
);

CREATE TABLE IF NOT EXISTS settings (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  concurso_id TEXT NOT NULL,
  data TEXT NOT NULL,
  PRIMARY KEY (user_id, concurso_id)
);

-- Cronograma
CREATE TABLE IF NOT EXISTS schedule_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  concurso_id TEXT NOT NULL,
  date TEXT NOT NULL,
  kind TEXT NOT NULL,              -- estudo | revisao | simulado | extra | revisao_geral
  discipline_id INTEGER REFERENCES disciplines(id) ON DELETE CASCADE,
  topic_id INTEGER REFERENCES topics(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  activity TEXT NOT NULL DEFAULT '',
  minutes INTEGER NOT NULL,
  questions INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pendente', -- pendente | concluido | reprogramado
  actual_minutes INTEGER,
  ordem INTEGER NOT NULL DEFAULT 0,
  part INTEGER NOT NULL DEFAULT 1,
  parts INTEGER NOT NULL DEFAULT 1,
  completed_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_sched ON schedule_items(user_id, concurso_id, date);

-- Sessões de estudo efetivamente realizadas (horas estudadas)
CREATE TABLE IF NOT EXISTS study_sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  concurso_id TEXT NOT NULL,
  date TEXT NOT NULL,
  discipline_id INTEGER REFERENCES disciplines(id) ON DELETE SET NULL,
  topic_id INTEGER REFERENCES topics(id) ON DELETE SET NULL,
  minutes INTEGER NOT NULL,
  source TEXT NOT NULL DEFAULT 'cronograma',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_sessions ON study_sessions(user_id, concurso_id, date);

-- Banco de questões (independente por concurso)
CREATE TABLE IF NOT EXISTS questions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  concurso_id TEXT NOT NULL,
  discipline_id INTEGER REFERENCES disciplines(id) ON DELETE SET NULL,
  topic_id INTEGER REFERENCES topics(id) ON DELETE SET NULL,
  origin TEXT NOT NULL,            -- oficial | autoral_ia | autoral_usuario
  banca TEXT,
  orgao TEXT,
  cargo TEXT,
  ano INTEGER,
  source_ref TEXT,                 -- referência da fonte (prova, caderno, link)
  difficulty INTEGER NOT NULL DEFAULT 2,
  statement TEXT NOT NULL,
  alternatives TEXT NOT NULL,      -- JSON [{letter, text, explanation}]
  correct TEXT NOT NULL,
  comment TEXT NOT NULL DEFAULT '',
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_q ON questions(concurso_id, discipline_id, topic_id);

CREATE TABLE IF NOT EXISTS answers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  concurso_id TEXT NOT NULL,
  question_id INTEGER NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  chosen TEXT,
  is_correct INTEGER NOT NULL,
  simulado_id INTEGER REFERENCES simulados(id) ON DELETE CASCADE,
  answered_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_answers ON answers(user_id, concurso_id, question_id);

CREATE TABLE IF NOT EXISTS favorites (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  question_id INTEGER NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  PRIMARY KEY (user_id, question_id)
);

-- Caderno de erros
CREATE TABLE IF NOT EXISTS error_notebook (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  concurso_id TEXT NOT NULL,
  question_id INTEGER NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  notes TEXT NOT NULL DEFAULT '',
  added_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, question_id)
);

-- Simulados
CREATE TABLE IF NOT EXISTS simulados (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  concurso_id TEXT NOT NULL,
  kind TEXT NOT NULL,              -- completo | personalizado | caderno_erros | periodico
  title TEXT NOT NULL,
  config TEXT NOT NULL,            -- JSON
  question_ids TEXT NOT NULL,      -- JSON array
  duration_min INTEGER,
  started_at TEXT NOT NULL DEFAULT (datetime('now')),
  finished_at TEXT,
  time_used_sec INTEGER,
  result TEXT                      -- JSON com o resultado consolidado
);

-- Revisão espaçada
CREATE TABLE IF NOT EXISTS reviews (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  concurso_id TEXT NOT NULL,
  topic_id INTEGER NOT NULL REFERENCES topics(id) ON DELETE CASCADE,
  stage INTEGER NOT NULL,          -- 1..N (posição no ciclo de intervalos)
  reason TEXT NOT NULL,            -- estudo | erro | baixo_desempenho | dificil | simulado
  due_date TEXT NOT NULL,
  done_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_reviews ON reviews(user_id, concurso_id, due_date);

-- Flashcards
CREATE TABLE IF NOT EXISTS flashcards (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  concurso_id TEXT NOT NULL,
  discipline_id INTEGER REFERENCES disciplines(id) ON DELETE SET NULL,
  topic_id INTEGER REFERENCES topics(id) ON DELETE SET NULL,
  front TEXT NOT NULL,
  back TEXT NOT NULL,
  difficulty INTEGER NOT NULL DEFAULT 2,
  origin TEXT NOT NULL DEFAULT 'manual',  -- manual | ia
  interval_days INTEGER NOT NULL DEFAULT 0,
  ease REAL NOT NULL DEFAULT 2.5,
  reps INTEGER NOT NULL DEFAULT 0,
  due_date TEXT NOT NULL,
  last_rating TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Conversas com o assistente de IA
CREATE TABLE IF NOT EXISTS ai_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  concurso_id TEXT NOT NULL,
  role TEXT NOT NULL,
  content TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Pontuação / gamificação (eventos)
CREATE TABLE IF NOT EXISTS points (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  concurso_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  amount INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Últimas atividades ("continue de onde parou")
CREATE TABLE IF NOT EXISTS activity_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  concurso_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  topic_id INTEGER REFERENCES topics(id) ON DELETE SET NULL,
  discipline_id INTEGER REFERENCES disciplines(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`;

/**
 * Garante que as disciplinas de cada concurso estejam cadastradas, na ordem
 * do edital. Disciplinas antigas que não constam do edital são removidas se
 * estiverem vazias (sem tópicos); se tiverem conteúdo, vão para o fim da lista.
 */
async function seedDisciplines() {
  for (const c of Object.values(CONCURSOS)) {
    await batch(c.disciplinas.map((name, i) => [
      `INSERT INTO disciplines (concurso_id, name, ordem) VALUES (?, ?, ?)
       ON CONFLICT(concurso_id, name) DO UPDATE SET ordem = excluded.ordem`, c.id, name, i + 1,
    ]));
    const extras = (await all('SELECT id, name FROM disciplines WHERE concurso_id = ? ORDER BY ordem', c.id)).filter((d) => !c.disciplinas.includes(d.name));
    for (const [i, d] of extras.entries()) {
      const n = (await get('SELECT COUNT(*) AS n FROM topics WHERE discipline_id = ?', d.id)).n;
      if (!n) await run('DELETE FROM disciplines WHERE id = ?', d.id);
      else await run('UPDATE disciplines SET ordem = ? WHERE id = ?', 100 + i, d.id);
    }
  }
}

/**
 * Carrega o conteúdo programático oficial (data/syllabus/<concurso>.json) nas
 * disciplinas que ainda não têm tópicos. Nunca sobrescreve o que já existe.
 */
async function seedSyllabus() {
  for (const c of Object.values(CONCURSOS)) {
    const file = path.join(SYLLABUS_DIR, `${c.id}.json`);
    if (!fs.existsSync(file)) continue;
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    const counts = Object.fromEntries((await all(
      'SELECT d.name, COUNT(t.id) AS n FROM disciplines d LEFT JOIN topics t ON t.discipline_id = d.id WHERE d.concurso_id = ? GROUP BY d.id', c.id
    )).map((r) => [r.name, r.n]));
    const ids = Object.fromEntries((await all('SELECT id, name FROM disciplines WHERE concurso_id = ?', c.id)).map((r) => [r.name, r.id]));
    for (const d of data.disciplinas) {
      if (!ids[d.discipline] || counts[d.discipline]) continue;
      await tx(async () => batch(topicTreeStatements(c.id, ids[d.discipline], d.topics, await nextTopicId())));
    }
  }
}

const semAcento = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Carrega as questões oficiais (FGV) e as inéditas da plataforma que ainda não estão no banco (idempotente). */
async function seedQuestions() {
  const { questoesDoConcurso, oficiaisDoConcurso, SOURCE_PREFIX } = await import('./data/questoes/index.js');
  const { questoesElite } = await import('./data/elite/index.js');
  for (const c of Object.values(CONCURSOS)) {
    const have = new Set((await all("SELECT source_ref FROM questions WHERE concurso_id = ? AND origin IN ('inedita_fcc', 'oficial', 'apostila') AND created_by IS NULL", c.id)).map((r) => r.source_ref));
    const lista = [
      ...oficiaisDoConcurso(c.id).map((x) => ({ ...x, origin: 'oficial', source_ref: x.ref, difficulty: 2 })),
      ...questoesDoConcurso(c.id).map((x) => ({ ...x, origin: 'inedita_fcc', source_ref: SOURCE_PREFIX + x.id })),
      ...questoesElite(c.id),
    ].filter((x) => !have.has(x.source_ref));
    if (!lista.length) continue;
    const discs = Object.fromEntries((await all('SELECT id, name FROM disciplines WHERE concurso_id = ?', c.id)).map((d) => [d.name, d.id]));
    const leaves = await all('SELECT t.id, t.discipline_id, t.title FROM topics t WHERE t.concurso_id = ? AND NOT EXISTS (SELECT 1 FROM topics f WHERE f.parent_id = t.id) ORDER BY t.ordem', c.id);
    const stmts = [];
    for (const x of lista) {
      const discId = discs[x.discipline];
      if (!discId) throw new Error(`Questão ${x.id}: disciplina "${x.discipline}" não existe em ${c.id}`);
      const topic = x.assunto ? leaves.find((t) => t.discipline_id === discId && semAcento(t.title).includes(semAcento(x.assunto))) : null;
      stmts.push([
        `INSERT INTO questions (concurso_id, discipline_id, topic_id, origin, banca, orgao, cargo, ano, source_ref, difficulty, statement, alternatives, correct, comment, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))`,
        c.id, discId, topic?.id ?? null, x.origin, x.banca ?? null, x.orgao ?? null, x.cargo ?? null, x.ano ?? null, x.source_ref,
        x.difficulty, x.statement, JSON.stringify(x.alternatives), x.correct, x.comment,
      ]);
    }
    for (let i = 0; i < stmts.length; i += 100) await batch(stmts.slice(i, i + 100));
  }
}

/**
 * Religa aos subtópicos do edital as questões da plataforma (oficiais e inéditas)
 * que ficaram sem assunto, por exemplo depois de restaurar ou reimportar o conteúdo.
 */
export async function relinkPlatformQuestions(concursoId) {
  const { questoesDoConcurso, oficiaisDoConcurso, SOURCE_PREFIX } = await import('./data/questoes/index.js');
  const { questoesElite } = await import('./data/elite/index.js');
  const assunto = new Map([
    ...oficiaisDoConcurso(concursoId).map((x) => [x.ref, x.assunto]),
    ...questoesDoConcurso(concursoId).map((x) => [SOURCE_PREFIX + x.id, x.assunto]),
    ...questoesElite(concursoId).map((x) => [x.ref, x.assunto]),
  ]);
  const soltas = await all("SELECT id, discipline_id, source_ref FROM questions WHERE concurso_id = ? AND topic_id IS NULL AND created_by IS NULL AND origin IN ('oficial', 'inedita_fcc', 'apostila')", concursoId);
  if (!soltas.length) return 0;
  const leaves = await all('SELECT t.id, t.discipline_id, t.title FROM topics t WHERE t.concurso_id = ? AND NOT EXISTS (SELECT 1 FROM topics f WHERE f.parent_id = t.id) ORDER BY t.ordem', concursoId);
  const stmts = [];
  for (const q of soltas) {
    const a = assunto.get(q.source_ref);
    const t = a && leaves.find((l) => l.discipline_id === q.discipline_id && semAcento(l.title).includes(semAcento(a)));
    if (t) stmts.push(['UPDATE questions SET topic_id = ? WHERE id = ?', t.id, q.id]);
  }
  if (stmts.length) await batch(stmts);
  return stmts.length;
}

let appSecret = null;
/** Segredo usado para assinar as sessões, guardado no banco (sobrevive a reinícios em hospedagens sem disco). */
async function loadAppSecret() {
  await run('INSERT OR IGNORE INTO app_meta (key, value) VALUES (?, ?)', 'session_secret', crypto.randomBytes(48).toString('hex'));
  appSecret = (await get('SELECT value FROM app_meta WHERE key = ?', 'session_secret')).value;
}
export function getAppSecret() {
  if (!appSecret) throw new Error('Banco de dados ainda não inicializado');
  return appSecret;
}

let readyPromise;
/** Cria as tabelas e carrega os dados oficiais (idempotente). */
export function initDb() {
  readyPromise ||= (async () => {
    if (!isRemote) await client.execute('PRAGMA journal_mode = WAL');
    await client.executeMultiple(SCHEMA);
    await loadAppSecret();
    await seedDisciplines();
    await seedSyllabus();
    await seedQuestions();
  })();
  return readyPromise;
}
