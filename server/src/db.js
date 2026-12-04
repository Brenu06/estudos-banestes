/**
 * Camada de banco de dados (SQLite nativo do Node.js — módulo `node:sqlite`).
 *
 * Todas as tabelas de dados do candidato possuem `user_id` e `concurso_id`,
 * garantindo a separação completa entre os dois concursos.
 */
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CONCURSOS } from './data/concursos.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = process.env.DATA_DIR || path.join(here, '..', 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });
const SYLLABUS_DIR = path.join(here, 'data', 'syllabus');
const DB_FILE = process.env.DB_FILE || path.join(DATA_DIR, 'banestes.db');

export const db = new DatabaseSync(DB_FILE);
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

const SCHEMA = `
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

db.exec(SCHEMA);

/**
 * Garante que as disciplinas de cada concurso estejam cadastradas, na ordem
 * do edital. Disciplinas antigas que não constam do edital são removidas se
 * estiverem vazias (sem tópicos); se tiverem conteúdo, vão para o fim da lista.
 */
function seedDisciplines() {
  const upsert = db.prepare(
    `INSERT INTO disciplines (concurso_id, name, ordem) VALUES (?, ?, ?)
     ON CONFLICT(concurso_id, name) DO UPDATE SET ordem = excluded.ordem`
  );
  for (const c of Object.values(CONCURSOS)) {
    c.disciplinas.forEach((name, i) => upsert.run(c.id, name, i + 1));
    const extras = db.prepare('SELECT id, name FROM disciplines WHERE concurso_id = ? ORDER BY ordem').all(c.id).filter((d) => !c.disciplinas.includes(d.name));
    extras.forEach((d, i) => {
      const n = db.prepare('SELECT COUNT(*) AS n FROM topics WHERE discipline_id = ?').get(d.id).n;
      if (!n) db.prepare('DELETE FROM disciplines WHERE id = ?').run(d.id);
      else db.prepare('UPDATE disciplines SET ordem = ? WHERE id = ?').run(100 + i, d.id);
    });
  }
}

/**
 * Carrega o conteúdo programático oficial (data/syllabus/<concurso>.json) nas
 * disciplinas que ainda não têm tópicos. Nunca sobrescreve o que já existe.
 */
function seedSyllabus() {
  const ins = db.prepare('INSERT INTO topics (concurso_id, discipline_id, parent_id, code, title, ordem, depth, difficulty) VALUES (?, ?, ?, ?, ?, ?, ?, 2)');
  for (const c of Object.values(CONCURSOS)) {
    const file = path.join(SYLLABUS_DIR, `${c.id}.json`);
    if (!fs.existsSync(file)) continue;
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    for (const d of data.disciplinas) {
      const disc = db.prepare('SELECT id FROM disciplines WHERE concurso_id = ? AND name = ?').get(c.id, d.discipline);
      if (!disc) continue;
      if (db.prepare('SELECT COUNT(*) AS n FROM topics WHERE discipline_id = ?').get(disc.id).n) continue;
      let ordem = 0;
      const walk = (nodes, parentId, depth) => {
        for (const n of nodes) {
          const r = ins.run(c.id, disc.id, parentId, n.code || null, n.title, ++ordem, depth);
          if (n.children?.length) walk(n.children, Number(r.lastInsertRowid), depth + 1);
        }
      };
      db.exec('BEGIN');
      try { walk(d.topics, null, 0); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; }
    }
  }
}

seedDisciplines();
seedSyllabus();

/** Executa uma função dentro de uma transação. */
export function tx(fn) {
  db.exec('BEGIN');
  try {
    const r = fn();
    db.exec('COMMIT');
    return r;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

export const all = (sql, ...p) => db.prepare(sql).all(...p);
export const get = (sql, ...p) => db.prepare(sql).get(...p);
export const run = (sql, ...p) => db.prepare(sql).run(...p);
