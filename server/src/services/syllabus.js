/**
 * Conteúdo programático: leitura da árvore, importação e edição.
 */
import { readFileSync } from 'node:fs';
import { all, get, run, tx } from '../db.js';

export function disciplinesOf(concursoId) {
  return all('SELECT id, name, ordem FROM disciplines WHERE concurso_id = ? ORDER BY ordem', concursoId);
}

export function topicsOf(concursoId) {
  return all(
    'SELECT id, discipline_id, parent_id, code, title, ordem, depth, difficulty FROM topics WHERE concurso_id = ? ORDER BY discipline_id, ordem',
    concursoId
  );
}

/** Tópicos "folha" (sem filhos): são as unidades de estudo distribuídas no cronograma. */
export function leafTopics(concursoId) {
  return all(
    `SELECT t.*, d.ordem AS disc_ordem, d.name AS discipline_name FROM topics t
     JOIN disciplines d ON d.id = t.discipline_id
     WHERE t.concurso_id = ? AND NOT EXISTS (SELECT 1 FROM topics c WHERE c.parent_id = t.id)
     ORDER BY d.ordem, t.ordem`,
    concursoId
  );
}

/** Caminho completo de um tópico (Assunto > Subtópico) */
export function topicPath(topicId) {
  const parts = [];
  let t = get('SELECT id, parent_id, title, code, discipline_id FROM topics WHERE id = ?', topicId);
  const first = t;
  while (t) {
    parts.unshift(t.title);
    t = t.parent_id ? get('SELECT id, parent_id, title, code FROM topics WHERE id = ?', t.parent_id) : null;
  }
  return { path: parts, topic: first };
}

/**
 * Substitui o conteúdo programático de uma disciplina pela árvore informada.
 * Atenção: remove os tópicos anteriores (e o progresso vinculado a eles).
 */
export function replaceDisciplineTree(concursoId, disciplineId, tree) {
  const disc = get('SELECT id FROM disciplines WHERE id = ? AND concurso_id = ?', disciplineId, concursoId);
  if (!disc) throw new Error('Disciplina não encontrada neste concurso');
  return tx(() => {
    run('DELETE FROM topics WHERE discipline_id = ?', disciplineId);
    const ins = 'INSERT INTO topics (concurso_id, discipline_id, parent_id, code, title, ordem, depth, difficulty) VALUES (?, ?, ?, ?, ?, ?, ?, ?)';
    let ordem = 0;
    let count = 0;
    const walk = (nodes, parentId, depth) => {
      for (const n of nodes) {
        const title = String(n.title || '').trim();
        if (!title) continue;
        const r = run(ins, concursoId, disciplineId, parentId, n.code || null, title, ++ordem, depth, Number(n.difficulty) || 2);
        count++;
        if (n.children?.length) walk(n.children, Number(r.lastInsertRowid), depth + 1);
      }
    };
    walk(tree, null, 0);
    return count;
  });
}

export function addTopic(concursoId, { disciplineId, parentId, title, code, difficulty }) {
  const disc = get('SELECT id FROM disciplines WHERE id = ? AND concurso_id = ?', disciplineId, concursoId);
  if (!disc) throw new Error('Disciplina inválida');
  let depth = 0;
  if (parentId) {
    const p = get('SELECT depth FROM topics WHERE id = ? AND discipline_id = ?', parentId, disciplineId);
    if (!p) throw new Error('Tópico pai inválido');
    depth = p.depth + 1;
  }
  const maxOrd = get('SELECT COALESCE(MAX(ordem), 0) AS m FROM topics WHERE discipline_id = ?', disciplineId).m;
  // insere logo após o último descendente do pai, mantendo a ordem hierárquica
  let ordem = maxOrd + 1;
  if (parentId) {
    const last = lastDescendantOrdem(parentId);
    ordem = last + 1;
    run('UPDATE topics SET ordem = ordem + 1 WHERE discipline_id = ? AND ordem >= ?', disciplineId, ordem);
  }
  const r = run(
    'INSERT INTO topics (concurso_id, discipline_id, parent_id, code, title, ordem, depth, difficulty) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    concursoId, disciplineId, parentId || null, code || null, title.trim(), ordem, depth, Number(difficulty) || 2
  );
  return Number(r.lastInsertRowid);
}

function lastDescendantOrdem(topicId) {
  const t = get('SELECT ordem FROM topics WHERE id = ?', topicId);
  let max = t.ordem;
  for (const c of all('SELECT id FROM topics WHERE parent_id = ?', topicId)) max = Math.max(max, lastDescendantOrdem(c.id));
  return max;
}

export function updateTopic(concursoId, topicId, { title, code, difficulty }) {
  const t = get('SELECT id FROM topics WHERE id = ? AND concurso_id = ?', topicId, concursoId);
  if (!t) throw new Error('Tópico não encontrado');
  if (title !== undefined) run('UPDATE topics SET title = ? WHERE id = ?', String(title).trim(), topicId);
  if (code !== undefined) run('UPDATE topics SET code = ? WHERE id = ?', code || null, topicId);
  if (difficulty !== undefined) run('UPDATE topics SET difficulty = ? WHERE id = ?', Math.min(3, Math.max(1, Number(difficulty) || 2)), topicId);
}

export function deleteTopic(concursoId, topicId) {
  run('DELETE FROM topics WHERE id = ? AND concurso_id = ?', topicId, concursoId);
}

/** Exporta a árvore de uma disciplina (para backup / JSON). */
export function exportTree(concursoId) {
  const discs = disciplinesOf(concursoId);
  const topics = topicsOf(concursoId);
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
export function restoreOfficial(concursoId, disciplineIds = []) {
  const data = officialSyllabus(concursoId);
  if (!data) throw new Error('Conteúdo oficial não disponível para este concurso');
  let total = 0;
  for (const d of disciplinesOf(concursoId)) {
    if (disciplineIds.length && !disciplineIds.includes(d.id)) continue;
    const off = data.disciplinas.find((x) => x.discipline === d.name);
    if (off) total += replaceDisciplineTree(concursoId, d.id, off.topics);
  }
  return total;
}
