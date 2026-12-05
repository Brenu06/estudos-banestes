/**
 * BANESTES PREPARATÓRIO 2027 — servidor (API + front-end compilado).
 */
process.env.TZ ||= 'America/Sao_Paulo';

import express from 'express';
import cookieParser from 'cookie-parser';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { requireAuth } from './auth.js';
import authRoutes from './routes/auth.js';
import concursoRoutes from './routes/concurso.js';
import { CONCURSOS } from './data/concursos.js';
import { topicProgress, answersSummary } from './services/stats.js';
import { getSettings } from './services/settings.js';
import { diffDays, today } from './services/dates.js';
import { get, initDb, isRemote } from './db.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '5mb' }));
app.use(cookieParser());
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'same-origin');
  next();
});

// proteção simples contra CSRF: requisições de escrita precisam vir como JSON da própria aplicação
app.use('/api', async (req, res, next) => {
  if (['POST', 'PUT', 'DELETE', 'PATCH'].includes(req.method) && !req.is('application/json') && req.headers['x-requested-with'] !== 'banestes') {
    return res.status(415).json({ error: 'Envie JSON' });
  }
  next();
});

app.get('/api/health', (req, res) => res.json({ ok: true }));
app.use('/api/auth', authRoutes);

// Tela inicial: os dois concursos com o progresso do candidato em cada um
app.get('/api/concursos', requireAuth, async (req, res) => {
  res.json(await Promise.all(Object.values(CONCURSOS).map(async (c) => {
    const prog = await topicProgress(req.user.id, c.id);
    const s = await getSettings(req.user.id, c.id);
    const mins = (await get('SELECT COALESCE(SUM(minutes),0) AS m FROM study_sessions WHERE user_id = ? AND concurso_id = ?', req.user.id, c.id)).m;
    return {
      id: c.id, nome: c.nome, orgao: c.orgao, edital: c.edital, descricao: c.descricao, banca: c.banca, disciplinas: c.disciplinas.length,
      dataProva: s.dataProva, diasRestantes: Math.max(0, diffDays(today(), s.dataProva)),
      progresso: prog, questoes: await answersSummary(req.user.id, c.id), horas: Math.round(mins / 6) / 10,
    };
  })));
});

app.use('/api/c/:cid', requireAuth, concursoRoutes);
app.use('/api', (req, res) => res.status(404).json({ error: 'Rota não encontrada' }));

// front-end compilado
const dist = path.join(here, '..', '..', 'client', 'dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist, { index: false, maxAge: '1h' }));
  app.get(/^\/(?!api).*/, (req, res) => res.sendFile(path.join(dist, 'index.html')));
}

// erros inesperados nas rotas assíncronas
app.use((err, req, res, next) => {
  console.error(err);
  if (res.headersSent) return next(err);
  res.status(err.status || 500).json({ error: err.status ? err.message : 'Erro interno no servidor' });
});

/** Banco pronto (tabelas e dados oficiais do edital). */
export const ready = initDb();

const PORT = Number(process.env.PORT) || 3001;
if (process.env.NODE_ENV !== 'test') {
  ready
    .then(() => app.listen(PORT, () => console.log(`BANESTES Preparatório rodando na porta ${PORT} (banco: ${isRemote ? 'Turso' : 'arquivo local'})`)))
    .catch((e) => {
      console.error('Falha ao iniciar o banco de dados:', e.message);
      process.exit(1);
    });
}
export default app;
