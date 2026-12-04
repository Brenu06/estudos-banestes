# BANESTES PREPARATÓRIO 2027

Plataforma web pessoal de preparação para dois concursos do BANESTES (banca FCC), que funcionam de forma **totalmente independente**:

1. **Técnico Bancário** (9 disciplinas)
2. **Analista de TI – Desenvolvimento de Sistemas** (16 disciplinas)

Cada concurso tem seu próprio conteúdo programático, cronograma, banco de questões, simulados, revisões, caderno de erros, flashcards, estatísticas e configurações.

---

## Como executar

Requisitos: **Node.js 22.13 ou superior**. O banco SQLite nativo do Node (`node:sqlite`) dispensa banco externo e compilação nativa.

```bash
npm run install:all
```

```bash
npm run build
```

```bash
npm start
```

Acesse `http://localhost:3001`, crie sua conta e escolha o concurso.

**Desenvolvimento** (recarga automática), em dois terminais:

```bash
npm run dev:server
```

```bash
npm run dev:client
```

O front-end de desenvolvimento roda em `http://localhost:5173`, com proxy para a API.

**Testes** (fluxo completo da API com banco temporário):

```bash
npm test
```

### Variáveis de ambiente (opcionais)

| Variável | Para quê | Padrão |
|---|---|---|
| `PORT` | Porta HTTP | `3001` |
| `DATA_DIR` | Pasta do banco de dados e do segredo da sessão | `server/data` |
| `TZ` | Fuso horário do calendário | `America/Sao_Paulo` |
| `SESSION_SECRET` | Segredo para assinar a sessão (gerado e salvo automaticamente se ausente) | — |
| `ANTHROPIC_API_KEY` | **Necessária para as funções de IA** | — |
| `ANTHROPIC_MODEL` | Modelo usado pelo assistente | `claude-opus-5-5` |
| `NODE_ENV=production` | Ativa o cookie `Secure` (use com HTTPS) | — |

### Integração com Inteligência Artificial (configuração necessária)

O assistente, a geração de questões inéditas, os flashcards automáticos, os resumos, os mapas mentais e a explicação de questões usam a API da Anthropic (Claude). Para ativar:

1. Obtenha uma chave em `console.anthropic.com`. Se a API for chamada da sua própria máquina, também dá para usar `ant auth login`.
2. Inicie o servidor com a chave:

```bash
ANTHROPIC_API_KEY=sk-ant-... npm start
```

Sem a chave, a plataforma funciona normalmente. Só as funções de IA ficam desabilitadas, com um aviso explicando a configuração. O uso da API é cobrado pela Anthropic, conforme o consumo.

---

## Primeiros passos (importante)

1. **Cadastre o conteúdo programático** (página **Edital**). Cole o texto oficial do edital, por disciplina ou o texto completo. O sistema identifica a hierarquia (numeração `1`, `1.1`, `1.1.1`; marcadores; ou frases no formato `Assunto: subtópico; subtópico`), preserva o texto original e mostra uma pré-visualização antes de gravar. Também é possível importar e exportar a estrutura em JSON. Depois, ajuste a estrutura em **Disciplinas › Editar estrutura**.
2. **Revise as configurações**: data da prova, minutos por dia da semana, férias, dias sem estudo, intervalos de revisão, simulados e metas.
3. **Gere o cronograma** (página **Cronograma**).
4. **Cadastre questões** reais de provas anteriores (formulário ou JSON) ou gere questões autorais com IA.
5. Para o **simulado completo**, informe a estrutura oficial da prova em **Configurações › Estrutura da prova**.

### Por que o edital e as questões não vêm pré-cadastrados?

Seguindo as regras do projeto (não inventar tópicos, pesos, notas de corte nem questões oficiais), a plataforma não traz conteúdo que não pôde ser verificado no edital oficial:

