/**
 * Teste de integração dos fluxos principais (banco temporário).
 * Executar: npm test (na pasta server)
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'banestes-test-'));
process.env.DATA_DIR = tmp;
process.env.NODE_ENV = 'test';
delete process.env.ANTHROPIC_API_KEY;

let server, base, cookie = '';
async function api(method, url, body) {
  const res = await fetch(base + url, {
    method,
    headers: { 'Content-Type': 'application/json', cookie },
    body: body ? JSON.stringify(body) : undefined,
  });
  const sc = res.headers.get('set-cookie');
  if (sc) cookie = sc.split(';')[0];
  const ct = res.headers.get('content-type') || '';
  return { status: res.status, data: ct.includes('json') ? await res.json() : await res.text() };
}

before(async () => {
  const { default: app } = await import('../src/index.js');
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}/api`;
});
after(() => { server.close(); fs.rmSync(tmp, { recursive: true, force: true }); });

test('fluxo completo', async () => {
  let r = await api('POST', '/auth/register', { name: 'Candidato', email: 'c@teste.com', password: 'senhaforte1' });
  assert.equal(r.status, 200);

  r = await api('GET', '/concursos');
  assert.equal(r.data.length, 2);
  assert.equal(r.data[0].edital.total, 0);

  r = await api('GET', '/c/tecnico/info');
  const discs = r.data.disciplines;
  assert.equal(discs.length, 9);
  r = await api('GET', '/c/analista/info');
  assert.equal(r.data.disciplines.length, 16);

  // gerar cronograma sem edital -> erro explicativo
  r = await api('POST', '/c/tecnico/schedule/generate');
  assert.equal(r.status, 400);

  // importação do edital (texto completo)
  const text = `LÍNGUA PORTUGUESA: 1 Compreensão de textos. 2 Ortografia. 2.1 Acentuação. 2.2 Crase.
MATEMÁTICA FINANCEIRA: Juros simples. Juros compostos. Descontos: racional; comercial.`;
  r = await api('POST', '/c/tecnico/syllabus/preview', { text, mode: 'completo' });
  assert.equal(r.status, 200);
  assert.equal(r.data.items.length, 2);
  r = await api('POST', '/c/tecnico/syllabus/import', { items: r.data.items });
  assert.equal(r.data.imported, 9);

  r = await api('GET', '/c/tecnico/syllabus');
  const lp = r.data.find((d) => d.name === 'Língua Portuguesa');
  const leaf = lp.topics.find((t) => t.title === 'Crase');
  assert.ok(leaf.leaf);

  // o outro concurso continua vazio (independência)
  r = await api('GET', '/c/analista/syllabus');
  assert.equal(r.data.reduce((n, d) => n + d.topics.length, 0), 0);

  // cronograma
  r = await api('POST', '/c/tecnico/schedule/generate');
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.ok(r.data.itens > 0);
  r = await api('GET', '/c/tecnico/schedule?from=2026-01-01&to=2027-12-31');
  const estudo = r.data.items.filter((i) => i.kind === 'estudo');
  const leaves = 7;
  assert.equal(new Set(estudo.map((i) => i.topic_id)).size, leaves, 'todos os subtópicos distribuídos');
  const perDay = {};
  for (const i of r.data.items) perDay[i.date] = (perDay[i.date] || 0) + i.minutes;
  assert.ok(Object.values(perDay).every((m) => m <= 120), 'nenhum dia sobrecarregado');
  const first = estudo[0];
  r = await api('POST', `/c/tecnico/schedule/items/${first.id}/complete`, { actualMinutes: 35 });
  assert.equal(r.status, 200);

  // questão oficial exige banca/ano
  r = await api('POST', '/c/tecnico/questions', { origin: 'oficial', statement: 'Pergunta de teste?', alternatives: [{ text: 'a' }, { text: 'b' }], correct: 'A' });
  assert.equal(r.status, 400);
  r = await api('POST', '/c/tecnico/questions', { origin: 'autoral_usuario', topic_id: leaf.id, statement: 'Assinale a correta sobre crase.', alternatives: [{ text: 'certa' }, { text: 'errada' }], correct: 'A', comment: 'Explicação' });
  assert.equal(r.status, 200);
  const qid = r.data.id;
  r = await api('GET', '/c/tecnico/questions');
  assert.equal(r.data.total, 1);
  assert.equal(r.data.items[0].correct, undefined, 'gabarito não vaza antes de responder');
  r = await api('POST', `/c/tecnico/questions/${qid}/answer`, { chosen: 'B', addToNotebook: true });
  assert.equal(r.data.correct, false);
  assert.equal(r.data.inNotebook, true);

  r = await api('GET', '/c/tecnico/notebook');
  assert.equal(r.data.items.length, 1);
  assert.equal(r.data.items[0].times_wrong, 1);

  // a questão não aparece no outro concurso
  r = await api('GET', '/c/analista/questions');
  assert.equal(r.data.total, 0);

  // revisões geradas pelo erro
  r = await api('GET', '/c/tecnico/reviews');
  assert.ok(r.data.due.length + r.data.upcoming.length >= 1);

  // simulado completo sem estrutura -> erro; personalizado ok
  r = await api('POST', '/c/tecnico/simulados', { kind: 'completo' });
  assert.equal(r.status, 400);
  r = await api('POST', '/c/tecnico/simulados', { kind: 'personalizado', config: { count: 5 } });
  assert.equal(r.status, 200);
  const sid = r.data.id;
  r = await api('GET', `/c/tecnico/simulados/${sid}`);
  assert.equal(r.data.questions[0].correct, undefined);
  r = await api('POST', `/c/tecnico/simulados/${sid}/finish`, { answers: { [qid]: 'A' }, timeUsedSec: 60 });
  assert.equal(r.data.acertos, 1);
  r = await api('GET', `/c/tecnico/simulados/${sid}`);
  assert.equal(r.data.questions[0].correct, 'A');

  // flashcards
  r = await api('POST', '/c/tecnico/flashcards', { front: 'O que é crase?', back: 'Fusão de a + a', topic_id: leaf.id });
  assert.equal(r.status, 200);
  r = await api('POST', `/c/tecnico/flashcards/${r.data.id}/rate`, { rating: 'facil' });
  assert.ok(r.data.interval >= 1);

  // IA sem chave -> erro claro
  r = await api('POST', '/c/tecnico/ai/chat', { message: 'Olá' });
  assert.equal(r.status, 503);

  // dashboard, relatórios, calendário, exportação
  r = await api('GET', '/c/tecnico/dashboard');
  assert.equal(r.status, 200);
  assert.equal(r.data.questoes.total, 2);
  assert.ok(r.data.horasEstudadas > 0);
  r = await api('GET', '/c/tecnico/reports');
  assert.equal(r.status, 200);
  r = await api('GET', '/c/tecnico/calendar?month=2026-12');
  assert.equal(r.data.days.length, 31);
  r = await api('GET', '/c/tecnico/export/csv?type=respostas');
  assert.ok(String(r.data).includes('disciplina'));

  // edital grande: todos os subtópicos devem caber sem sobrecarregar os dias
  const big = Array.from({ length: 16 }, (_, d) => ({
    disciplineId: null, d,
    tree: Array.from({ length: 6 }, (_, i) => ({ title: `Assunto ${d}.${i}`, children: Array.from({ length: 4 }, (_, j) => ({ title: `Sub ${d}.${i}.${j}` })) })),
  }));
  r = await api('GET', '/c/analista/info');
  big.forEach((b, i) => (b.disciplineId = r.data.disciplines[i].id));
  await api('POST', '/c/analista/syllabus/import', { items: big });
  r = await api('POST', '/c/analista/schedule/generate');
  assert.equal(r.status, 200);
  r = await api('GET', '/c/analista/schedule?from=2026-01-01&to=2027-12-31');
  const pd = {};
  for (const i of r.data.items) pd[i.date] = (pd[i.date] || 0) + i.minutes;
  assert.ok(Object.values(pd).every((m) => m <= 120), 'analista: nenhum dia sobrecarregado');
  assert.equal(new Set(r.data.items.filter((i) => i.kind === 'estudo').map((i) => i.topic_id)).size, 16 * 6 * 4);

  // concurso inexistente
  r = await api('GET', '/c/xyz/info');
  assert.equal(r.status, 404);
});
