import { useState } from 'react';
import RichText, { plain } from '../components/RichText.jsx';
import { Link, useNavigate } from 'react-router-dom';
import { useConcurso } from '../context.jsx';
import { Card, Spinner, ErrorBox, Empty, useLoad, useToast } from '../components/ui.jsx';
import Markdown from '../components/Markdown.jsx';
import { OriginBadge } from '../components/QuestionCard.jsx';
import { RedoModal } from './Questoes.jsx';
import { fmtDate } from '../util.js';
import CopyToClaude, { promptQuestao } from '../components/CopyToClaude.jsx';

export default function CadernoErros() {
  const { cid, api, info } = useConcurso();
  const nav = useNavigate();
  const toast = useToast();
  const [f, setF] = useState({ discipline_id: '', topic_id: '' });
  const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString();
  const { data, loading, error, reload } = useLoad(() => api.get(`/notebook?${qs}`), [cid, qs]);
  const [open, setOpen] = useState({});
  const [notes, setNotes] = useState({});
  const [redo, setRedo] = useState(null);

  const startSim = async () => {
    try {
      const r = await api.post('/simulados', { kind: 'caderno_erros', config: { disciplineIds: f.discipline_id ? [Number(f.discipline_id)] : [] } });
      nav(`/c/${cid}/simulados/${r.id}`);
    } catch (e) {
      toast(e.message, 'error');
    }
  };

  if (loading && !data) return <Spinner />;
  if (error) return <ErrorBox error={error} />;
  return (
    <div className="stack">
      <div className="page-head">
        <div><h1>Caderno de erros</h1><p className="muted">{data.items.length} questão(ões). Ao errar uma questão, ela pode ser adicionada automaticamente aqui.</p></div>
        <button className="primary" disabled={!data.items.length} onClick={startSim}>Gerar simulado com o caderno</button>
      </div>
      <div className="grid g3">
        <Card title="Onde você mais erra" className="span2">
          {data.byTopic.length ? (
            <table className="table"><thead><tr><th>Disciplina</th><th>Assunto</th><th>Questões no caderno</th><th></th></tr></thead>
              <tbody>{data.byTopic.slice(0, 10).map((t, i) => (
                <tr key={i}><td>{t.discipline || '—'}</td><td>{t.topic || '—'}</td><td>{t.n}</td>
                  <td>{t.topic_id && <button className="small" onClick={() => setF({ discipline_id: String(t.discipline_id), topic_id: String(t.topic_id) })}>Filtrar</button>}</td></tr>
              ))}</tbody></table>
          ) : <Empty>Sem dados ainda.</Empty>}
        </Card>
        <Card title="Filtros">
          <label className="field"><span>Disciplina</span>
            <select value={f.discipline_id} onChange={(e) => setF({ discipline_id: e.target.value, topic_id: '' })}><option value="">Todas</option>{info.disciplines.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select>
          </label>
          {f.topic_id && <button className="small mt" onClick={() => setF({ ...f, topic_id: '' })}>Limpar filtro de assunto</button>}
        </Card>
      </div>
      {data.items.length ? data.items.map((q) => (
        <Card key={q.question_id}>
          <div className="row between">
            <div className="row" style={{ gap: 6 }}>
              <OriginBadge q={q} />
              <span className="badge">{q.discipline || 'Sem disciplina'}</span>
              {q.topic && <Link className="badge" to={`/c/${cid}/conteudo/${q.topic_id}`}>{q.topic.slice(0, 60)}</Link>}
              <span className="badge red">Errou {q.times_wrong}x</span>
              <small className="muted">Último erro: {fmtDate(q.last_wrong_at || q.added_at)}</small>
            </div>
            <div className="row" style={{ gap: 4 }}>
              <CopyToClaude text={() => promptQuestao(info, q, { chosen: q.last_wrong_choice, answer: q.correct })} />
              <button className="small" onClick={() => setRedo(q.question_id)}>Refazer</button>
              <button className="small ghost danger" onClick={async () => { await api.del(`/notebook/${q.question_id}`); reload(); }}>Remover</button>
            </div>
          </div>
          <div className="question mt" style={{ cursor: 'pointer' }} onClick={() => setOpen({ ...open, [q.question_id]: !open[q.question_id] })}>
            {open[q.question_id] ? <RichText text={q.statement} /> : plain(q.statement).slice(0, 220) + (q.statement.length > 220 ? '… (ver mais)' : '')}
          </div>
          {open[q.question_id] && (
            <>
              <div className="alts">
                {q.alternatives.map((a) => (
                  <div key={a.letter}>
                    <div className={`alt btn ${a.letter === q.correct ? 'correct' : a.letter === q.last_wrong_choice ? 'wrong' : ''}`}><span className="letter">{a.letter}</span><span><RichText text={a.text} /></span></div>
                    {a.explanation && <div className="alt-exp">{a.explanation}</div>}
                  </div>
                ))}
              </div>
              <p><strong>Sua resposta:</strong> {q.last_wrong_choice || '—'} · <strong>Resposta correta:</strong> {q.correct}</p>
              {q.comment && <><strong>Explicação</strong><Markdown text={q.comment} /></>}
            </>
          )}
          <label className="field mt"><span>Observações pessoais</span>
            <textarea style={{ minHeight: 60 }} value={notes[q.question_id] ?? q.notes} onChange={(e) => setNotes({ ...notes, [q.question_id]: e.target.value })}
              onBlur={async () => { if (notes[q.question_id] != null && notes[q.question_id] !== q.notes) { await api.put(`/notebook/${q.question_id}`, { notes: notes[q.question_id] }); toast('Observação salva'); } }} />
          </label>
        </Card>
      )) : <Card><Empty>Nenhuma questão no caderno de erros.</Empty></Card>}
      {redo && <RedoModal id={redo} onClose={() => { setRedo(null); reload(); }} />}
    </div>
  );
}
