/**
 * Conversor do texto do conteúdo programático (edital) em hierarquia
 * Disciplina > Assunto > Subtópico.
 *
 * O texto original de cada item é preservado (sem resumir ou reescrever).
 * Formatos suportados:
 *  1. Itens numerados ("1 Assunto. 1.1 Subtópico. 1.1.1 ..."), em linhas
 *     separadas ou em um único parágrafo (formato comum da FCC/Cebraspe).
 *  2. Listas com marcadores ("-", "•", "*", "a)") em linhas.
 *  3. Texto corrido sem numeração: cada frase vira um assunto; quando a
 *     frase tem "Título: a; b; c", o trecho após os dois-pontos é dividido em
 *     subtópicos por ponto-e-vírgula (e, opcionalmente, por vírgula).
 */

const NUM_RE = /(?:^|\s)(\d{1,2}(?:\.\d{1,2})*)\.?\s+(?=[A-ZÁÉÍÓÚÂÊÔÃÕÇÀa-záéíóúâêôãõç"“(])/g;

const clean = (s) => s.replace(/\s+/g, ' ').trim().replace(/^[-–—•*;,.\s]+/, '').replace(/[;,\s]+$/, '');
const stripFinalDot = (s) => s.replace(/\.$/, '').trim();

export function normalize(s) {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

/** Tenta dividir um texto completo do edital nas disciplinas informadas. */
export function splitByDisciplines(text, names) {
  const norm = normalize(text);
  const found = [];
  for (const name of names) {
    const n = normalize(name);
    // aceita variações com "/" ou "e" e procura ocorrência seguida de ":" ou quebra de linha
    const candidates = [n, n.replace(/\//g, ' e '), n.replace(/\//g, ' / ')];
    let pos = -1;
    for (const c of candidates) {
      const re = new RegExp(c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*(:|\\n|\\.|-|–)', 'g');
      const m = re.exec(norm);
      if (m) {
        pos = m.index;
        found.push({ name, start: pos, contentStart: pos + m[0].length });
        break;
      }
    }
  }
  found.sort((a, b) => a.start - b.start);
  // O texto normalizado preserva o comprimento (NFD remove só diacríticos combinantes),
  // então mapeamos os índices de volta para o texto original.
  const map = buildIndexMap(text);
  const result = {};
  found.forEach((f, i) => {
    const end = i + 1 < found.length ? found[i + 1].start : norm.length;
    result[f.name] = text.slice(map(f.contentStart), map(end)).trim();
  });
  return { sections: result, missing: names.filter((n) => !(n in result)) };
}

function buildIndexMap(text) {
  // mapeia índice no texto normalizado -> índice no texto original
  const idx = [];
  let normPos = 0;
  const chars = [...text];
  let origPos = 0;
  let lastWasSpace = false;
  let started = false;
  for (const ch of chars) {
    const n = ch.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
    const isSpace = /\s/.test(ch);
    if (isSpace) {
      if (started && !lastWasSpace) {
        idx[normPos++] = origPos;
      }
      lastWasSpace = true;
    } else {
      for (let k = 0; k < n.length; k++) idx[normPos++] = origPos;
      lastWasSpace = false;
      started = true;
    }
    origPos += ch.length;
  }
  idx[normPos] = origPos;
  return (i) => (i >= idx.length ? text.length : idx[i] ?? text.length);
}

/**
 * Converte o texto de UMA disciplina em uma árvore de nós {title, code, children}.
 */
export function parseSyllabus(text, { splitCommas = false } = {}) {
  const src = text.replace(/\r/g, '').trim();
  if (!src) return [];

  const numbered = sequentialMatches(src);
  if (numbered.length >= 2) return parseNumbered(src, numbered);

  const lines = src.split('\n').map((l) => l.trim()).filter(Boolean);
  if (lines.length > 1 && lines.some((l) => /^([-–•*]|[a-z]\))\s+/i.test(l))) return parseBulleted(lines, splitCommas);

  return parseProse(src, splitCommas);
}

/**
 * Mantém apenas numerações que formam uma sequência válida (1, 1.1, 1.2, 2, ...),
 * ignorando números que fazem parte do texto (ex.: "Lei nº 9.613", "Resolução 4.893").
 */
function sequentialMatches(src) {
  const all = [...src.matchAll(NUM_RE)];
  const out = [];
  let prev = null;
  for (const m of all) {
    const code = m[1].split('.').map(Number);
    if (!prev) {
      if (code.length === 1 && code[0] === 1 && m.index <= 3) { out.push(m); prev = code; }
      continue;
    }
    if (isSuccessor(prev, code)) { out.push(m); prev = code; }
  }
  return out;
}
function isSuccessor(prev, code) {
  // filho: prev + [1]
  if (code.length === prev.length + 1 && code.slice(0, -1).every((v, i) => v === prev[i]) && code[code.length - 1] === 1) return true;
  // irmão em algum nível ancestral: mesmo prefixo, último incrementado em 1
  if (code.length <= prev.length) {
    const k = code.length - 1;
    return code.slice(0, k).every((v, i) => v === prev[i]) && code[k] === prev[k] + 1;
  }
  return false;
}

function parseNumbered(src, matches) {
  const items = matches.map((m, i) => {
    const start = m.index + m[0].length;
    const end = i + 1 < matches.length ? matches[i + 1].index : src.length;
    const code = m[1];
    return { code, depth: code.split('.').length - 1, title: stripFinalDot(clean(src.slice(start, end))) };
  });
  const roots = [];
  const stack = [];
  for (const it of items) {
    if (!it.title) continue;
    const node = { code: it.code, title: it.title, children: [] };
    while (stack.length && stack[stack.length - 1].depth >= it.depth) stack.pop();
    if (stack.length) stack[stack.length - 1].node.children.push(node);
    else roots.push(node);
    stack.push({ depth: it.depth, node });
  }
  return roots;
}

function parseBulleted(lines, splitCommas) {
  const roots = [];
  let current = null;
  for (const line of lines) {
    const bullet = line.match(/^([-–•*]|[a-z]\))\s+(.*)$/i);
    if (bullet && current) {
      current.children.push({ code: null, title: stripFinalDot(clean(bullet[2])), children: [] });
    } else {
      const parsed = parseProse(bullet ? bullet[2] : line, splitCommas);
      roots.push(...parsed);
      current = roots[roots.length - 1] || null;
    }
  }
  return roots;
}

function parseProse(src, splitCommas) {
  // divide em frases: ponto seguido de espaço e letra maiúscula (preserva "9.613", "nº", etc.)
  const sentences = src
    .replace(/\n+/g, ' ')
    .split(/(?<=[.;])\s+(?=[A-ZÁÉÍÓÚÂÊÔÃÕÇ"“(])/)
    .map((s) => stripFinalDot(clean(s)))
    .filter(Boolean);
  return sentences.map((s) => {
    const colon = s.indexOf(':');
    if (colon > 0 && colon < s.length - 1) {
      const head = s.slice(0, colon).trim();
      const rest = s.slice(colon + 1).trim();
      let parts = rest.split(/\s*;\s*/).map(clean).filter(Boolean);
      if (parts.length === 1 && splitCommas) parts = rest.split(/\s*,\s*(?![^()]*\))/).map(clean).filter(Boolean);
      if (parts.length > 1) {
        return { code: null, title: head, children: parts.map((p) => ({ code: null, title: stripFinalDot(p), children: [] })) };
      }
    }
    return { code: null, title: s, children: [] };
  });
}

/** Conta nós da árvore. */
export function countNodes(tree) {
  return tree.reduce((n, t) => n + 1 + countNodes(t.children || []), 0);
}
