/**
 * PLANEJADOR INTELIGENTE DE ESTUDOS
 *
 * Distribui TODOS os subtópicos (tópicos-folha) do conteúdo programático ao
 * longo dos dias disponíveis até a prova, considerando:
 *  - data da prova e dias disponíveis;
 *  - minutos disponíveis por dia da semana, férias e dias sem estudo;
 *  - quantidade de disciplinas e extensão (nº de subtópicos) de cada uma;
 *  - preferência de peso por disciplina definida pelo candidato
 *    (o sistema NÃO presume pesos oficiais — ver Configurações);
 *  - dificuldade de cada subtópico e tópicos marcados como difíceis;
 *  - desempenho do candidato em questões (disciplinas fracas recebem mais tempo);
 *  - reserva diária de tempo para revisões espaçadas;
 *  - dias reservados para simulados periódicos;
 *  - período final dedicado a revisão geral e simulados;
 *  - opcional (modoCronograma = 'nivelamento'): o resultado do simulado de
 *    nivelamento — conteúdo dominado vira só revisão rápida, e o tempo
 *    economizado vai para o conteúdo em que o candidato foi mal.
 *
 * Regenerar o cronograma preserva tudo o que já foi concluído e redistribui
 * apenas o que está pendente (inclusive atividades atrasadas), respeitando a
 * capacidade de cada dia — os próximos dias nunca são sobrecarregados.
 */
import { all, get, run, tx, batch } from '../db.js';
import { getSettings, minutesForDate } from './settings.js';
import { leafTopics, disciplinesOf } from './syllabus.js';
import { accuracyByDiscipline, accuracyByTopic } from './stats.js';
import { today, addDays, weekday, diffDays } from './dates.js';
import { ultimoNivelamento, modoDoSubtopico } from './nivelamento.js';

const DIFF_FACTOR = { 1: 0.75, 2: 1, 3: 1.4 };
const MIN_BLOCK = 20;
const MAX_BLOCK = 60;
const QUESTIONS_PER_MIN = 0.375; // 40 min de teoria+exercícios -> 15 questões
const REVISAO_FACTOR = 0.35; // conteúdo dominado no nivelamento: só revisão rápida
const REFORCO_FACTOR = 1.4; // conteúdo fraco no nivelamento: estudo reforçado
const REVISAO_MIN = 10; // bloco mínimo da revisão rápida quando o prazo é curto

function perfFactor(acc, minAnswers) {
  if (!acc || acc.total < minAnswers) return 1;
  const pct = (acc.correct / acc.total) * 100;
  if (pct < 50) return 1.3;
  if (pct < 70) return 1.15;
  if (pct >= 85) return 0.85;
  return 1;
}

function isSimuladoDay(settings, date, start) {
  const s = settings.simulados || {};
  if (!s.frequencia || s.frequencia === 'nenhum') return false;
  if (weekday(date) !== Number(s.diaSemana)) return false;
  const weeks = Math.floor(diffDays(start, date) / 7);
  if (s.frequencia === 'semanal') return true;
  if (s.frequencia === 'quinzenal') return weeks % 2 === 1;
  if (s.frequencia === 'mensal') return weeks % 4 === 3;
  return false;
}

/** Calcula a capacidade (minutos) de cada dia e as reservas fixas. */
export function buildCalendar(settings, from, end) {
  const days = [];
  const finalStart = addDays(end, -(Number(settings.diasFinaisRevisao) || 0) + 1);
  for (let d = from, i = 0; d <= end; d = addDays(d, 1), i++) {
    const cap = minutesForDate(settings, d, weekday(d));
    const final = d >= finalStart;
    let simulado = 0;
    if (cap > 0 && (isSimuladoDay(settings, d, from) || (final && (diffDays(d, end) % 3 === 0)))) {
      simulado = Math.min(cap, Number(settings.simulados?.minutos) || 120);
    }
    const afterSim = cap - simulado;
    const review = i === 0 || final ? 0 : roundTo5((afterSim * (Number(settings.percentualRevisao) || 0)) / 100);
    days.push({ date: d, cap, simulado, review, final, study: final ? 0 : Math.max(0, afterSim - review), finalFree: final ? afterSim : 0 });
  }
  return days;
}

