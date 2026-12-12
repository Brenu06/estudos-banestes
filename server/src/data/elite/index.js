/**
 * Material da Elite Concurso (apostila, questões comentadas e simulados) do
 * Técnico Bancário, importado dos PDFs do candidato.
 *
 * É material comercial de uso pessoal: os arquivos JSON só existem em
 * instalações privadas. Sem eles, a plataforma funciona normalmente e apenas
 * não mostra a apostila, as questões nem os simulados da Elite.
 */
import { existsSync, readFileSync } from 'node:fs';

const load = (name) => {
  const url = new URL(`./${name}`, import.meta.url);
  return existsSync(url) ? JSON.parse(readFileSync(url, 'utf8')) : null;
};

const apostila = load('apostila.json');
const questoes = load('questoes.json');

export const ELITE_CONCURSO = 'tecnico';
export const ELITE_ORIGIN = 'apostila';
export const SIMULADO_REF = 'Elite Concurso · Simulado ';

export const temElite = (concursoId) => concursoId === ELITE_CONCURSO && !!(apostila || questoes);

/** Questões (comentadas + dos 5 simulados) no formato do seeder. */
export function questoesElite(concursoId) {
  if (concursoId !== ELITE_CONCURSO || !questoes) return [];
  return questoes.map((x) => ({
    ...x,
    id: x.ref,
    discipline: x.disciplina,
    origin: ELITE_ORIGIN,
    source_ref: x.ref,
    orgao: 'BANESTES',
    cargo: 'Técnico Bancário',
    difficulty: 2,
  }));
}

/** Os 5 simulados prontos: referências das questões em ordem (1 a 70). */
export function simuladosElite(concursoId) {
  if (concursoId !== ELITE_CONCURSO || !questoes) return [];
  const porSimulado = new Map();
  for (const x of questoes) {
    if (x.fonte !== 'simulado') continue;
    if (!porSimulado.has(x.simulado)) porSimulado.set(x.simulado, []);
    porSimulado.get(x.simulado).push(x);
  }
  return [...porSimulado.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([numero, xs]) => ({ numero, titulo: `Simulado ${numero} – Elite Concurso`, refs: xs.sort((a, b) => a.n - b.n).map((x) => x.ref) }));
}

/** Sumário da apostila (sem o texto). */
export function sumarioApostila(concursoId) {
  if (concursoId !== ELITE_CONCURSO || !apostila) return null;
  return apostila.map((c) => ({ cap: c.cap, disciplina: c.disciplina, secoes: c.secoes.map(({ num, titulo, topicos }) => ({ num, titulo, topicos })) }));
}

/** Uma seção da apostila, com a anterior e a próxima. */
export function secaoApostila(concursoId, num) {
  if (concursoId !== ELITE_CONCURSO || !apostila) return null;
  const todas = apostila.flatMap((c) => c.secoes.map((s) => ({ ...s, disciplina: c.disciplina, cap: c.cap })));
  const i = todas.findIndex((s) => s.num === num);
  if (i < 0) return null;
  const resumo = (s) => (s ? { num: s.num, titulo: s.titulo, disciplina: s.disciplina } : null);
  return { ...todas[i], anterior: resumo(todas[i - 1]), proxima: resumo(todas[i + 1]) };
}

/** Seções da apostila ligadas a um subtópico do edital (pelo título). */
export function secoesDoTopico(concursoId, disciplina, tituloTopico) {
  if (concursoId !== ELITE_CONCURSO || !apostila) return [];
  const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
  const t = norm(tituloTopico);
  const cap = apostila.find((c) => c.disciplina === disciplina);
  if (!cap) return [];
  return cap.secoes.filter((s) => s.topicos.some((x) => norm(x) === t)).map((s) => ({ num: s.num, titulo: s.titulo, md: s.md }));
}
