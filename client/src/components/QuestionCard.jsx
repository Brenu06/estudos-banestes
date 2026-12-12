import { useState } from 'react';
import RichText from './RichText.jsx';
import { useConcurso } from '../context.jsx';
import { useToast } from './ui.jsx';
import Markdown from './Markdown.jsx';
import CopyToClaude, { promptQuestao } from './CopyToClaude.jsx';
import { DIFF_LABEL, ORIGIN_LABEL } from '../util.js';

/** Onde encontrar a questão no material da Elite Concurso (PDF e número). */
export function fonteElite(ref = '') {
  let m = ref.match(/^Elite Concurso · Questões comentadas · (.+) · nº (\d+)$/);
  if (m) return `PDF "Bônus 2 – Questões Comentadas", capítulo ${m[1]}, questão ${m[2]}`;
  m = ref.match(/^Elite Concurso · Simulado (\d+) · questão (\d+)$/);
  if (m) return `PDF "Bônus 3 – Simulados", Simulado ${m[1]}, questão ${m[2]}`;
  return '';
}

export function OriginBadge({ q }) {
  if (q.origin === 'oficial') return <span className="badge green" title="Questão real de concurso anterior">Oficial · {q.banca} {q.ano}{q.orgao ? ` · ${q.orgao}` : ''}</span>;
  if (q.origin === 'apostila') return <span className="badge blue" title={q.source_ref || 'Material da Elite Concurso (não oficial)'}>Apostila · Elite Concurso</span>;
  return <span className="badge violet" title="Questão inédita, não oficial: nunca foi aplicada em prova">{ORIGIN_LABEL[q.origin]}</span>;
}

/**
 * Exibe uma questão: seleção de alternativa, confirmação, correção,
 * gabarito, comentário e explicação de cada alternativa.
 */
export default function QuestionCard({ q, index, onAnswered, onFavorite }) {
  const { api, info } = useConcurso();
  const toast = useToast();
  const [chosen, setChosen] = useState(null);
  const [result, setResult] = useState(null);
  const [addNb, setAddNb] = useState(true);
  const [busy, setBusy] = useState(false);
  const [aiText, setAiText] = useState(null);
  const [fav, setFav] = useState(!!q.favorite);

  const confirmAnswer = async () => {
    setBusy(true);
    try {
      const r = await api.post(`/questions/${q.id}/answer`, { chosen, addToNotebook: addNb });
      setResult(r);
      onAnswered?.(r);
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setBusy(false);
    }
  };
  const explain = async () => {
    setAiText('…');
    try {
      const r = await api.post('/ai/tool', { action: 'explicar_questao', questionId: q.id });
      setAiText(r.text);
    } catch (e) {
      setAiText(null);
      toast(e.message, 'error');
    }
  };
  const toggleFav = async () => {
    const r = await api.post(`/questions/${q.id}/favorite`, {});
    setFav(r.favorite);
    onFavorite?.(r.favorite);
  };
  const addToNotebook = async () => {
    await api.post(`/notebook/${q.id}`, {});
    setResult({ ...result, inNotebook: true });
    toast('Adicionada ao caderno de erros');
  };

  const alts = result ? result.alternatives : q.alternatives;
  return (
    <article className="card">
      <div className="row between" style={{ marginBottom: 8 }}>
        <div className="row" style={{ gap: 6 }}>
          {index != null && <strong>Questão {index}</strong>}
          <OriginBadge q={q} />
          {q.discipline && <span className="badge">{q.discipline}</span>}
          {q.topic && <span className="badge" title={q.topic}>{q.topic.length > 50 ? q.topic.slice(0, 48) + '…' : q.topic}</span>}
          <span className="badge">{DIFF_LABEL[q.difficulty]}</span>
          {q.times_answered > 0 && <span className="badge" title="Já respondida">{q.last_correct ? '✓' : '✗'} respondida {q.times_answered}x</span>}
        </div>
        <button className="small ghost" onClick={toggleFav} aria-pressed={fav} title="Favorita">{fav ? '★' : '☆'}</button>
      </div>
      {q.origin === 'apostila' && fonteElite(q.source_ref) && <small className="muted" style={{ display: 'block', marginTop: -4, marginBottom: 8 }}>Fonte: {fonteElite(q.source_ref)}</small>}
      <div className="question"><RichText text={q.statement} /></div>
      <div className="alts" role="radiogroup">
        {alts.map((a) => {
          let cls = '';
          if (result) {
            if (a.letter === result.answer) cls = 'correct';
            else if (a.letter === result.chosen) cls = 'wrong';
          } else if (a.letter === chosen) cls = 'selected';
          return (
            <div key={a.letter}>
              <button className={`alt ${cls}`} role="radio" aria-checked={chosen === a.letter} disabled={!!result} onClick={() => setChosen(a.letter)}>
                <span className="letter">{a.letter}</span>
                <span><RichText text={a.text} /></span>
              </button>
              {result && a.explanation && <div className="alt-exp">{a.explanation}</div>}
            </div>
          );
        })}
      </div>
      {!result ? (
        <div className="row">
          <button className="primary" disabled={!chosen || busy} onClick={confirmAnswer}>Confirmar resposta</button>
          <label className="check"><input type="checkbox" checked={addNb} onChange={(e) => setAddNb(e.target.checked)} /> Se errar, adicionar ao caderno de erros</label>
          <CopyToClaude label="Pedir ajuda ao Claude" className="small ghost" text={() => promptQuestao(info, q)} />
        </div>
      ) : (
        <div className="stack" style={{ gap: 10 }}>
          <div className={`alert ${result.correct ? 'ok' : 'error'}`}>
            <strong>{result.correct ? '✓ Você acertou!' : `✗ Você errou. Gabarito: ${result.answer}`}</strong>
          </div>
          {result.comment && <div><strong>Comentário:</strong><Markdown text={result.comment} /></div>}
          <small className="muted">
            Fonte: {q.origin === 'oficial' ? `${q.banca} – ${q.ano}${q.orgao ? ` – ${q.orgao}` : ''}${q.cargo ? ` – ${q.cargo}` : ''}${q.source_ref ? ` (${q.source_ref})` : ''}` : `${ORIGIN_LABEL[q.origin]}${q.source_ref ? ` – ${q.source_ref}` : ''}`}
          </small>
          <div className="row">
            {!result.correct && !result.inNotebook && <button className="small" onClick={addToNotebook}>Adicionar ao caderno de erros</button>}
            {result.inNotebook && <span className="badge red">No caderno de erros</span>}
            <CopyToClaude text={() => promptQuestao(info, { ...q, alternatives: result.alternatives }, { chosen: result.chosen, answer: result.answer })} />
            <button className="small" onClick={explain}>✦ Explicar com IA</button>
            <button className="small ghost" onClick={() => { setResult(null); setChosen(null); setAiText(null); }}>Refazer</button>
          </div>
          {aiText && (aiText === '…' ? <small>Gerando explicação…</small> : <div className="card" style={{ background: 'var(--surface-2)' }}><Markdown text={aiText} /></div>)}
        </div>
      )}
    </article>
  );
}