const roundTo5 = (n) => Math.round(n / 5) * 5;

/**
 * Gera (ou regenera) o cronograma.
 * @returns resumo com totais e avisos.
 */
/**
 * Itens do edital que enumeram muitos conceitos num só subtópico (ex.: "Conceitos
 * básicos de seguro: proposta, proponente, segurado, …") recebem mais tempo:
 * até o dobro para os textos mais extensos.
 */
function sizeFactor(title = '') {
  return 1 + Math.min(1, Math.max(0, (title.length - 120) / 360));
}

export async function generateSchedule(userId, concursoId) {
  const settings = await getSettings(userId, concursoId);
  const start = settings.dataInicio && settings.dataInicio > today() ? settings.dataInicio : today();
  const end = addDays(settings.dataProva, -1);
  if (end < start) throw new Error('A data da prova já passou ou é hoje. Ajuste a data em Configurações.');

  const leaves = await leafTopics(concursoId);
  if (!leaves.length) {
    throw new Error('Nenhum conteúdo programático cadastrado para este concurso. Cadastre o edital na página "Edital" antes de gerar o cronograma.');
  }

  const status = Object.fromEntries(
    (await all('SELECT topic_id, status, difficult FROM user_topics WHERE user_id = ?', userId)).map((r) => [r.topic_id, r])
  );
  const doneMinutes = Object.fromEntries(
    (await all(
      `SELECT topic_id, SUM(COALESCE(actual_minutes, minutes)) AS m FROM schedule_items
       WHERE user_id = ? AND concurso_id = ? AND kind = 'estudo' AND status = 'concluido' GROUP BY topic_id`,
      userId, concursoId
    )).map((r) => [r.topic_id, r.m])
  );
  const discAcc = Object.fromEntries((await accuracyByDiscipline(userId, concursoId)).map((r) => [r.id, r]));
  const topicAcc = Object.fromEntries((await accuracyByTopic(userId, concursoId)).map((r) => [r.id, r]));
  const minAns = settings.minQuestoesDominio || 10;
  const base = Number(settings.duracaoBaseTopico) || 60;

  // cronograma personalizado pelo simulado de nivelamento (opcional)
  let nivel = null;
  if (settings.modoCronograma === 'nivelamento') {
    nivel = (await ultimoNivelamento(userId, concursoId)).ultimo;
    if (!nivel) throw new Error('Para usar o cronograma personalizado, faça antes o simulado de nivelamento (Simulados › Nivelamento) ou volte para o cronograma padrão.');
  }
  const nivelPct = Object.fromEntries((nivel?.disciplinas || []).filter((d) => d.total).map((d) => [d.discipline_id, d.pct / 100]));
  const contagemModos = { revisao: 0, normal: 0, reforco: 0 };

  // 1) necessidade de tempo por subtópico pendente
  const pending = [];
  for (const l of leaves) {
    const st = status[l.id];
    if (st?.status === 'concluido') continue;
    const peso = Number(settings.pesosDisciplinas?.[l.discipline_id] ?? 1) || 1;
    let need = base * (DIFF_FACTOR[l.difficulty] || 1) * peso * sizeFactor(l.title);
    const topicOk = topicAcc[l.id] && topicAcc[l.id].total >= minAns;
    let modo = 'normal';
    if (nivel) {
      modo = st?.difficult && modoDoSubtopico(nivel, l) === 'revisao' ? 'normal' : modoDoSubtopico(nivel, l);
      // o histórico de questões do próprio subtópico continua valendo quando é suficiente
      if (topicOk) need *= perfFactor(topicAcc[l.id], minAns);
      if (modo === 'revisao') need = Math.min(need, base) * REVISAO_FACTOR;
      if (modo === 'reforco') need *= REFORCO_FACTOR;
      contagemModos[modo]++;
    } else {
      need *= perfFactor(topicOk ? topicAcc[l.id] : discAcc[l.discipline_id], minAns);
    }
    if (st?.difficult) need *= 1.25;
    need = Math.max(MIN_BLOCK, need - (doneMinutes[l.id] || 0));
    pending.push({ ...l, need, modo });
  }

  const calendar = buildCalendar(settings, start, end);
  const capacity = calendar.reduce((s, d) => s + d.study, 0);
  const totalNeed = pending.reduce((s, p) => s + p.need, 0);
  const warnings = [];

  // 2) ajusta a necessidade à capacidade disponível
  let scale = totalNeed ? capacity / totalNeed : 1;
  // bloco mínimo: 20 min; se o prazo for curto demais, reduz até 10 min por subtópico
  let minChunk = MIN_BLOCK;
  if (pending.length * MIN_BLOCK > capacity) minChunk = Math.max(10, Math.floor(capacity / pending.length / 5) * 5);
  if (scale < 1) {
    if (pending.length * minChunk > capacity) {
      warnings.push(
        `Tempo insuficiente: seriam necessárias ao menos ${Math.ceil((pending.length * minChunk - capacity) / 60)} h a mais para cobrir todo o edital até a prova. ` +
          'Aumente a carga horária diária, cadastre férias ou reduza a reserva de revisões.'
      );
    } else if (minChunk < MIN_BLOCK) {
      warnings.push(`Prazo muito curto para o tamanho do edital: cada subtópico recebeu blocos de cerca de ${minChunk} min (leitura dirigida + questões). Considere ampliar a carga horária.`);
    }
  }
  scale = Math.min(scale, 1.3);
  // 3–4) quebra em blocos e distribui; se sobrar algum bloco (perdas de encaixe),
  // reduz um pouco o tempo por subtópico e tenta de novo — nenhum subtópico fica de fora.
  let items = [];
  let queues;
  const discs = await disciplinesOf(concursoId);
  const attempt = (sc) => {
    const round = sc < 1 ? (n) => Math.floor(n / 5) * 5 : roundTo5; // prazo curto: arredonda para baixo
    // revisão rápida (conteúdo dominado no nivelamento) pode ter blocos menores, liberando tempo para os pontos fracos
    for (const p of pending) p.minutes = Math.max(p.modo === 'revisao' ? Math.min(minChunk, REVISAO_MIN) : minChunk, round(p.need * sc));

    // 3) quebra cada subtópico em blocos (máx. 60 min cada)
    queues = new Map();
    for (const d of discs) queues.set(d.id, []);
    for (const p of pending) {
      const parts = Math.ceil(p.minutes / MAX_BLOCK);
      const per = roundTo5(p.minutes / parts);
      for (let i = 1; i <= parts; i++) queues.get(p.discipline_id).push({ topic: p, minutes: Math.max(Math.min(minChunk, p.minutes), per), part: i, parts });
    }
    const totals = new Map([...queues].map(([k, q]) => [k, q.reduce((s, b) => s + b.minutes, 0)]));
    const assigned = new Map([...queues].map(([k]) => [k, 0]));
    const discOrder = new Map(discs.map((d) => [d.id, d.ordem]));

    // 4) distribuição dia a dia
    items = [];
    const maxPerDay = Math.max(1, Number(settings.maxDisciplinasDia) || 3);
    const sequential = settings.distribuicao === 'sequencial';
    let lastDayDiscs = [];
    for (const day of calendar) {
      let ordem = 0;
      if (day.simulado) {
        items.push({ date: day.date, kind: 'simulado', title: day.final ? 'Simulado final' : `Simulado ${settings.simulados.frequencia}`, activity: 'Resolver simulado completo com tempo de prova e revisar os erros.', minutes: day.simulado, questions: 0, ordem: ordem++ });
      }
      let free = day.study;
      const dayDiscs = [];
      while (free >= minChunk) {
        const candidates = [...queues].filter(([, q]) => q.length);
        if (!candidates.length) break;
        let pool = candidates;
        if (dayDiscs.length >= maxPerDay) pool = candidates.filter(([id]) => dayDiscs.includes(id));
        if (!pool.length) break;
        let pick;
        if (sequential) {
          pick = pool.sort((a, b) => discOrder.get(a[0]) - discOrder.get(b[0]))[0][0];
        } else {
          // menor progresso relativo primeiro; evita repetir as disciplinas do dia anterior quando possível
          pool.sort((a, b) => {
            const ra = assigned.get(a[0]) / totals.get(a[0]);
            const rb = assigned.get(b[0]) / totals.get(b[0]);
            const pa = lastDayDiscs.includes(a[0]) && !dayDiscs.includes(a[0]) ? 0.02 : 0;
            const pb = lastDayDiscs.includes(b[0]) && !dayDiscs.includes(b[0]) ? 0.02 : 0;
            return ra + pa - (rb + pb) || discOrder.get(a[0]) - discOrder.get(b[0]);
          });
          pick = pool[0][0];
        }
        const q = queues.get(pick);
        const block = q[0];
        let minutes = block.minutes;
        if (minutes > free) {
          // divide o bloco se sobrar pelo menos MIN_BLOCK para cada lado
          if (free >= minChunk && minutes - free >= minChunk) {
            block.minutes -= free;
            minutes = free;
          } else if (dayDiscs.length === 0 || free >= minutes - 10) {
            minutes = Math.min(minutes, free); // aceita bloco levemente menor
            q.shift();
          } else break;
        } else q.shift();
        assigned.set(pick, assigned.get(pick) + minutes);
        if (!dayDiscs.includes(pick)) dayDiscs.push(pick);
        const t = block.topic;
        const theory = block.part === 1;
        items.push({
          date: day.date,
          kind: 'estudo',
          discipline_id: t.discipline_id,
          topic_id: t.id,
          title: t.title,
          activity: t.modo === 'revisao'
            ? 'Revisão rápida e questões (domínio identificado no nivelamento)'
            : t.modo === 'reforco'
              ? (theory ? 'Reforço: teoria detalhada e exercícios (ponto fraco no nivelamento)' : 'Reforço: continuação, teoria e questões')
              : minutes <= 15 ? 'Leitura dirigida e questões' : minutes <= 25 ? 'Leitura e revisão' : theory ? 'Teoria e exercícios' : 'Continuação: teoria e questões',
          minutes,
          questions: Math.max(5, Math.round(minutes * QUESTIONS_PER_MIN)),
          part: block.part,
          parts: block.parts,
          ordem: ordem++,
        });
        free -= minutes;
      }
      if (dayDiscs.length) lastDayDiscs = dayDiscs;
      if (day.review > 0) {
        items.push({ date: day.date, kind: 'revisao', title: 'Revisões programadas', activity: 'Revisão espaçada dos conteúdos do dia e questões erradas (ver "Revisões pendentes").', minutes: day.review, questions: 10, ordem: ordem++ });
      }
      // tempo livre (sobra de capacidade) e período final: revisão geral por disciplina
      const leftover = day.finalFree + (free >= minChunk && ![...queues].some(([, q]) => q.length) ? free : 0);
      if (leftover >= MIN_BLOCK) {
        const weak = rankWeakDisciplines(discs, discAcc, minAns, day.date, nivelPct);
        const n = Math.min(maxPerDay, Math.max(1, Math.floor(leftover / 40)));
        const each = Math.floor(leftover / n / 5) * 5;
        for (let i = 0; i < n; i++) {
          const d = weak[i % weak.length];
          items.push({ date: day.date, kind: 'revisao_geral', discipline_id: d.id, title: `Revisão geral – ${d.name}`, activity: 'Revisão de resumos, flashcards e bateria de questões da disciplina.', minutes: each, questions: Math.round(each / 3), ordem: ordem++ });
        }
      }
    }

    return [...queues.values()].reduce((t, q) => t + q.length, 0);
  };
  let usedScale = scale;
  let remaining = attempt(usedScale);
  for (const mc of [minChunk, 15, 10].filter((m, i, arr) => m <= minChunk && arr.indexOf(m) === i)) {
    if (!remaining) break;
    minChunk = mc;
    usedScale = scale;
    remaining = attempt(usedScale);
    for (let i = 0; remaining && i < 40 && usedScale > 0.02; i++) {
      usedScale *= 0.93;
      remaining = attempt(usedScale);
    }
  }
  if (!warnings.length) {
    const planned = items.filter((it) => it.kind === 'estudo').reduce((t, it) => t + it.minutes, 0);
    const pct = totalNeed ? Math.round((planned / totalNeed) * 100) : 100;
    if (pct < 95) warnings.push(`Carga apertada: o edital recebeu ${pct}% do tempo de referência (média de ${Math.round(planned / pending.length)} min por subtópico)${minChunk < MIN_BLOCK ? `, com blocos a partir de ${minChunk} min` : ''}. Para estudar com mais profundidade, aumente a carga horária ou cadastre férias.`);
  }
  if (remaining) warnings.push(`${remaining} bloco(s) de estudo não couberam no calendário até a prova.`);

  // 5) grava (preserva concluídos e estudos extras)
  await tx(async () => {
    await run(`DELETE FROM schedule_items WHERE user_id = ? AND concurso_id = ? AND status != 'concluido' AND kind != 'extra'`, userId, concursoId);
    const ins = `INSERT INTO schedule_items (user_id, concurso_id, date, kind, discipline_id, topic_id, title, activity, minutes, questions, ordem, part, parts)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;
    await batch(items.map((it) => [ins, userId, concursoId, it.date, it.kind, it.discipline_id ?? null, it.topic_id ?? null, it.title, it.activity, it.minutes, it.questions, it.ordem, it.part || 1, it.parts || 1]));
  });

  return {
    inicio: start,
    fim: end,
    dias: calendar.length,
    subtopicosPendentes: pending.length,
    horasDisponiveis: Math.round(calendar.reduce((s, d) => s + d.cap, 0) / 60),
    horasEstudo: Math.round(capacity / 60),
    horasRevisao: Math.round(calendar.reduce((s, d) => s + d.review, 0) / 60),
    simulados: calendar.filter((d) => d.simulado).length,
    itens: items.length,
    modo: nivel ? 'nivelamento' : 'padrao',
    nivelamento: nivel ? { data: nivel.finished_at, ...contagemModos } : null,
    avisos: warnings,
  };
}

function rankWeakDisciplines(discs, acc, minAns, seed, nivelPct = {}) {
  const score = (d) => {
    const a = acc[d.id];
    return a && a.total >= minAns ? a.correct / a.total : nivelPct[d.id] ?? 0.6;
  };
  const rot = Number(seed.replace(/-/g, '')) % discs.length; // rotação diária para variar
  const rotated = [...discs.slice(rot), ...discs.slice(0, rot)];
  return rotated.sort((a, b) => score(a) - score(b));
}

/** Atividades atrasadas (pendentes em datas passadas). */
export async function overdueItems(userId, concursoId) {
  return await all(
    `SELECT * FROM schedule_items WHERE user_id = ? AND concurso_id = ? AND status = 'pendente' AND date < ? ORDER BY date, ordem`,
    userId, concursoId, today()
  );
}

/** Reprograma uma atividade para o próximo dia com capacidade livre (ou para a data informada). */
export async function rescheduleItem(userId, concursoId, itemId, targetDate = null) {
  const item = await get('SELECT * FROM schedule_items WHERE id = ? AND user_id = ? AND concurso_id = ?', itemId, userId, concursoId);
  if (!item) throw new Error('Atividade não encontrada');
  if (item.status === 'concluido') throw new Error('Atividade já concluída');
  const settings = await getSettings(userId, concursoId);
  const end = addDays(settings.dataProva, -1);
  let date = targetDate;
  if (!date) {
    for (let d = addDays(today() > item.date ? today() : item.date, 1); d <= end; d = addDays(d, 1)) {
      const cap = minutesForDate(settings, d, weekday(d));
      const used = (await get(`SELECT COALESCE(SUM(minutes), 0) AS m FROM schedule_items WHERE user_id = ? AND concurso_id = ? AND date = ? AND status != 'reprogramado'`, userId, concursoId, d)).m;
      if (cap - used >= item.minutes) { date = d; break; }
    }
    if (!date) throw new Error('Não há dia com tempo livre suficiente até a prova. Regenere o cronograma ou aumente a carga horária.');
  }
  const maxOrd = (await get('SELECT COALESCE(MAX(ordem), 0) AS m FROM schedule_items WHERE user_id = ? AND concurso_id = ? AND date = ?', userId, concursoId, date)).m;
  await run('UPDATE schedule_items SET date = ?, ordem = ? WHERE id = ?', date, maxOrd + 1, itemId);
  return date;
}
