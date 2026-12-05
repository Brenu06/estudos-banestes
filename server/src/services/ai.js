/**
 * Integração com Inteligência Artificial (Claude, via API da Anthropic).
 *
 * CONFIGURAÇÃO NECESSÁRIA: defina a variável de ambiente ANTHROPIC_API_KEY
 * (ou faça login com `ant auth login`). Opcional: ANTHROPIC_MODEL
 * (padrão: claude-opus-5-5). Sem credencial, as funções de IA retornam um
 * erro explicativo e o restante da plataforma continua funcionando.
 */
import Anthropic from '@anthropic-ai/sdk';
import { getConcurso } from '../data/concursos.js';

const MODEL = process.env.ANTHROPIC_MODEL || 'claude-opus-5-5';
let client = null;

export function aiConfigured() {
  return !!(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN || process.env.ANTHROPIC_PROFILE);
}

function getClient() {
  if (!aiConfigured()) {
    throw Object.assign(
      new Error('Assistente de IA não configurado. Defina a variável de ambiente ANTHROPIC_API_KEY no servidor e reinicie a aplicação (veja o README).'),
      { status: 503 }
    );
  }
  client ||= new Anthropic();
  return client;
}

export function systemPrompt(concursoId) {
  const c = getConcurso(concursoId);
  const p = c.prova;
  const estrutura = p.provas
    .map((b) => `${b.nome}: ${b.questoes} questões, peso ${b.peso} (${b.disciplinas.map((d) => (d.questoes ? `${d.nome}: ${d.questoes}` : d.nome)).join('; ')})`)
    .join('\n');
  return `Você é um professor particular especializado na preparação para o concurso público do ${c.orgao}, cargo ${c.cargo} (${c.nivel}). ${c.edital}. Banca organizadora: ${c.bancaNome}. Prova objetiva prevista para ${c.dataProvaPadrao.split('-').reverse().join('/')}.

Estrutura oficial da prova (${p.fonte}):
${estrutura}
${p.provas.find((b) => b.observacao)?.observacao || ''}
Critérios oficiais: ${p.criterios.join(' ')}

Regras obrigatórias:
- Responda sempre em português do Brasil, de forma didática, organizada e objetiva, usando Markdown simples (títulos, listas, negrito, tabelas quando úteis).
- Restrinja-se ao conteúdo programático (Anexo IV) do edital deste cargo. Não misture conteúdos do outro concurso cadastrado na plataforma.
- NÃO invente informações normativas (leis, resoluções do CMN/BACEN, circulares SUSEP, normas ABNT/ISO, números de artigos, prazos, valores, alíquotas). Quando citar leis, resoluções, normas técnicas ou qualquer conteúdo sujeito a atualização, indique a fonte (ex.: "Lei nº 13.709/2018 – LGPD") e a versão/data considerada, e alerte que o candidato deve conferir a redação vigente. O edital considera a legislação vigente até a data da sua publicação.
- Se não tiver certeza de um dado normativo, diga explicitamente que não tem certeza e recomende a consulta à fonte oficial.
- Nunca apresente uma questão criada por você como se fosse questão oficial de concurso; questões que você elaborar são sempre "questões autorais (inéditas)", no estilo da banca, com 5 alternativas (A a E).
- Use apenas os pesos, número de questões e critérios de aprovação informados acima; não invente notas de corte ou outros critérios.`;
}

function textOf(resp) {
  if (resp.stop_reason === 'refusal') {
    throw Object.assign(new Error('A IA não pôde atender a esta solicitação. Reformule o pedido.'), { status: 422 });
  }
  return resp.content.filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim();
}

