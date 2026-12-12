# BANESTES PREPARATÓRIO 2027

Plataforma web pessoal de preparação para dois concursos do BANESTES (banca Fundação Carlos Chagas – FCC), que funcionam de forma **totalmente independente**:

1. **Técnico Bancário**: Edital nº 01/2026, 9 disciplinas, prova em 24/01/2027.
2. **Analista de TI – Desenvolvimento de Sistemas**: Edital nº 01/2027, revisado em 10/11/2026, 17 disciplinas, prova em 21/02/2027.

Os dados oficiais dos editais já vêm carregados: conteúdo programático completo (Anexo IV), estrutura da prova, critérios de aprovação e cronograma do certame (Anexo V).

Cada concurso tem seu próprio conteúdo programático, cronograma, banco de questões, simulados, revisões, caderno de erros, flashcards, estatísticas e configurações.

---

## Como executar

Requisitos: **Node.js 22.13 ou superior**. Localmente o banco é um arquivo SQLite (via `@libsql/client`), sem instalar nada além do Node. Em produção, o mesmo código usa o Turso (SQLite na nuvem); veja [Deploy gratuito](#deploy-gratuito-render--turso).

```bash
npm run build
```

```bash
npm start
```

Acesse `http://localhost:3001`, crie sua conta e escolha o concurso. A primeira conta criada é a dona da instalação: depois dela, novos cadastros ficam bloqueados (veja `ALLOW_REGISTRATION`).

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
| `DATA_DIR` | Pasta do banco local (quando não há Turso) | `server/data` |
| `TURSO_DATABASE_URL` | Endereço do banco no Turso (`libsql://...`). Sem ela, usa o arquivo local | — |
| `TURSO_AUTH_TOKEN` | Token de acesso ao banco do Turso | — |
| `ALLOW_REGISTRATION` | `true` permite novos cadastros mesmo já existindo uma conta | cadastro só enquanto não há contas |
| `TZ` | Fuso horário do calendário | `America/Sao_Paulo` |
| `SESSION_SECRET` | Segredo para assinar a sessão (se ausente, é gerado e guardado no próprio banco) | — |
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

## Primeiros passos

1. Crie sua conta e escolha o concurso. O conteúdo programático oficial já está cadastrado.
2. **Revise as configurações**: carga horária por dia da semana, férias, dias sem estudo, intervalos de revisão, simulados e metas.
3. **Gere o cronograma** na página **Cronograma**.
4. **Cadastre questões** reais de provas anteriores (pelo formulário ou em JSON) ou gere questões autorais com IA.

### Dados oficiais incluídos (fonte: editais da FCC)

| | Técnico Bancário | Analista de TI – Desenv. de Sistemas |
|---|---|---|
| Edital | Nº 01/2026 – BANESTES (14/10/2026) | Nº 01/2027 – BANESTES (revisado em 10/11/2026) |
| Prova objetiva | 24/01/2027, manhã | 21/02/2027, manhã |
| Conhecimentos Gerais (peso 1) | 30 questões: Português 10, Matemática/RLQ 10, Atualidades do Mercado Financeiro 5, Ética/Compliance/ESG 5 | 30 questões: Português 10, Raciocínio Lógico e Estatística 10, Atualidades 5, Ética/Compliance/ESG 5 |
| Conhecimentos Específicos (peso 2) | 40 questões: Bancários 15, Mat. Financeira 5, Probabilidade e Estatística 5, Informática 5, Vendas/Negociação/Atendimento 10 | 50 questões, sem divisão por assunto no edital |
| Critério | Cada prova vale de 0 a 10; nota final = média ponderada; aprovação com nota ≥ 6,00 | idem |

- O **conteúdo programático** está em `server/src/data/syllabus/*.json`, gerado por `server/scripts/build-syllabus.js` a partir da transcrição literal do Anexo IV. Cada frase do edital vira um tópico, e itens "Assunto: a; b; c" viram subtópicos. Nada é acrescentado nem resumido. Em caso de retificação, use **Edital › Atualizar manualmente** ou edite o script e rode `node scripts/build-syllabus.js`. O botão **Restaurar oficial** recarrega o texto do edital.
- O **simulado completo** reproduz a prova: número de questões por prova e disciplina, 4 h de duração, nota de 0 a 10 por prova, média ponderada e verificação da nota mínima. No Analista, as 50 questões específicas são sorteadas entre todas as disciplinas específicas, pois o edital não define a divisão.
- As **datas do certame** aparecem no Dashboard (próximas datas), no Calendário e na página Edital.
- **Questões oficiais** exigem banca, ano e fonte. Questões geradas por IA são sempre marcadas como *autorais*.

---

### Simulado de nivelamento e cronograma personalizado (opcional)

Em *Simulados → Nivelamento* há um simulado curto, com questões de todas as disciplinas espalhadas pelos assuntos do edital. Há três tamanhos:

| Tamanho | Técnico | Analista |
|---|---|---|
| Rápido | 18 questões | 17 questões |
| Padrão | 27 questões | 34 questões |
| Detalhado | 45 questões | 51 questões |

O resultado classifica cada disciplina:

- **Domínio bom**: 70% de acertos ou mais.
- **Médio**: de 40% a 69%.
- **Precisa de reforço**: abaixo de 40%.

Na página *Cronograma*, o candidato escolhe o tipo de cronograma:

- **Padrão**: todo o edital recebe o mesmo tratamento. É o modo usado até o candidato escolher outro.
- **Personalizado pelo nivelamento**: o conteúdo dominado vira só uma revisão rápida com questões. O tempo economizado vai para o conteúdo fraco, que recebe estudo reforçado. Quando o prazo até a prova é curto, a revisão rápida usa blocos de 10 minutos, para liberar mais tempo aos pontos fracos.

Dá para trocar de tipo ou refazer o nivelamento a qualquer momento. As atividades já concluídas são mantidas.

### Material da Elite Concurso (opcional, uso pessoal)

Quando existem os arquivos `server/src/data/elite/apostila.json` e `questoes.json`, gerados pelos scripts de `tools/elite/`, o Técnico Bancário ganha:

- **Apostila** (menu lateral): 141 seções das 9 disciplinas, com tabelas e quadros. Cada seção está ligada ao subtópico do edital e aparece também na página do conteúdo.
- **1.000 questões comentadas**, marcadas como "Apostila · Elite Concurso" e ligadas aos subtópicos.
- **5 simulados prontos** de 70 questões (*Simulados → Apostila*), corrigidos como a prova. Essas 350 questões ficam só nessa seção: não aparecem no banco de questões nem nos outros simulados.

O material é comercial: só versione esses JSON em repositório **privado**. Sem eles, tudo funciona normalmente.

### Banco de questões inéditas (estilo FCC)

A plataforma já vem com **106 questões para Técnico Bancário** e **161 para Analista de TI**, cobrindo todas as disciplinas, em `server/src/data/questoes/`. As provas anteriores do BANESTES foram aplicadas por outras bancas (FGV em 2021, Idecan em 2012, Instituto ACCESS em 2024), e não pela FCC. Por isso, essas questões são **inéditas, escritas no formato da FCC** (cinco alternativas, de A a E). Elas aparecem com o selo "Inédita – estilo FCC" e **nunca são apresentadas como oficiais**. Cada uma está ligada a um subtópico do edital e traz comentário com a resolução. Elas são carregadas sozinhas no banco de dados e bastam para montar o simulado completo dos dois cargos.

### Questões oficiais de provas anteriores (FGV)

Também vêm **117 questões oficiais da FGV** de provas anteriores do BANESTES, com o **gabarito definitivo** divulgado pela banca. São 92 para o Técnico e 85 para o Analista, porque as de Português, Raciocínio Lógico e Sistema Financeiro valem para os dois cargos. As fontes são:

- **Técnico Bancário**: prova de 05/03/2023 (edital de 2022), Tipo 3, com 61 questões.
- **Analista em TI**: prova de 19/12/2021, Tipo 1, com 56 questões.

Ficaram de fora as questões anuladas e as que dependem de figura ou de formatação que não pode ser reproduzida em texto, como um conectivo sublinhado. As questões de Conhecimentos Bancários, Atualidades e Ética podem estar desatualizadas por mudanças de regulamentação, e o comentário de cada uma avisa sobre isso. As provas da Idecan (2012) e do Instituto ACCESS (2024) não foram importadas, porque não foi possível obter os gabaritos oficiais.

Fontes: [FGV – BANESTES](https://conhecimento.fgv.br/concursos/banestes21), [gabarito definitivo de 2021](https://conhecimento.fgv.br/sites/default/files/concursos/banestes2021_gabarito_definitivo.pdf) e [gabaritos definitivos de 2023](https://conhecimento.fgv.br/sites/default/files/concursos/banestes-gabaritos-definitivos.pdf).

Para cadastrar mais questões oficiais, use *Banco de questões → Importar* (JSON) informando banca, ano e fonte.

### Assistente com a sua assinatura do Claude (sem chave de API)

Nas questões, no caderno de erros e nas páginas de conteúdo, o botão **Copiar para o Claude** copia um texto pronto, com enunciado, alternativas, sua resposta, gabarito e assunto do edital, para colar em `claude.ai`. Antes de responder, o texto pede ajuda sem entregar a resposta.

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
| **Simulados** | Completo (estrutura oficial: questões por prova, pesos, escala 0–10 e nota mínima 6,00), personalizado (quantidade, disciplinas, assuntos, dificuldade, tempo, inéditas ou já resolvidas), caderno de erros e periódicos (semanal, quinzenal, mensal e finais); cronômetro; salvamento automático; resultado por disciplina, assuntos para reforço, comparativo e revisão completa |
| **Revisões pendentes** | Revisão espaçada (padrão 1, 7, 15 e 30 dias, configurável), alimentada por conteúdo estudado, questões erradas, baixo desempenho, conteúdos difíceis e erros em simulados |
| **Caderno de erros** | Questão, disciplina, assunto, resposta escolhida, gabarito, explicação, data e número de erros; observações; ranking dos assuntos com mais erros; simulado só com o caderno |
| **Flashcards** | Criação manual ou por IA; revisão com fácil, médio e difícil; agendamento automático |
| **Assistente IA** | Chat de professor particular com o contexto do seu desempenho; explicar, resumir, mapa mental, exemplos, comparar conceitos, identificar lacunas e recomendar reforço; cita fonte e versão de normas |
| **Relatórios** | Horas por dia, semana e mês; acertos geral, por disciplina, semanal e mensal; conteúdos concluídos e pendentes; assuntos com mais erros; comparação de simulados; domínio por assunto; conquistas; exportação CSV e JSON |
| **Gamificação** | Sequência, metas diárias e semanais, pontos, conquistas, medalhas por simulado e consistência, tudo discreto |
| **Edital** | Dados oficiais do cargo, estrutura da prova, cronograma do certame, conteúdo programático (restaurar o oficial, atualizar manualmente, importar e exportar JSON) |
| **Configurações** | Nome, senha, data da prova, horários, dias de estudo, minutos por dia, férias, distribuição, prioridade por disciplina, metas, intervalos de revisão, simulados, notificações do navegador, estrutura oficial da prova e exportação |

### Como o cronograma é calculado (`server/src/services/planner.js`)

1. **Unidades de estudo**: todos os tópicos-folha (subtópicos) pendentes do edital.
2. **Necessidade de tempo** de cada subtópico: duração de referência × extensão do item no edital (até 2× para itens longos) × dificuldade (fácil 0,75; médio 1; difícil 1,4) × prioridade da disciplina × desempenho (acertos < 50% → +30%; < 70% → +15%; ≥ 85% → −15%) × 1,25 se marcado como difícil, descontando o que já foi estudado.
3. **Capacidade diária**: minutos do dia da semana (ou das férias), menos o simulado do dia (quando programado) e a reserva percentual para revisões. Os últimos N dias antes da prova ficam só para revisão geral e simulados.
4. **Ajuste ao prazo**: o tempo é escalonado para caber no período, de modo que **todos** os subtópicos entrem no calendário. Se o prazo for curto, os blocos diminuem até 10 min, e o sistema informa qual percentual do tempo de referência foi possível.
5. **Distribuição**: intercalada (prioriza a disciplina com menor progresso relativo, até N disciplinas por dia, evitando repetir as do dia anterior) ou sequencial. Blocos de no máximo 60 min; subtópicos maiores são divididos em partes.
6. **Questões recomendadas**: cerca de 15 questões a cada 40 min.
7. **Regenerar ou redistribuir** mantém tudo o que foi concluído e os estudos extras, e redistribui o pendente a partir de hoje **sem ultrapassar a capacidade de nenhum dia**.

### Indicador de domínio

Baixo (< 50%), intermediário (50 a 69%), bom (70 a 84%) e excelente (≥ 85%). Só é calculado a partir de um número mínimo de questões (padrão 10, configurável). Abaixo disso aparece "dados insuficientes".

---

## Deploy gratuito (Render + Turso)

O site roda no **Render** (plano gratuito) e os dados ficam no **Turso** (banco SQLite na nuvem, plano gratuito). O disco do Render gratuito é apagado a cada reinício, por isso o banco precisa ficar fora dele.

### 1. Criar o banco no Turso

1. Crie uma conta em `turso.tech` (dá para entrar com o GitHub).
2. No painel, crie um banco (por exemplo `banestes`). Escolha a região mais próxima do servidor do Render (para `oregon`, uma região dos EUA).
3. Na página do banco, copie a **URL** (começa com `libsql://`) e gere um **token** (*Create Token*, com permissão de leitura e escrita, sem expiração).

Pela linha de comando do Turso, o equivalente é:

```bash
turso db create banestes
```

```bash
turso db show banestes --url
```

```bash
turso db tokens create banestes
```

As tabelas e o conteúdo oficial dos editais são criados sozinhos na primeira vez que o servidor sobe.

### 2. Publicar no Render

1. Crie uma conta em `render.com` e conecte o GitHub.
2. Clique em **New → Blueprint** e escolha este repositório. O Render lê o arquivo `render.yaml` e monta o serviço.
3. Quando pedir os valores, preencha:
   - `TURSO_DATABASE_URL`: a URL do passo 1;
   - `TURSO_AUTH_TOKEN`: o token do passo 1;
   - `ANTHROPIC_API_KEY`: opcional; deixe em branco se não for usar a IA agora.
4. Confirme. O primeiro build leva alguns minutos. No fim, o Render mostra o endereço do site (`https://banestes-preparatorio.onrender.com` ou parecido).
5. Abra o endereço e **crie sua conta logo em seguida**: a primeira conta é a dona, e depois dela o cadastro é fechado.

Se o Blueprint não aparecer, crie um **Web Service** comum com: build `npm run build` (ele já instala as dependências do servidor e do front-end), start `npm start`, plano *Free*, e as variáveis acima, mais `NODE_ENV=production` e `TZ=America/Sao_Paulo`.

### Limitações do plano gratuito

- O Render **adormece o site após cerca de 15 minutos sem acesso**. O próximo acesso demora de 30 a 60 segundos para acordar. Os dados não se perdem, porque estão no Turso.
- O Render gratuito tem uma cota mensal de horas de execução. Para uma pessoa, ela costuma sobrar.
- O plano gratuito do Turso tem limites de armazenamento e de leituras e escritas por mês, muito acima do uso de uma pessoa.
- **Backup**: use *Configurações → Exportar* na plataforma (JSON), ou `turso db shell banestes .dump > backup.sql`.

---

## Arquitetura

```
server/                      Back-end (Node.js + Express + SQLite/libSQL)
  src/index.js               Servidor HTTP, segurança, rotas e front-end compilado
  src/db.js                  Conexão (arquivo local ou Turso) e esquema do banco (tabelas com user_id + concurso_id)
  src/auth.js                Senhas (scrypt) e sessão assinada (HMAC) em cookie httpOnly
  src/data/concursos.js      Dados oficiais dos 2 concursos (cargo, disciplinas, prova, critérios, cronograma)
  src/data/syllabus/         Conteúdo programático oficial (Anexo IV) em JSON
  scripts/build-syllabus.js  Gera o JSON a partir do texto literal do edital
  src/routes/                API REST (/api/auth, /api/concursos, /api/c/:concurso/...)
  src/services/              Regras de negócio
    syllabusParser.js        Leitura do texto do edital em hierarquia (atualização manual)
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

**Persistência**: tudo é salvo no SQLite a cada ação, e o progresso dos simulados é salvo automaticamente durante a prova. Atualizar ou fechar a página não perde dados. Para backup local, copie `server/data/banestes.db`; no Turso, veja a seção de deploy. A exportação JSON funciona nos dois casos.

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
