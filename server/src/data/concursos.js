/**
 * Definição dos dois concursos cadastrados na plataforma, com os dados
 * OFICIAIS extraídos dos editais (Fundação Carlos Chagas):
 *
 *  - tecnico  → Edital nº 01/2026 – BANESTES (14/10/2026),
 *               cargo TB – Técnico Bancário (nível médio).
 *  - analista → Edital nº 01/2027 – BANESTES (revisado em 10/11/2026),
 *               cargo 04 – Analista de Tecnologia da Informação –
 *               Desenvolvimento de Sistemas (nível superior).
 *
 * Os dois concursos são completamente independentes. O conteúdo
 * programático completo (Anexo IV de cada edital) está em
 * data/syllabus/<id>.json, gerado por scripts/build-syllabus.js a partir da
 * transcrição literal do edital.
 *
 * Nada aqui é presumido: número de questões, pesos, duração, critérios de
 * aprovação, desempate e datas são os do edital, com a referência do item.
 */

const CRITERIOS_COMUNS = [
  'As Provas Objetivas de Conhecimentos Gerais e de Conhecimentos Específicos têm caráter habilitatório e classificatório e são avaliadas, cada uma, na escala de 0 (zero) a 10 (dez).',
  'A nota das Provas Objetivas corresponde à média aritmética ponderada das notas obtidas em cada prova, na escala de 0 a 10, atribuindo-se peso 1 à prova de Conhecimentos Gerais e peso 2 à prova de Conhecimentos Específicos.',
  'A nota mínima estabelecida para aprovação de todos os candidatos é igual ou superior a 6,00 (seis).',
  'Os candidatos não habilitados nas Provas Objetivas são excluídos do Concurso.',
  'Desempate, sucessivamente: Estatuto da Pessoa Idosa (art. 27, parágrafo único, da Lei nº 10.741/2003); maior número de acertos na Prova de Conhecimentos Específicos; maior número de acertos em Língua Portuguesa; maior idade; exercício efetivo da função de jurado.',
  'Questões objetivas de múltipla escolha com cinco alternativas cada. Duração das provas: 4 horas. Saída do local de provas permitida somente após decorridas 3 (três) horas do início.',
];

