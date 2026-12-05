/**
 * Banco de questões INÉDITAS da plataforma, escritas no estilo da FCC
 * (banca dos dois concursos). NÃO são questões oficiais: nenhuma foi
 * aplicada em prova. Ficam marcadas com origin = 'inedita_fcc'.
 *
 * Formato de cada questão (função q):
 *   id      identificador estável (não reutilizar; é usado para não duplicar)
 *   disc    chave da disciplina (ver DISC abaixo) ou nome exato da disciplina
 *   assunto trecho do título do subtópico do edital (sem acento/maiúscula)
 *   dif     1 fácil · 2 médio · 3 difícil
 *   enunciado, alternativas (5, de A a E), gabarito, comentário
 */
import { readFileSync } from 'node:fs';
import comum from './comum.js';
import tecnico from './tecnico.js';
import analista from './analista.js';

/** Disciplinas equivalentes nos dois concursos. */
const DISC = {
  tecnico: {
    RL: 'Matemática/Raciocínio Lógico e Quantitativo',
    MF: 'Matemática Financeira',
    EST: 'Noções de Probabilidade e Estatística',
  },
  analista: {
    RL: 'Raciocínio Lógico e Estatística',
    MF: 'Raciocínio Lógico e Estatística',
    EST: 'Raciocínio Lógico e Estatística',
  },
};

export function questoesDoConcurso(concursoId) {
  const lista = [...comum, ...(concursoId === 'tecnico' ? tecnico : analista)];
  return lista.map((x) => ({ ...x, discipline: DISC[concursoId]?.[x.disc] || x.disc }));
}

export const SOURCE_PREFIX = 'Banco da plataforma #';

/**
 * Questões OFICIAIS de provas anteriores do BANESTES (FGV), com o gabarito
 * definitivo da banca. Geradas a partir dos cadernos de prova publicados
 * em conhecimento.fgv.br; anuladas e questões que dependem de figura ficaram de fora.
 */
const oficiais = JSON.parse(readFileSync(new URL('./oficiais.json', import.meta.url), 'utf8'));

export function oficiaisDoConcurso(concursoId) {
  return oficiais
    .filter((x) => x.discs[concursoId])
    .map((x) => {
      const [disc, assunto] = x.discs[concursoId];
      return { ...x, discipline: DISC[concursoId]?.[disc] || disc, assunto };
    });
}
