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
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'banestes', cookie },
    body: body ? JSON.stringify(body) : undefined,
  });
  const sc = res.headers.get('set-cookie');
  if (sc) cookie = sc.split(';')[0];
  const ct = res.headers.get('content-type') || '';
  return { status: res.status, data: ct.includes('json') ? await res.json() : await res.text() };
}

before(async () => {
  const { default: app, ready } = await import('../src/index.js');
  await ready;
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}/api`;
});
after(() => { server.close(); fs.rmSync(tmp, { recursive: true, force: true }); });

test('fluxo completo', async () => {
  let r = await api('POST', '/auth/register', { name: 'Candidato', email: 'c@teste.com', password: 'senhaforte1' });
  assert.equal(r.status, 200);

  r = await api('GET', '/concursos');
  assert.equal(r.data.length, 2);
  assert.ok(r.data[0].progresso.total > 0, 'conteúdo oficial carregado');
  assert.equal(r.data[0].nome, 'Técnico Bancário');

  r = await api('GET', '/c/tecnico/info');
  const discs = r.data.disciplines;
  assert.equal(discs.length, 9);
  assert.ok(discs.some((d) => d.name === 'Atualidades do Mercado Financeiro'));
  assert.equal(r.data.concurso.prova.provas.reduce((n, p) => n + p.questoes, 0), 70);
  assert.equal(r.data.settings.dataProva, '2027-01-24');
  r = await api('GET', '/c/analista/info');
  assert.equal(r.data.disciplines.length, 17);
  assert.equal(r.data.settings.dataProva, '2027-02-21');
  assert.equal(r.data.concurso.prova.provas.reduce((n, p) => n + p.questoes, 0), 80);

  // conteúdo programático oficial (Anexo IV) carregado automaticamente
  r = await api('GET', '/c/tecnico/syllabus');
  const offLeaves = r.data.reduce((n, d) => n + d.topics.filter((t) => t.leaf).length, 0);
  assert.ok(r.data.every((d) => d.topics.length > 0), 'todas as disciplinas com conteúdo');
  const cb = r.data.find((d) => d.name === 'Conhecimentos Bancários/Securitários');
  assert.ok(cb.topics.some((t) => t.title === 'Resolução CMN nº 4.966/2021'));
  r = await api('GET', '/c/analista/syllabus');
  assert.ok(r.data.find((d) => d.name === 'Banco de Dados').topics.some((t) => t.title === 'Oracle 19c'));
  r = await api('GET', '/c/tecnico/syllabus/oficial');
  assert.equal(r.data.disciplinas.length, 9);

  // importação manual (retificação) e restauração do texto oficial
  const text = `LÍNGUA PORTUGUESA: 1 Compreensão de textos. 2 Ortografia. 2.1 Acentuação. 2.2 Crase.
MATEMÁTICA FINANCEIRA: Juros simples. Juros compostos. Descontos: racional; comercial.`;
  r = await api('POST', '/c/tecnico/syllabus/preview', { text, mode: 'completo' });
  assert.equal(r.status, 200);
  assert.equal(r.data.items.length, 2);
  r = await api('POST', '/c/tecnico/syllabus/import', { items: r.data.items });
  assert.equal(r.data.imported, 9);
  r = await api('POST', '/c/tecnico/syllabus/restore', { disciplineIds: [discs.find((d) => d.name === 'Matemática Financeira').id] });
  assert.equal(r.data.imported, 10);

  r = await api('GET', '/c/tecnico/syllabus');
  const lp = r.data.find((d) => d.name === 'Língua Portuguesa');
  const leaf = lp.topics.find((t) => t.title === 'Crase');
  assert.ok(leaf.leaf);
  const totalLeaves = r.data.reduce((n, d) => n + d.topics.filter((t) => t.leaf).length, 0);
  assert.equal(totalLeaves, offLeaves - 21 + 3);

  // independência: o conteúdo do outro concurso não foi alterado
  r = await api('GET', '/c/analista/syllabus');
  assert.equal(r.data.find((d) => d.name === 'Língua Portuguesa').topics.length, 21);

  // calendário mostra as datas oficiais do certame
  r = await api('GET', '/c/tecnico/calendar?month=2027-03');
  assert.ok(r.data.days.find((d) => d.date === '2027-03-01').important.some((x) => x.includes('Resultado Preliminar')));

  // cronograma
  r = await api('POST', '/c/tecnico/schedule/generate');
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.ok(r.data.itens > 0);
  r = await api('GET', '/c/tecnico/schedule?from=2026-01-01&to=2027-12-31');
  const estudo = r.data.items.filter((i) => i.kind === 'estudo');
  assert.equal(new Set(estudo.map((i) => i.topic_id)).size, totalLeaves, 'todos os subtópicos distribuídos');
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
  r = await api('GET', '/c/tecnico/questions?origin=autoral_usuario');
  assert.equal(r.data.total, 1);
  assert.equal(r.data.items[0].correct, undefined, 'gabarito não vaza antes de responder');
  r = await api('POST', `/c/tecnico/questions/${qid}/answer`, { chosen: 'B', addToNotebook: true });
  assert.equal(r.data.correct, false);
  assert.equal(r.data.inNotebook, true);

  r = await api('GET', '/c/tecnico/notebook');
  assert.equal(r.data.items.length, 1);
  assert.equal(r.data.items[0].times_wrong, 1);

  // a questão não aparece no outro concurso
  r = await api('GET', '/c/analista/questions?origin=autoral_usuario');
  assert.equal(r.data.total, 0);

  // banco de questões inéditas (estilo FCC) carregado nos dois concursos, nunca como "oficial"
  r = await api('GET', '/c/tecnico/questions?origin=inedita_fcc');
  assert.equal(r.data.total, 106);
  assert.ok(r.data.items.every((x) => x.topic_id), 'questões ligadas a um assunto do edital');
  r = await api('GET', '/c/analista/questions?origin=inedita_fcc');
  assert.equal(r.data.total, 161);
  // questões oficiais (FGV) com gabarito definitivo, ligadas ao edital atual
  r = await api('GET', '/c/tecnico/questions?origin=oficial&limit=200');
  assert.equal(r.data.total, 92);
  assert.ok(r.data.items.every((x) => x.banca === 'FGV' && x.ano));
  r = await api('GET', '/c/analista/questions?origin=oficial&limit=200');
  assert.equal(r.data.total, 85);
  assert.ok(r.data.items.every((x) => x.topic_id), 'oficiais ligadas a um assunto do edital');

  // revisões geradas pelo erro
  r = await api('GET', '/c/tecnico/reviews');
  assert.ok(r.data.due.length + r.data.upcoming.length >= 1);

  // simulado completo segue a estrutura oficial (avisa quando faltam questões no banco)
  r = await api('POST', '/c/tecnico/simulados', { kind: 'completo' });
  assert.equal(r.status, 200);
  assert.deepEqual(r.data.warnings, [], 'o banco tem questões para montar a prova inteira');
  const scid = r.data.id;
  r = await api('GET', `/c/tecnico/simulados/${scid}`);
  assert.equal(r.data.questions.length, 70);
  // acerta todas as da prova de Conhecimentos Gerais (peso 1) e erra as Específicas (peso 2)
  const cgDiscs = new Set(['Língua Portuguesa', 'Matemática/Raciocínio Lógico e Quantitativo', 'Atualidades do Mercado Financeiro', 'Ética, Compliance e ESG']);
  const { questoesDoConcurso, oficiaisDoConcurso } = await import('../src/data/questoes/index.js');
  const { questoesElite, temElite } = await import('../src/data/elite/index.js');
  // chave = enunciado + alternativas (há enunciados repetidos, como "Está correta a concordância verbal em:")
  const chave = (q) => q.statement + '|' + q.alternatives.map((a) => a.text).sort().join('|');
  const banco = new Map([...questoesDoConcurso('tecnico'), ...oficiaisDoConcurso('tecnico'), ...questoesElite('tecnico')].map((x) => [chave(x), x]));
  const gab = {};
  for (const sq of r.data.questions) {
    const x = banco.get(chave(sq));
    gab[sq.id] = cgDiscs.has(x.discipline) ? x.correct : (x.correct === 'A' ? 'B' : 'A');
  }
  r = await api('POST', `/c/tecnico/simulados/${scid}/finish`, { answers: gab, timeUsedSec: 100 });
  assert.equal(r.data.notaMax, 10);
  assert.equal(r.data.provas.length, 2);
  assert.equal(r.data.provas[0].nota, 10);
  assert.equal(r.data.nota, 3.33, 'média ponderada: (10×1 + 0×2) / 3');
  assert.equal(r.data.criterio.atingiu, false);
  assert.equal(r.data.completoConformeEdital, true);
  r = await api('POST', '/c/analista/simulados', { kind: 'completo' });
  assert.deepEqual(r.data.warnings, []);
  r = await api('POST', '/c/tecnico/simulados', { kind: 'personalizado', config: { count: 5, origin: 'autoral_usuario' } });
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
  assert.ok(r.data.questoes.total >= 3);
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
  assert.equal(new Set(r.data.items.filter((i) => i.kind === 'estudo').map((i) => i.topic_id)).size, 16 * 6 * 4 + 1, '+1: Inglês Técnico (oficial)');
  r = await api('POST', '/c/analista/syllabus/restore', {});
  assert.equal(r.data.imported, 255);
  // depois de restaurar o conteúdo, as questões da plataforma voltam a ter assunto
  r = await api('GET', '/c/analista/questions?origin=oficial&limit=200');
  assert.ok(r.data.items.every((x) => x.topic_id), 'questões religadas após restaurar o edital');

  // exclusões limpam o que depende do item
  r = await api('POST', '/c/tecnico/topics', { disciplineId: discs[0].id, title: 'Tópico temporário' });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const tmpId = r.data.id;
  r = await api('POST', '/c/tecnico/topics', { disciplineId: discs[0].id, parentId: tmpId, title: 'Filho temporário' });
  r = await api('DELETE', `/c/tecnico/topics/${tmpId}`);
  assert.equal(r.status, 200);
  r = await api('GET', `/c/tecnico/topics/${tmpId}`);
  assert.equal(r.status, 404);
  r = await api('DELETE', `/c/tecnico/questions/${qid}`);
  assert.equal(r.status, 200);
  r = await api('GET', '/c/tecnico/notebook');
  assert.ok(!r.data.items.some((x) => x.question_id === qid), 'caderno de erros limpo junto com a questão');

  // cadastro fechado depois da primeira conta
  r = await api('GET', '/auth/status');
  assert.equal(r.data.registrationOpen, false);
  r = await api('POST', '/auth/register', { name: 'Outro', email: 'o@teste.com', password: 'senhaforte2' });
  assert.equal(r.status, 403);

  // simulado de nivelamento + cronograma personalizado (opcional)
  r = await api('GET', '/c/tecnico/nivelamento');
  assert.equal(r.data.ultimo, null);
  assert.equal(r.data.modoCronograma, 'padrao');
  assert.deepEqual(r.data.tamanhos.map((t) => t.questoes), [18, 27, 45]);
  r = await api('PUT', '/c/tecnico/settings', { modoCronograma: 'nivelamento' });
  r = await api('POST', '/c/tecnico/schedule/generate', {});
  assert.equal(r.status, 400, 'personalizado exige nivelamento feito');
  r = await api('POST', '/c/tecnico/simulados', { kind: 'nivelamento', config: { tamanho: 'padrao' } });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const nivId = r.data.id;
  r = await api('GET', `/c/tecnico/simulados/${nivId}`);
  const nq = r.data.questions;
  assert.equal(nq.length, 27);
  const porDisc = {};
  for (const q of nq) porDisc[q.discipline] = (porDisc[q.discipline] || 0) + 1;
  assert.ok(Object.values(porDisc).every((n) => n === 3), 'três questões por disciplina');
  // acerta Língua Portuguesa e deixa o resto em branco
  const gabNiv = {};
  for (const [k, x] of banco) gabNiv[k] = x.correct;
  const respNiv = {};
  for (const q of nq) if (q.discipline === 'Língua Portuguesa') respNiv[q.id] = gabNiv[chave(q)];
  r = await api('POST', `/c/tecnico/simulados/${nivId}/finish`, { answers: respNiv, timeUsedSec: 60 });
  const niveis = Object.fromEntries(r.data.nivelamento.disciplinas.map((d) => [d.discipline, d.nivel]));
  assert.equal(niveis['Língua Portuguesa'], 'forte');
  assert.equal(niveis['Matemática Financeira'], 'fraco');
  r = await api('POST', '/c/tecnico/schedule/generate', {});
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.modo, 'nivelamento');
  assert.ok(r.data.nivelamento.revisao > 0 && r.data.nivelamento.reforco > 0, JSON.stringify(r.data.nivelamento));
  const lpId = discs.find((d) => d.name === 'Língua Portuguesa').id;
  const minutosLP = async () => {
    const s = await api('GET', '/c/tecnico/schedule?from=2000-01-01&to=2100-01-01');
    return s.data.items.filter((i) => i.kind === 'estudo' && i.discipline_id === lpId && i.status !== 'concluido').reduce((t, i) => t + i.minutes, 0);
  };
  const lpPersonalizado = await minutosLP();
  r = await api('PUT', '/c/tecnico/settings', { modoCronograma: 'padrao' });
  r = await api('POST', '/c/tecnico/schedule/generate', {});
  assert.equal(r.data.modo, 'padrao');
  const lpPadrao = await minutosLP();
  assert.ok(lpPersonalizado < lpPadrao * 0.6, `disciplina dominada recebe bem menos tempo no personalizado (${lpPersonalizado} x ${lpPadrao})`);
  r = await api('PUT', '/c/tecnico/settings', { modoCronograma: 'outro' });
  assert.equal(r.status, 400);

  // material da Elite Concurso (só em instalações com os arquivos privados)
  r = await api('GET', '/c/tecnico/info');
  assert.equal(r.data.apostila, temElite('tecnico'));
  r = await api('GET', '/c/analista/info');
  assert.equal(r.data.apostila, false);
  if (temElite('tecnico')) {
    // banco de questões: só as 1.000 comentadas (as 350 dos simulados ficam na seção de simulados)
    r = await api('GET', '/c/tecnico/questions?origin=apostila&limit=100');
    assert.equal(r.data.total, 1000);
    assert.ok(r.data.items.every((q) => !q.source_ref.includes('Simulado')));
    r = await api('GET', '/c/tecnico/apostila');
    assert.equal(r.data.capitulos.length, 9);
    r = await api('GET', '/c/tecnico/apostila/5.13');
    assert.match(r.data.titulo, /Seguros/);
    assert.ok(r.data.md.includes('| **Sinistro** |'), 'tabelas preservadas');
    assert.ok(r.data.topicos.length && r.data.questoes > 0);
    const topicoSeguros = r.data.topicos[0].id;
    r = await api('GET', `/c/tecnico/topics/${topicoSeguros}`);
    assert.equal(r.data.apostila[0].num, '5.13');
    r = await api('GET', '/c/tecnico/simulados');
    assert.equal(r.data.prontos.length, 5);
    r = await api('POST', '/c/tecnico/simulados', { kind: 'elite', config: { numero: 2 } });
    const eid = r.data.id;
    r = await api('GET', `/c/tecnico/simulados/${eid}`);
    assert.equal(r.data.questions.length, 70);
    assert.ok(r.data.questions.every((q) => q.source_ref.startsWith('Elite Concurso · Simulado 2 ·')));
    const respE = {};
    for (const q of r.data.questions) respE[q.id] = banco.get(chave(q)).correct;
    r = await api('POST', `/c/tecnico/simulados/${eid}/finish`, { answers: respE, timeUsedSec: 10 });
    assert.equal(r.data.nota, 10);
    assert.equal(r.data.completoConformeEdital, true);
    // questões dos simulados prontos não entram nos outros simulados
    r = await api('POST', '/c/tecnico/simulados', { kind: 'personalizado', config: { count: 200, origin: 'apostila' } });
    r = await api('GET', `/c/tecnico/simulados/${r.data.id}`);
    assert.ok(r.data.questions.every((q) => !q.source_ref.includes('Simulado')));
  }

  // concurso inexistente
  r = await api('GET', '/c/xyz/info');
  assert.equal(r.status, 404);
});
