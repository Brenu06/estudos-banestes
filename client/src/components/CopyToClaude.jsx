import { useState } from 'react';
import { useConcurso } from '../context.jsx';
import { useToast } from './ui.jsx';

/**
 * Monta um texto pronto para colar no claude.ai (usa a assinatura do Claude,
 * sem chave de API) e copia para a área de transferência.
 */
async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // navegadores sem permissão de clipboard: cópia pelo método antigo
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  }
}

const cabecalho = (info) =>
  `Estou estudando para o concurso ${info.concurso.nomeCompleto || info.concurso.nome} (banca ${info.concurso.banca}).`;

const altsTexto = (alts) => alts.map((a) => `${a.letter}) ${a.text}`).join('\n');

/** Questão: antes de responder pede ajuda sem entregar a resposta; depois pede a correção comentada. */
export function promptQuestao(info, q, { chosen, answer } = {}) {
  const local = [q.discipline && `Disciplina: ${q.discipline}`, q.topic && `Assunto do edital: ${q.topic}`].filter(Boolean).join('\n');
  const base = `${cabecalho(info)}\n${local}\n\nQuestão:\n${q.statement}\n\n${altsTexto(q.alternatives)}`;
  if (!answer) {
    return `${base}\n\nAinda não respondi. Me ajude a raciocinar sobre esta questão sem me dar a resposta logo de cara: aponte o conceito cobrado e o que devo observar em cada alternativa.`;
  }
  const acertou = chosen === answer;
  return `${base}\n\nMarquei a alternativa ${chosen || '(nenhuma)'} e o gabarito é ${answer}${acertou ? ' (acertei)' : ' (errei)'}.\n\n${
    acertou
      ? 'Explique por que o gabarito está correto e por que cada uma das outras alternativas está errada, para eu consolidar o conteúdo.'
      : `Explique por que errei: o que a alternativa ${chosen} tem de errado, por que a ${answer} está correta e qual é o conceito que eu preciso revisar. Analise também as demais alternativas.`
  } Ao final, dê uma dica curta de como a banca costuma cobrar esse assunto.`;
}

export function promptConteudo(info, { discipline, path, title }) {
  return `${cabecalho(info)}\n\nDisciplina: ${discipline}\nTópico do edital: ${[...path.slice(0, -1), title].join(' › ')}\n\nMe explique esse tópico de forma didática e direta, focando no que costuma ser cobrado em prova: conceitos principais, exemplos, pegadinhas comuns da banca e um resumo final em tópicos. Depois, faça 3 questões de múltipla escolha (5 alternativas, A a E) no estilo da banca, sem mostrar o gabarito, para eu responder aqui.`;
}

export default function CopyToClaude({ text, label = 'Copiar para o Claude', className = 'small' }) {
  const toast = useToast();
  const [done, setDone] = useState(false);
  const click = async () => {
    const t = typeof text === 'function' ? text() : text;
    if (await copyText(t)) {
      setDone(true);
      setTimeout(() => setDone(false), 2500);
      toast('Copiado! Abra o claude.ai e cole (Ctrl+V) na conversa.');
    } else toast('Não foi possível copiar automaticamente.', 'error');
  };
  return (
    <span className="row" style={{ gap: 4, display: 'inline-flex' }}>
      <button type="button" className={className} onClick={click} title="Copia um texto pronto para colar no claude.ai">
        {done ? '✓ Copiado' : `⧉ ${label}`}
      </button>
      <a className={`btn ${className} ghost`} href="https://claude.ai/new" target="_blank" rel="noopener noreferrer" title="Abrir o claude.ai em outra aba">Abrir Claude ↗</a>
    </span>
  );
}
