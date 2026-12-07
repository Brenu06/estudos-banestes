/**
 * Configurações do candidato, separadas por concurso.
 */
import { get, run } from '../db.js';
import { getConcurso } from '../data/concursos.js';

export function defaultSettings(concursoId) {
  const c = getConcurso(concursoId);
  return {
    dataProva: c.dataProvaPadrao,
    dataInicio: null, // null = hoje
    // minutos disponíveis por dia da semana (0 = domingo ... 6 = sábado)
    minutosPorDia: { 0: 120, 1: 120, 2: 120, 3: 120, 4: 120, 5: 120, 6: 120 },
    // períodos de férias com carga ampliada
    ferias: [], // [{ inicio: 'YYYY-MM-DD', fim: 'YYYY-MM-DD', minutos: 240 }]
    diasSemEstudo: [], // datas específicas sem estudo
    horarioPreferido: '19:00',
    percentualRevisao: 20, // % do tempo diário reservado para revisões
    intervalosRevisao: [1, 7, 15, 30],
    simulados: { frequencia: 'semanal', diaSemana: 6, minutos: 120 },
    diasFinaisRevisao: 10, // últimos dias antes da prova: revisão geral + simulados
    maxDisciplinasDia: 3,
    distribuicao: 'intercalada', // intercalada | sequencial
    pesosDisciplinas: {}, // { [disciplineId]: number } — preferência do candidato (não é peso oficial)
    duracaoBaseTopico: 60, // minutos de referência por subtópico de dificuldade média
    metaQuestoesDia: 20,
    metaHorasSemana: 14,
    minQuestoesDominio: 10, // mínimo de respostas para classificar o domínio
    notificacoes: { revisoes: true, atrasos: true, simulados: true },
    // 'padrao': todo o edital com o mesmo tratamento; 'nivelamento': personalizado pelo simulado de nivelamento
    modoCronograma: 'padrao',
  };
}

export async function getUserName(userId) {
  return (await get('SELECT name FROM users WHERE id = ?', userId))?.name || '';
}

export async function getSettings(userId, concursoId) {
  const row = await get('SELECT data FROM settings WHERE user_id = ? AND concurso_id = ?', userId, concursoId);
  const base = defaultSettings(concursoId);
  if (!row) return base;
  const saved = JSON.parse(row.data);
  return { ...base, ...saved, simulados: { ...base.simulados, ...(saved.simulados || {}) }, notificacoes: { ...base.notificacoes, ...(saved.notificacoes || {}) } };
}

export async function saveSettings(userId, concursoId, patch) {
  const merged = { ...(await getSettings(userId, concursoId)), ...patch };
  await run(
    `INSERT INTO settings (user_id, concurso_id, data) VALUES (?, ?, ?)
     ON CONFLICT(user_id, concurso_id) DO UPDATE SET data = excluded.data`,
    userId, concursoId, JSON.stringify(merged)
  );
  return merged;
}

/** Minutos disponíveis numa data, considerando férias e dias sem estudo. */
export function minutesForDate(settings, date, wd) {
  if (settings.diasSemEstudo?.includes(date)) return 0;
  const f = (settings.ferias || []).find((p) => p.inicio <= date && date <= p.fim);
  if (f) return Number(f.minutos) || 0;
  return Number(settings.minutosPorDia?.[wd] ?? 0);
}
