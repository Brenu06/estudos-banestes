const L = ['A', 'B', 'C', 'D', 'E'];

/** Gerador pseudoaleatório com semente (o embaralhamento é sempre o mesmo para a mesma questão). */
function rng(seed) {
  let h = 2166136261;
  for (const ch of seed) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}
const numero = (t) => {
  const s = t.replace(/^R\$\s*/, '').replace(/[%.]$/, '').trim();
  if (!/^[\d.,/ ]+$/.test(s)) return null;
  if (s.includes('/')) { const [a, b] = s.split('/').map(Number); return a / b; }
  return Number(s.replace(/\./g, '').replace(',', '.'));
};

/**
 * Monta uma questão inédita no formato do banco. As alternativas são
 * reordenadas: numéricas em ordem crescente (como a FCC costuma fazer) e as
 * demais embaralhadas de forma fixa, para o gabarito não se concentrar numa letra.
 * Os comentários não devem citar letras de alternativas.
 */
export function q(id, disc, assunto, dif, enunciado, alternativas, gabarito, comentario) {
  if (alternativas.length !== 5) throw new Error(`Questão ${id}: precisa de 5 alternativas`);
  if (!L.includes(gabarito)) throw new Error(`Questão ${id}: gabarito inválido`);
  const certa = alternativas[L.indexOf(gabarito)];
  let ordem = [...alternativas];
  const nums = ordem.map(numero);
  if (nums.every((n) => n != null && !Number.isNaN(n))) {
    ordem = ordem.map((t, i) => [t, nums[i]]).sort((a, b) => a[1] - b[1]).map((x) => x[0]);
  } else {
    const r = rng(id);
    for (let i = ordem.length - 1; i > 0; i--) {
      const j = Math.floor(r() * (i + 1));
      [ordem[i], ordem[j]] = [ordem[j], ordem[i]];
    }
  }
  if (new Set(ordem).size !== 5) throw new Error(`Questão ${id}: alternativas repetidas`);
  return {
    id, disc, assunto, difficulty: dif,
    statement: enunciado.trim(),
    alternatives: ordem.map((text, i) => ({ letter: L[i], text: String(text).trim(), explanation: '' })),
    correct: L[ordem.indexOf(certa)],
    comment: comentario.trim(),
  };
}