export const CONCURSOS = {
  tecnico: {
    id: 'tecnico',
    nome: 'Técnico Bancário',
    nomeCompleto: 'Técnico Bancário – BANESTES',
    orgao: 'BANESTES – Banco do Estado do Espírito Santo',
    edital: 'Edital nº 01/2026 de Abertura de Inscrições (14/10/2026)',
    cargo: 'TB – Técnico Bancário',
    nivel: 'Nível médio',
    descricao:
      'Cargo de nível médio do BANESTES: atendimento, produtos e serviços bancários, vendas e negociação. ' +
      'Cadastro de reserva de 866 vagas em 34 polos de classificação, 30 h semanais, remuneração de R$ 4.552,43.',
    banca: 'FCC',
    bancaNome: 'Fundação Carlos Chagas (FCC)',
    dataProvaPadrao: '2027-01-24',
    turnoProva: 'manhã',
    cidadesProva: ['Vitória', 'São Mateus', 'Cachoeiro de Itapemirim'],
    vagas: 'Cadastro de reserva: 866 em 34 polos (TB01 a TB34; 562 ampla concorrência, 88 PcD, 172 negros, 44 indígenas) – Vitória (TB04): 400',
    remuneracao: 'R$ 4.552,43 (salário base R$ 3.641,95 + gratificação de 25%)',
    disciplinas: [
      'Língua Portuguesa',
      'Matemática/Raciocínio Lógico e Quantitativo',
      'Atualidades do Mercado Financeiro',
      'Ética, Compliance e ESG',
      'Conhecimentos Bancários/Securitários',
      'Matemática Financeira',
      'Noções de Probabilidade e Estatística',
      'Noções de Informática e Comportamentos Digitais',
      'Vendas, Negociação e Atendimento',
    ],
    prova: {
      fonte: 'Edital nº 01/2026 – BANESTES, Capítulos 8 e 10 (itens 8.1, 8.2 e 10.1 a 10.5)',
      duracaoMin: 240,
      alternativas: 5,
      escala: 10,
      notaMinima: 6,
      provas: [
        {
          nome: 'Conhecimentos Gerais',
          peso: 1,
          questoes: 30,
          disciplinas: [
            { nome: 'Língua Portuguesa', questoes: 10 },
            { nome: 'Matemática/Raciocínio Lógico e Quantitativo', questoes: 10 },
            { nome: 'Atualidades do Mercado Financeiro', questoes: 5 },
            { nome: 'Ética, Compliance e ESG', questoes: 5 },
          ],
        },
        {
          nome: 'Conhecimentos Específicos',
          peso: 2,
          questoes: 40,
          disciplinas: [
            { nome: 'Conhecimentos Bancários/Securitários', questoes: 15 },
            { nome: 'Matemática Financeira', questoes: 5 },
            { nome: 'Noções de Probabilidade e Estatística', questoes: 5 },
            { nome: 'Noções de Informática e Comportamentos Digitais', questoes: 5 },
            { nome: 'Vendas, Negociação e Atendimento', questoes: 10 },
          ],
        },
      ],
      criterios: CRITERIOS_COMUNS,
    },
    // Anexo V – Cronograma das provas e publicações (sujeito a alterações)
    cronograma: [
      { inicio: '2026-10-19', fim: '2026-10-21', evento: 'Solicitação de isenção do pagamento do valor de inscrição' },
      { inicio: '2026-10-19', fim: '2026-11-17', evento: 'Período de inscrições (exclusivamente via internet)', destaque: true },
      { inicio: '2026-11-04', evento: 'Divulgação dos pedidos de isenção deferidos e indeferidos' },
      { inicio: '2026-11-05', fim: '2026-11-06', evento: 'Prazo para recurso quanto ao resultado dos pedidos de isenção' },
      { inicio: '2026-11-13', evento: 'Divulgação dos pedidos de isenção após análise de recursos' },
      { inicio: '2026-11-18', evento: 'Último dia para pagamento do valor da inscrição' },
      { inicio: '2026-12-02', evento: 'Divulgação das vagas reservadas e condições especiais deferidas' },
      { inicio: '2026-12-03', fim: '2026-12-04', evento: 'Prazo para recurso quanto ao indeferimento das vagas reservadas e condições especiais' },
      { inicio: '2026-12-09', evento: 'Divulgação das vagas reservadas e condições especiais após análise de recursos' },
      { inicio: '2026-12-17', evento: 'Publicação do Edital de Convocação para as Provas Objetivas' },
      { inicio: '2027-01-24', evento: 'Aplicação das Provas Objetivas (manhã)', destaque: true, prova: true },
      { inicio: '2027-01-25', evento: 'Divulgação do gabarito e das questões das Provas Objetivas (a partir das 17h)' },
      { inicio: '2027-01-26', fim: '2027-01-27', evento: 'Prazo para recursos quanto aos gabaritos e questões' },
      { inicio: '2027-03-01', evento: 'Publicação do Resultado Preliminar das Provas Objetivas', destaque: true },
      { inicio: '2027-03-02', fim: '2027-03-03', evento: 'Vista das folhas de respostas e prazo para recursos quanto aos resultados preliminares' },
      { inicio: '2027-03-11', evento: 'Publicação do Edital de Resultado Definitivo das Provas Objetivas', destaque: true },
      { inicio: '2027-03-17', fim: '2027-03-18', evento: 'Avaliação Biopsicossocial – candidatos com deficiência' },
      { inicio: '2027-03-19', fim: '2027-03-22', evento: 'Comissão de Heteroidentificação' },
      { inicio: '2027-04-01', evento: 'Resultado preliminar da Avaliação Biopsicossocial e da Comissão de Heteroidentificação' },
      { inicio: '2027-04-02', fim: '2027-04-05', evento: 'Prazo para recursos quanto à Avaliação Biopsicossocial e à Heteroidentificação' },
      { inicio: '2027-04-29', evento: 'Resultado da Avaliação Biopsicossocial e da Heteroidentificação e RESULTADO FINAL', destaque: true },
    ],
    fonteCronograma: 'Edital nº 01/2026 – BANESTES, Anexo V (cronograma sujeito a alterações)',
  },
  analista: {
    id: 'analista',
    nome: 'Analista de TI – Desenvolvimento de Sistemas',
    nomeCompleto: 'Analista de Tecnologia da Informação – Desenvolvimento de Sistemas – BANESTES',
    orgao: 'BANESTES – Banco do Estado do Espírito Santo',
    edital: 'Edital nº 01/2027 de Abertura de Inscrições (revisado em 10/11/2026)',
    cargo: '04 – Analista de Tecnologia da Informação – Desenvolvimento de Sistemas',
    nivel: 'Nível superior',
    descricao:
      'Cargo de nível superior na área de Tecnologia da Informação do BANESTES. Cadastro de reserva de 440 vagas, ' +
      '30 h semanais, remuneração de R$ 6.393,38, lotação em Vitória-ES.',
    banca: 'FCC',
    bancaNome: 'Fundação Carlos Chagas (FCC)',
    dataProvaPadrao: '2027-02-21',
    turnoProva: 'manhã',
    cidadesProva: ['Vitória', 'São Mateus', 'Cachoeiro de Itapemirim'],
    vagas: 'Cadastro de reserva: 440 (242 ampla concorrência, 44 PcD, 88 negros, 22 indígenas, 44 hipossuficientes)',
    remuneracao: 'R$ 6.393,38 (salário base R$ 5.114,70 + gratificação de 25%)',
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
      'Inglês Técnico',
    ],
    prova: {
      fonte: 'Edital nº 01/2027 – BANESTES, Capítulos 9 e 11 (itens 9.1, 9.2 e 11.1 a 11.5)',
      duracaoMin: 240,
      alternativas: 5,
      escala: 10,
      notaMinima: 6,
      provas: [
        {
          nome: 'Conhecimentos Gerais',
          peso: 1,
          questoes: 30,
          disciplinas: [
            { nome: 'Língua Portuguesa', questoes: 10 },
            { nome: 'Raciocínio Lógico e Estatística', questoes: 10 },
            { nome: 'Atualidades do Mercado Financeiro', questoes: 5 },
            { nome: 'Ética, Compliance e ESG', questoes: 5 },
          ],
        },
        {
          nome: 'Conhecimentos Específicos',
          peso: 2,
          questoes: 50,
          // O edital NÃO divide as 50 questões entre as disciplinas específicas.
          disciplinas: [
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
            'Inglês Técnico',
          ].map((nome) => ({ nome, questoes: null })),
          observacao: 'O edital não especifica quantas das 50 questões cabem a cada assunto; no simulado completo elas são sorteadas entre todas as disciplinas específicas.',
        },
      ],
      criterios: CRITERIOS_COMUNS,
    },
    cronograma: [
      { inicio: '2026-11-12', fim: '2026-11-14', evento: 'Solicitação de isenção do pagamento do valor de inscrição' },
      { inicio: '2026-11-12', fim: '2026-12-11', evento: 'Período de inscrições (exclusivamente via internet)', destaque: true },
      { inicio: '2026-11-30', evento: 'Divulgação dos pedidos de isenção deferidos e indeferidos' },
      { inicio: '2026-12-01', fim: '2026-12-02', evento: 'Prazo para recurso quanto ao resultado dos pedidos de isenção' },
      { inicio: '2026-12-09', evento: 'Divulgação dos pedidos de isenção após análise de recursos' },
      { inicio: '2026-12-14', evento: 'Último dia para pagamento do valor da inscrição' },
      { inicio: '2027-01-15', evento: 'Divulgação das vagas reservadas e condições especiais deferidas' },
      { inicio: '2027-01-18', fim: '2027-01-19', evento: 'Prazo para recurso quanto ao indeferimento das vagas reservadas e condições especiais' },
      { inicio: '2027-01-22', evento: 'Divulgação das vagas reservadas e condições especiais após análise de recursos' },
      { inicio: '2027-02-01', evento: 'Publicação do Edital de Convocação para as Provas Objetivas' },
      { inicio: '2027-02-21', evento: 'Aplicação das Provas Objetivas (manhã)', destaque: true, prova: true },
      { inicio: '2027-02-22', evento: 'Divulgação do gabarito e das questões das Provas Objetivas (a partir das 17h)' },
      { inicio: '2027-02-23', fim: '2027-02-24', evento: 'Prazo para recursos quanto aos gabaritos e questões' },
      { inicio: '2027-03-24', evento: 'Publicação do Resultado Preliminar das Provas Objetivas', destaque: true },
      { inicio: '2027-03-25', fim: '2027-03-29', evento: 'Vista das folhas de respostas e prazo para recursos quanto aos resultados preliminares' },
      { inicio: '2027-04-06', evento: 'Publicação do Edital de Resultado Definitivo das Provas Objetivas', destaque: true },
      { inicio: '2027-04-12', fim: '2027-04-13', evento: 'Avaliação Biopsicossocial – candidatos com deficiência' },
      { inicio: '2027-04-16', fim: '2027-04-19', evento: 'Comissão de Heteroidentificação' },
      { inicio: '2027-04-29', evento: 'Resultado preliminar da Avaliação Biopsicossocial e da Comissão de Heteroidentificação' },
      { inicio: '2027-04-30', fim: '2027-05-03', evento: 'Prazo para recursos quanto à Avaliação Biopsicossocial e à Heteroidentificação' },
      { inicio: '2027-05-31', evento: 'Resultado da Avaliação Biopsicossocial e da Heteroidentificação e RESULTADO FINAL', destaque: true },
    ],
    fonteCronograma: 'Edital nº 01/2027 – BANESTES, Anexo V (cronograma sujeito a alterações)',
  },
};

export const CONCURSO_IDS = Object.keys(CONCURSOS);

export function getConcurso(id) {
  return CONCURSOS[id] || null;
}
