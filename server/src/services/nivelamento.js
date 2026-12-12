/**
 * SIMULADO DE NIVELAMENTO
 *
 * Diagnóstico curto: poucas questões por disciplina, espalhadas pelos grandes
 * assuntos do edital. O resultado classifica cada disciplina (forte / médio /
 * fraco) e marca os subtópicos que tiveram questão certa ou errada.
 *
 * Quando o candidato escolhe o cronograma personalizado (Configurações ›
 * modoCronograma = 'nivelamento'), o planejador usa esse diagnóstico:
 *  - conteúdo dominado  → só uma revisão rápida com questões;
 *  - conteúdo médio     → estudo normal;
 *  - conteúdo fraco     → estudo reforçado (mais tempo).
 */
import { all, get } from '../db.js';

/** Tamanho aproximado do simulado (total de questões); dividido entre as disciplinas. */
export const TAMANHOS = { rapido: 18, padrao: 30, detalhado: 45 };
export const MIN_POR_QUESTAO = 3;
export const porDisciplinaPara = (tamanho, nDisciplinas) =>
  Math.min(5, Math.max(1, Math.round((TAMANHOS[tamanho] || TAMANHOS.padrao) / Math.max(1, nDisciplinas))));

/** Faixas de domínio por disciplina (% de acertos no nivelamento). */
export function nivelDisciplina(acertos, total) {
  if (!total) return 'sem_dados';
  const pct = (acertos / total) * 100;
  if (pct >= 70) return 'forte';
  if (pct >= 40) return 'medio';
  return 'fraco';
}

export const NIVEL_LABEL = { forte: 'Domínio bom', medio: 'Domínio médio', fraco: 'Precisa de reforço', sem_dados: 'Sem questões no banco' };

const shuffle = (a) => {
  const arr = [...a];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
};

/**
 * Escolhe `porDisciplina` questões de cada disciplina, cobrindo o maior número
 * possível de assuntos diferentes (tópicos de primeiro nível) e dando
 * preferência a questões de dificuldade média e ainda não resolvidas.
 */
export async function pickNivelamento(userId, concursoId, porDisciplina) {
  const topics = await all('SELECT id, parent_id FROM topics WHERE concurso_id = ?', concursoId);
  const parent = new Map(topics.map((t) => [t.id, t.parent_id]));
  const root = (id) => {
    let cur = id;
    for (let i = 0; i < 20 && parent.get(cur); i++) cur = parent.get(cur);
    return cur;
  };
  const discs = await all('SELECT id, name FROM disciplines WHERE concurso_id = ? ORDER BY ordem', concursoId);
  const rows = await all(
    `SELECT q.id, q.discipline_id, q.topic_id, q.difficulty,
       NOT EXISTS (SELECT 1 FROM answers a WHERE a.question_id = q.id AND a.user_id = ?) AS nova
     FROM questions q WHERE q.concurso_id = ? AND COALESCE(q.source_ref, '') NOT LIKE ?`,
    userId, concursoId, 'Elite Concurso · Simulado %'
  );
  const ids = [];
  const semQuestoes = [];
  for (const d of discs) {
    const pool = shuffle(rows.filter((r) => r.discipline_id === d.id))
      .sort((a, b) => (b.topic_id ? 1 : 0) - (a.topic_id ? 1 : 0) || b.nova - a.nova || (a.difficulty === 2 ? 0 : 1) - (b.difficulty === 2 ? 0 : 1));
    if (!pool.length) { semQuestoes.push(d.name); continue; }
    const usedRoots = new Set();
    const usedTopics = new Set();
    const chosen = [];
    const take = (pred) => {
      for (const q of pool) {
        if (chosen.length >= porDisciplina) return;
        if (chosen.includes(q) || !pred(q)) continue;
        chosen.push(q);
        if (q.topic_id) { usedRoots.add(root(q.topic_id)); usedTopics.add(q.topic_id); }
      }
    };
    take((q) => q.topic_id && !usedRoots.has(root(q.topic_id))); // um assunto diferente por questão
    take((q) => q.topic_id && !usedTopics.has(q.topic_id)); // depois, subtópicos diferentes
    take(() => true);
    ids.push(...chosen.map((q) => q.id));
  }
  return { ids, semQuestoes };
}

/** Monta o diagnóstico a partir das respostas do simulado de nivelamento. */
export function diagnostico(porDisciplina, respostas, todasDisciplinas) {
  const disciplinas = todasDisciplinas.map((d) => {
    const r = porDisciplina.find((x) => x.discipline_id === d.id);
    const acertos = r?.acertos || 0;
    const total = r?.total || 0;
    const nivel = nivelDisciplina(acertos, total);
    return { discipline_id: d.id, discipline: d.name, acertos, total, pct: total ? Math.round((acertos / total) * 100) : null, nivel };
  });
  // subtópico → true (acertou) / false (errou ou deixou em branco)
  const topicos = {};
  for (const r of respostas) {
    if (!r.topic_id) continue;
    topicos[r.topic_id] = topicos[r.topic_id] === false ? false : !!r.correct;
  }
  return { disciplinas, topicos };
}

/** Último nivelamento concluído (ou null) e, se houver, o que está em andamento. */
export async function ultimoNivelamento(userId, concursoId) {
  const s = await get(
    `SELECT id, finished_at, result FROM simulados WHERE user_id = ? AND concurso_id = ? AND kind = 'nivelamento' AND finished_at IS NOT NULL ORDER BY finished_at DESC, id DESC LIMIT 1`,
    userId, concursoId
  );
  const andamento = await get(
    `SELECT id FROM simulados WHERE user_id = ? AND concurso_id = ? AND kind = 'nivelamento' AND finished_at IS NULL ORDER BY id DESC LIMIT 1`,
    userId, concursoId
  );
  const res = s ? JSON.parse(s.result) : null;
  return {
    ultimo: res?.nivelamento ? { id: s.id, finished_at: s.finished_at, pct: res.pct, acertos: res.acertos, total: res.total, ...res.nivelamento } : null,
    emAndamento: andamento?.id || null,
  };
}

/**
 * Modo de estudo de cada subtópico segundo o nivelamento:
 *  'revisao' (domínio comprovado), 'normal' ou 'reforco'.
 */
export function modoDoSubtopico(nivel, leaf) {
  const disc = nivel.disciplinas.find((d) => d.discipline_id === leaf.discipline_id);
  const n = disc?.nivel || 'sem_dados';
  const t = nivel.topicos[leaf.id];
  if (n === 'forte') return t === false ? 'normal' : 'revisao';
  if (n === 'medio') return t === true ? 'revisao' : t === false ? 'reforco' : 'normal';
  if (n === 'fraco') return t === true ? 'normal' : 'reforco';
  return t === true ? 'revisao' : t === false ? 'reforco' : 'normal';
}
