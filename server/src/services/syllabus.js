/**
 * Conteúdo programático: leitura da árvore, importação e edição.
 */
import { readFileSync } from 'node:fs';
import { all, get, run, tx, batch, topicTreeStatements, topicCleanupStatements, nextTopicId, relinkPlatformQuestions } from '../db.js';

export async function disciplinesOf(concursoId) {
  return await all('SELECT id, name, ordem FROM disciplines WHERE concurso_id = ? ORDER BY ordem', concursoId);
}

export async function topicsOf(concursoId) {
  return await all(
    'SELECT id, discipline_id, parent_id, code, title, ordem, depth, difficulty FROM topics WHERE concurso_id = ? ORDER BY discipline_id, ordem',
    concursoId
  );
}

/** Tópicos "folha" (sem filhos): são as unidades de estudo distribuídas no cronograma. */
export async function leafTopics(concursoId) {
  return await all(
    `SELECT t.*, d.ordem AS disc_ordem, d.name AS discipline_name FROM topics t
     JOIN disciplines d ON d.id = t.discipline_id
     WHERE t.concurso_id = ? AND NOT EXISTS (SELECT 1 FROM topics c WHERE c.parent_id = t.id)
     ORDER BY d.ordem, t.ordem`,
    concursoId
  );
}

/** Caminho completo de um tópico (Assunto > Subtópico) */
export async function topicPath(topicId) {
  const parts = [];
  let t = await get('SELECT id, parent_id, title, code, discipline_id FROM topics WHERE id = ?', topicId);
  const first = t;
  while (t) {
    parts.unshift(t.title);
    t = t.parent_id ? await get('SELECT id, parent_id, title, code FROM topics WHERE id = ?', t.parent_id) : null;
  }
  return { path: parts, topic: first };
}

/**
 * Substitui o conteúdo programático de uma disciplina pela árvore informada.
 * Atenção: remove os tópicos anteriores (e o progresso vinculado a eles).
 */
export async function replaceDisciplineTree(concursoId, disciplineId, tree) {
  const disc = await get('SELECT id FROM disciplines WHERE id = ? AND concurso_id = ?', disciplineId, concursoId);
  if (!disc) throw new Error('Disciplina não encontrada neste concurso');
  const count = await tx(async () => {
    const old = (await all('SELECT id FROM topics WHERE discipline_id = ?', disciplineId)).map((t) => t.id);
    await batch(topicCleanupStatements(old));
    await run('DELETE FROM topics WHERE discipline_id = ?', disciplineId);
    const stmts = topicTreeStatements(concursoId, disciplineId, tree, await nextTopicId());
    await batch(stmts);
    return stmts.length;
  });
  await relinkPlatformQuestions(concursoId);
  return count;
}

export async function addTopic(concursoId, { disciplineId, parentId, title, code, difficulty }) {
  const disc = await get('SELECT id FROM disciplines WHERE id = ? AND concurso_id = ?', disciplineId, concursoId);
  if (!disc) throw new Error('Disciplina inválida');
  let depth = 0;
  if (parentId) {
    const p = await get('SELECT depth FROM topics WHERE id = ? AND discipline_id = ?', parentId, disciplineId);
    if (!p) throw new Error('Tópico pai inválido');
    depth = p.depth + 1;
  }
  const maxOrd = (await get('SELECT COALESCE(MAX(ordem), 0) AS m FROM topics WHERE discipline_id = ?', disciplineId)).m;
  // insere logo após o último descendente do pai, mantendo a ordem hierárquica
  let ordem = maxOrd + 1;
  if (parentId) {
    const last = await lastDescendantOrdem(parentId);
    ordem = last + 1;
    await run('UPDATE topics SET ordem = ordem + 1 WHERE discipline_id = ? AND ordem >= ?', disciplineId, ordem);
  }
  const r = await run(
    'INSERT INTO topics (concurso_id, discipline_id, parent_id, code, title, ordem, depth, difficulty) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    concursoId, disciplineId, parentId || null, code || null, title.trim(), ordem, depth, Number(difficulty) || 2
  );
  return Number(r.lastInsertRowid);
}

async function lastDescendantOrdem(topicId) {
  const t = await get('SELECT ordem FROM topics WHERE id = ?', topicId);
  let max = t.ordem;
  for (const c of await all('SELECT id FROM topics WHERE parent_id = ?', topicId)) max = Math.max(max, await lastDescendantOrdem(c.id));
  return max;
}

export async function updateTopic(concursoId, topicId, { title, code, difficulty }) {
  const t = await get('SELECT id FROM topics WHERE id = ? AND concurso_id = ?', topicId, concursoId);
  if (!t) throw new Error('Tópico não encontrado');
  if (title !== undefined) await run('UPDATE topics SET title = ? WHERE id = ?', String(title).trim(), topicId);
  if (code !== undefined) await run('UPDATE topics SET code = ? WHERE id = ?', code || null, topicId);
  if (difficulty !== undefined) await run('UPDATE topics SET difficulty = ? WHERE id = ?', Math.min(3, Math.max(1, Number(difficulty) || 2)), topicId);
}

export async function deleteTopic(concursoId, topicId) {
  const ids = (await all(
    `WITH RECURSIVE sub(id) AS (SELECT id FROM topics WHERE id = ? AND concurso_id = ?
       UNION ALL SELECT t.id FROM topics t JOIN sub ON t.parent_id = sub.id) SELECT id FROM sub`, topicId, concursoId
  )).map((t) => t.id);
  if (!ids.length) return;
  await tx(async () => {
    await batch(topicCleanupStatements(ids));
    await batch([...ids].reverse().map((id) => ['DELETE FROM topics WHERE id = ?', id]));
  });
}

/** Exporta a árvore de uma disciplina (para backup / JSON). */
export async function exportTree(concursoId) {
  const discs = await disciplinesOf(concursoId);
  const topics = await topicsOf(concursoId);
  const build = (discId, parentId) =>
    topics
      .filter((t) => t.discipline_id === discId && (t.parent_id || null) === parentId)
      .map((t) => ({ code: t.code, title: t.title, difficulty: t.difficulty, children: build(discId, t.id) }));
  return discs.map((d) => ({ discipline: d.name, topics: build(d.id, null) }));
}

/** Conteúdo programático oficial (Anexo IV do edital) — data/syllabus/<concurso>.json */
export function officialSyllabus(concursoId) {
  const file = new URL(`../data/syllabus/${concursoId}.json`, import.meta.url);
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

/** Recarrega o texto oficial do edital nas disciplinas indicadas (todas, se vazio). */
export async function restoreOfficial(concursoId, disciplineIds = []) {
  const data = await officialSyllabus(concursoId);
  if (!data) throw new Error('Conteúdo oficial não disponível para este concurso');
  let total = 0;
  for (const d of await disciplinesOf(concursoId)) {
    if (disciplineIds.length && !disciplineIds.includes(d.id)) continue;
    const off = data.disciplinas.find((x) => x.discipline === d.name);
    if (off) total += await replaceDisciplineTree(concursoId, d.id, off.topics);
  }
  return total;
}