- **Disciplinas**: cadastradas com os nomes informados para cada cargo.
- **Tópicos e subtópicos**: inseridos a partir do texto oficial que você cola.
- **Estrutura da prova** (número de questões, pesos, duração e critérios): fica vazia até você preenchê-la com os dados do edital.
- **Questões oficiais**: exigem banca, ano e fonte. Questões geradas por IA são sempre marcadas como *autorais*.
- **Data da prova**: Técnico em 24/01/2027 (informada por você). Analista em 21/02/2027, data divulgada em notícias sobre o edital de nível superior e que deve ser **conferida** no edital oficial. As duas são editáveis.

---

## Funcionalidades

| Módulo | O que faz |
|---|---|
| **Seleção do concurso** | Cards com progresso, % de conclusão, horas, questões e dias restantes |
| **Dashboard** | Saudação, data, dias até a prova, horas, questões, % de acertos, % do edital, matérias estudadas, pendências, revisões, últimos 7 dias, sequência; gráficos de evolução, desempenho por disciplina, horas por semana, conclusão por matéria, corretas × incorretas; "Continue de onde parou"; "Prioridades de hoje"; metas |
| **Cronograma inteligente** | Distribui **cada subtópico** do edital até a prova (detalhes abaixo); visualização diária, semanal e mensal; concluir com o tempo real estudado; reprogramar; estudos extras; atrasos e redistribuição automática |
| **Calendário** | Visão mensal com estudos programados e concluídos, revisões, simulados, datas importantes e dias sem estudo |
| **Disciplinas** | Hierarquia disciplina > assunto > subtópico; status (não iniciado, em andamento, concluído); % de conclusão; questões e acertos; domínio; edição da estrutura e da dificuldade |
| **Conteúdo** | Material teórico, resumo, exemplos, questões relacionadas, anotações, histórico; marcar como estudado (inicia a revisão espaçada); adicionar à revisão; marcar como difícil; mapa mental e textos com IA |
| **Banco de questões** | Filtros por disciplina, assunto/subtópico, banca, ano, dificuldade, origem, resolvidas, não resolvidas, erradas e favoritas; correção com gabarito, comentário e explicação por alternativa; histórico; refazer erradas; cadastro e importação JSON; geração com IA |
| **Simulados** | Completo (estrutura do edital, com pesos e nota mínima se cadastrados), personalizado (quantidade, disciplinas, assuntos, dificuldade, tempo, inéditas ou já resolvidas), caderno de erros e periódicos (semanal, quinzenal, mensal e finais); cronômetro; salvamento automático; resultado por disciplina, assuntos para reforço, comparativo e revisão completa |
| **Revisões pendentes** | Revisão espaçada (padrão 1, 7, 15 e 30 dias, configurável), alimentada por conteúdo estudado, questões erradas, baixo desempenho, conteúdos difíceis e erros em simulados |
| **Caderno de erros** | Questão, disciplina, assunto, resposta escolhida, gabarito, explicação, data e número de erros; observações; ranking dos assuntos com mais erros; simulado só com o caderno |
| **Flashcards** | Criação manual ou por IA; revisão com fácil, médio e difícil; agendamento automático |
| **Assistente IA** | Chat de professor particular com o contexto do seu desempenho; explicar, resumir, mapa mental, exemplos, comparar conceitos, identificar lacunas e recomendar reforço; cita fonte e versão de normas |
| **Relatórios** | Horas por dia, semana e mês; acertos geral, por disciplina, semanal e mensal; conteúdos concluídos e pendentes; assuntos com mais erros; comparação de simulados; domínio por assunto; conquistas; exportação CSV e JSON |
| **Gamificação** | Sequência, metas diárias e semanais, pontos, conquistas, medalhas por simulado e consistência, tudo discreto |
| **Configurações** | Nome, senha, data da prova, horários, dias de estudo, minutos por dia, férias, distribuição, prioridade por disciplina, metas, intervalos de revisão, simulados, notificações do navegador, estrutura da prova e exportação |

### Como o cronograma é calculado (`server/src/services/planner.js`)

