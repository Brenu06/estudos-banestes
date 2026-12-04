/**
 * Definição dos dois concursos cadastrados na plataforma.
 *
 * IMPORTANTE (regras do projeto):
 *  - Os dois concursos são completamente independentes: cada disciplina,
 *    tópico, questão, cronograma, simulado e revisão pertence a UM concurso.
 *  - Nomes das disciplinas: conforme lista fornecida pelo candidato.
 *  - Conteúdo programático (tópicos/subtópicos): NÃO é inventado aqui.
 *    Ele é cadastrado a partir do texto oficial do edital, colado pelo
 *    usuário na página "Edital" (ver services/syllabusParser.js) ou
 *    importado via arquivo JSON em server/src/data/syllabus/<concurso>.json.
 *  - Estrutura da prova (nº de questões, pesos, duração, critérios de
 *    aprovação): fica `null` até ser cadastrada pelo usuário conforme o
 *    edital. Nada disso é presumido pelo sistema.
 */
export const CONCURSOS = {
  tecnico: {
    id: 'tecnico',
    nome: 'Técnico Bancário',
    nomeCompleto: 'Técnico Bancário – BANESTES',
    descricao:
      'Cargo de nível médio. Atendimento, produtos e serviços bancários, vendas e negociação, ' +
      'conhecimentos bancários e securitários, matemática financeira e informática.',
    banca: 'FCC',
    // Data informada pelo candidato (configurável em Configurações).
    dataProvaPadrao: '2027-01-24',
    disciplinas: [
      'Língua Portuguesa',
      'Ética, Compliance e ESG',
      'Matemática/Raciocínio Lógico e Quantitativo',
      'Atualidades do Mercado Financeiro',
      'Conhecimentos Bancários/Securitários',
      'Matemática Financeira',
      'Noções de Probabilidade e Estatística',
      'Noções de Informática e Comportamentos Digitais',
      'Vendas, Negociação e Atendimento',
    ],
  },
  analista: {
    id: 'analista',
    nome: 'Analista de Desenvolvimento de Sistemas',
    nomeCompleto: 'Analista de TI – Desenvolvimento de Sistemas – BANESTES',
    descricao:
      'Cargo de nível superior na área de Tecnologia da Informação. Engenharia de software, programação, ' +
      'banco de dados, arquitetura, DevOps, redes, segurança e computação em nuvem.',
    banca: 'FCC',
    // Data divulgada em notícias sobre o edital de nível superior — CONFIRMAR no edital
    // oficial e ajustar em Configurações.
    dataProvaPadrao: '2027-02-21',
    disciplinas: [
      'Língua Portuguesa',
      'Raciocínio Lógico e Estatística',
      'Atualidades do Mercado Financeiro',
      'Ética, Compliance e ESG',
      'Processo de Desenvolvimento de Software',
      'Gestão e Governança de Tecnologia da Informação',
      'Programação',
      'Banco de Dados',
      'Desenvolvimento de Aplicações Web e Mobile',
      'Arquitetura de Sistemas',
      'DevOps e DevSecOps',
      'Sistemas Operacionais',
      'Redes de Computadores',
      'Serviços e Gerenciamento de Redes',
      'Segurança da Informação',
      'Computação em Nuvem',
    ],
  },
};

export const CONCURSO_IDS = Object.keys(CONCURSOS);

export function getConcurso(id) {
  return CONCURSOS[id] || null;
}