async function call(params) {
  const c = getClient();
  try {
    return await c.beta.messages.create({
      model: MODEL,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      ...params,
    });
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError) throw Object.assign(new Error('Chave da API da Anthropic inválida. Verifique ANTHROPIC_API_KEY.'), { status: 503 });
    if (err instanceof Anthropic.RateLimitError) throw Object.assign(new Error('Limite de uso da IA atingido. Tente novamente em instantes.'), { status: 429 });
    if (err instanceof Anthropic.APIError) throw Object.assign(new Error(`Erro na API de IA (${err.status ?? 'conexão'}): ${err.message}`), { status: 502 });
    throw err;
  }
}

/** Conversa com o professor particular. `history`: [{role, content}] */
export async function chat(concursoId, history, context = '') {
  const system = systemPrompt(concursoId) + (context ? `\n\nContexto do candidato (dados reais da plataforma):\n${context}` : '');
  const resp = await call({
    max_tokens: 16000,
    output_config: { effort: 'medium' },
    system,
    messages: history.map((m) => ({ role: m.role, content: m.content })),
  });
  return textOf(resp);
}

/** Pedido de texto único (explicação, resumo, mapa mental, comparação...). */
export async function ask(concursoId, prompt) {
  return await chat(concursoId, [{ role: 'user', content: prompt }]);
}

const QUESTION_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['questions'],
  properties: {
    questions: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['statement', 'alternatives', 'correct', 'comment', 'difficulty'],
        properties: {
          statement: { type: 'string' },
          alternatives: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['letter', 'text', 'explanation'],
              properties: { letter: { type: 'string' }, text: { type: 'string' }, explanation: { type: 'string' } },
            },
          },
          correct: { type: 'string' },
          comment: { type: 'string' },
          difficulty: { type: 'integer' },
        },
      },
    },
  },
};

/** Gera questões INÉDITAS (autorais) no estilo da banca, para um assunto do edital. */
export async function generateQuestions(concursoId, { discipline, topicPath, count = 5, difficulty = 2 }) {
  const c = getConcurso(concursoId);
  const level = { 1: 'fácil', 2: 'médio', 3: 'difícil' }[difficulty] || 'médio';
  const resp = await call({
    max_tokens: 16000,
    output_config: { effort: 'medium', format: { type: 'json_schema', schema: QUESTION_SCHEMA } },
    system: systemPrompt(concursoId),
    messages: [{
      role: 'user',
      content: `Elabore ${count} questões INÉDITAS de múltipla escolha (alternativas A a E, uma única correta), no estilo da banca ${c.banca}, nível ${level}.
Disciplina: ${discipline}
Assunto do edital: ${topicPath}

Requisitos:
- Respeite estritamente o assunto indicado e o nível de cobrança esperado para o cargo ${c.nome}.
- Cada alternativa deve ter uma explicação curta de por que está certa ou errada.
- O campo "comment" deve trazer o comentário explicativo do gabarito; se envolver norma/lei, cite a fonte e a versão considerada.
- "difficulty": 1 (fácil), 2 (médio) ou 3 (difícil).
- Não afirme que as questões são de provas anteriores: elas são autorais.`,
    }],
  });
  const data = JSON.parse(textOf(resp));
  return data.questions;
}

const FLASHCARD_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['cards'],
  properties: {
    cards: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['front', 'back', 'difficulty'],
        properties: { front: { type: 'string' }, back: { type: 'string' }, difficulty: { type: 'integer' } },
      },
    },
  },
};

export async function generateFlashcards(concursoId, { discipline, topicPath, count = 8 }) {
  const resp = await call({
    max_tokens: 8000,
    output_config: { effort: 'low', format: { type: 'json_schema', schema: FLASHCARD_SCHEMA } },
    system: systemPrompt(concursoId),
    messages: [{
      role: 'user',
      content: `Crie ${count} flashcards de memorização para o assunto do edital abaixo. Frente: pergunta ou conceito curto. Verso: resposta objetiva (até 3 frases). "difficulty": 1, 2 ou 3.
Disciplina: ${discipline}
Assunto: ${topicPath}`,
    }],
  });
  return JSON.parse(textOf(resp)).cards;
}

export const AI_MODEL = MODEL;