1. **Unidades de estudo**: todos os tópicos-folha (subtópicos) pendentes do edital.
2. **Necessidade de tempo** de cada subtópico: duração de referência × dificuldade (fácil 0,75; médio 1; difícil 1,4) × prioridade da disciplina × desempenho (acertos < 50% → +30%; < 70% → +15%; ≥ 85% → −15%) × 1,25 se marcado como difícil, descontando o que já foi estudado.
3. **Capacidade diária**: minutos do dia da semana (ou das férias), menos o simulado do dia (quando programado) e a reserva percentual para revisões. Os últimos N dias antes da prova ficam só para revisão geral e simulados.
4. **Ajuste ao prazo**: o tempo é escalonado para caber no período. Se o prazo for curto, os blocos diminuem até 10 min por subtópico e o sistema avisa quantas horas faltariam.
5. **Distribuição**: intercalada (prioriza a disciplina com menor progresso relativo, até N disciplinas por dia, evitando repetir as do dia anterior) ou sequencial. Blocos de no máximo 60 min; subtópicos maiores são divididos em partes.
6. **Questões recomendadas**: cerca de 15 questões a cada 40 min.
7. **Regenerar ou redistribuir** mantém tudo o que foi concluído e os estudos extras, e redistribui o pendente a partir de hoje **sem ultrapassar a capacidade de nenhum dia**.

### Indicador de domínio

Baixo (< 50%), intermediário (50 a 69%), bom (70 a 84%) e excelente (≥ 85%). Só é calculado a partir de um número mínimo de questões (padrão 10, configurável). Abaixo disso aparece "dados insuficientes".

---

## Arquitetura

```
server/                      Back-end (Node.js + Express + SQLite nativo)
  src/index.js               Servidor HTTP, segurança, rotas e front-end compilado
  src/db.js                  Esquema do banco (todas as tabelas com user_id + concurso_id)
  src/auth.js                Senhas (scrypt) e sessão assinada (HMAC) em cookie httpOnly
  src/data/concursos.js      Cadastro dos 2 concursos e suas disciplinas
  src/routes/                API REST (/api/auth, /api/concursos, /api/c/:concurso/...)
  src/services/              Regras de negócio
    syllabusParser.js        Leitura do texto do edital em hierarquia
    syllabus.js              Conteúdo programático (árvore, edição, exportação)
    planner.js               Planejador de estudos
    questions.js             Módulo de questões e caderno de erros
    simulados.js             Módulo de simulados
    review.js                Revisão espaçada
    flashcards.js            Flashcards (agendamento estilo SM-2)
    stats.js                 Estatísticas e indicadores
    gamification.js          Metas, pontos, conquistas e medalhas
    ai.js                    Integração com IA (Anthropic Claude)
  test/api.test.js           Teste de integração dos fluxos principais
client/                      Front-end (React + Vite + Chart.js)
  src/pages/                 Uma página por módulo
  src/components/            Layout, gráficos, cartão de questão, Markdown, UI
```

**Segurança**: senhas com scrypt e sal; sessão assinada em cookie `httpOnly`/`SameSite=Lax`; escrita na API somente via JSON (mitigação de CSRF); todas as consultas parametrizadas; isolamento por usuário e por concurso em todas as rotas; Markdown renderizado com escape de HTML; gabarito nunca enviado antes da resposta.

**Persistência**: tudo é salvo no SQLite a cada ação, e o progresso dos simulados é salvo automaticamente durante a prova. Atualizar ou fechar a página não perde dados. Para backup, copie `server/data/banestes.db` ou use a exportação JSON.

### Formato JSON de importação

Edital (mesmo formato da exportação):

```json
[{ "discipline": "Língua Portuguesa", "topics": [{ "code": "1", "title": "Compreensão de textos", "children": [] }] }]
```

Questões:

```json
[{ "origin": "oficial", "banca": "FCC", "ano": 2018, "orgao": "BANRISUL", "cargo": "Escriturário",
   "discipline": "Matemática Financeira", "topic": "Juros compostos", "difficulty": 2,
   "statement": "…", "alternatives": [{ "letter": "A", "text": "…", "explanation": "…" }],
   "correct": "C", "comment": "…" }]
```
