import { useSearchParams } from 'react-router-dom';
import { useState } from 'react';
import { plain } from '../components/RichText.jsx';
import { useConcurso } from '../context.jsx';
import { Card, Spinner, ErrorBox, Empty, Modal, Tabs, useLoad, useToast } from '../components/ui.jsx';
import QuestionCard, { OriginBadge } from '../components/QuestionCard.jsx';
import { fmtDate } from '../util.js';

export function useTopics() {
  const { api, cid } = useConcurso();
  return useLoad(() => api.get('/syllabus'), [cid]);
}

export default function Questoes() {
  const { cid, api, info } = useConcurso();
  const [tab, setTab] = useState('resolver');
  const [params] = useSearchParams();
  const [f, setF] = useState({ status: '', discipline_id: params.get('discipline_id') || '', topic_id: params.get('topic_id') || '', banca: '', difficulty: '', ano: '', origin: params.get('origin') || '' });
  const [page, setPage] = useState(0);
  const qs = new URLSearchParams(Object.entries({ ...f, limit: 10, offset: page * 10 }).filter(([, v]) => v !== '')).toString();
  const { data, loading, error, reload } = useLoad(() => api.get(`/questions?${qs}`), [cid, qs]);
  const meta = useLoad(() => api.get('/questions/meta'), [cid]);
  const syl = useTopics();
  const [form, setForm] = useState(null);
  const set = (k) => (e) => { setF({ ...f, [k]: e.target.value, ...(k === 'discipline_id' ? { topic_id: '' } : {}) }); setPage(0); };
  const topics = syl.data?.find((d) => d.id === Number(f.discipline_id))?.topics || [];

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>Banco de questões</h1>
          <p className="muted">{meta.data ? `${meta.data.total} questões cadastradas neste concurso.` : ''} Questões oficiais são priorizadas; questões geradas por IA são sempre identificadas como autorais.</p>
        </div>
        <div className="row"><button className="primary" onClick={() => setForm({})}>+ Cadastrar questões</button></div>
      </div>
      <Tabs tabs={[['resolver', 'Resolver'], ['historico', 'Histórico de respostas']]} value={tab} onChange={setTab} />

      {tab === 'resolver' ? (
        <>
          <div className="filters card">
            <label className="field"><span>Situação</span>
              <select value={f.status} onChange={set('status')}>
                <option value="">Todas</option><option value="nao_resolvidas">Não resolvidas</option><option value="resolvidas">Já resolvidas</option><option value="erradas">Erradas (última tentativa)</option><option value="favoritas">Favoritas</option>
              </select>
            </label>
            <label className="field"><span>Disciplina</span>
              <select value={f.discipline_id} onChange={set('discipline_id')}><option value="">Todas</option>{syl.data?.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select>
            </label>
            <label className="field"><span>Assunto / subtópico</span>
              <select value={f.topic_id} onChange={set('topic_id')} disabled={!f.discipline_id}><option value="">Todos</option>{topics.map((t) => <option key={t.id} value={t.id}>{'— '.repeat(t.depth)}{t.title.slice(0, 80)}</option>)}</select>
            </label>
            <label className="field"><span>Banca</span>
              <select value={f.banca} onChange={set('banca')}><option value="">Todas</option>{meta.data?.bancas.map((b) => <option key={b}>{b}</option>)}</select>
            </label>
            <label className="field"><span>Ano</span>
              <select value={f.ano} onChange={set('ano')}><option value="">Todos</option>{meta.data?.anos.map((b) => <option key={b}>{b}</option>)}</select>
            </label>
            <label className="field"><span>Dificuldade</span>
              <select value={f.difficulty} onChange={set('difficulty')}><option value="">Todas</option><option value="1">Fácil</option><option value="2">Médio</option><option value="3">Difícil</option></select>
            </label>
            <label className="field"><span>Origem</span>
              <select value={f.origin} onChange={set('origin')}><option value="">Todas</option><option value="oficial">Oficiais</option><option value="inedita_fcc">Inéditas estilo FCC</option>{info?.apostila && <option value="apostila">Apostila Elite Concurso</option>}<option value="autoral_ia">Autorais (IA)</option><option value="autoral_usuario">Autorais (minhas)</option></select>
            </label>
          </div>
          <ErrorBox error={error} />
          {loading && !data ? <Spinner /> : data?.items.length ? (
            <>
              {data.items.map((q, i) => <QuestionCard key={q.id} q={q} index={page * 10 + i + 1} onAnswered={() => meta.reload()} />)}
              <div className="row between">
                <small className="muted">{data.total} questões encontradas</small>
                <div className="row">
                  <button disabled={page === 0} onClick={() => setPage(page - 1)}>‹ Anterior</button>
                  <span>Página {page + 1} de {Math.max(1, Math.ceil(data.total / 10))}</span>
                  <button disabled={(page + 1) * 10 >= data.total} onClick={() => setPage(page + 1)}>Próxima ›</button>
                </div>
              </div>
            </>
          ) : (
            <Card>
              <Empty title="Nenhuma questão encontrada">
                <p>O banco começa vazio: a plataforma não inventa questões oficiais. Cadastre questões reais de provas anteriores (FCC, FGV, Cebraspe, Vunesp…) com banca, ano e fonte, importe um arquivo JSON, ou gere questões inéditas com IA (identificadas como autorais) na página de cada conteúdo.</p>
                <button className="primary" onClick={() => setForm({})}>Cadastrar questões</button>
              </Empty>
            </Card>
          )}
        </>
      ) : <History />}

      {form && <QuestionForm syl={syl.data || []} onClose={() => setForm(null)} onSaved={() => { reload(); meta.reload(); }} />}
    </div>
  );
}

function History() {
  const { api, cid } = useConcurso();
  const { data, loading } = useLoad(() => api.get('/questions/history?limit=300'), [cid]);
  const [redo, setRedo] = useState(null);
  if (loading && !data) return <Spinner />;
  if (!data.length) return <Card><Empty>Nenhuma questão respondida ainda.</Empty></Card>;
  return (
    <Card>
      <div className="table-wrap">
        <table className="table">
          <thead><tr><th>Data</th><th>Questão</th><th>Disciplina / assunto</th><th>Resposta</th><th>Gabarito</th><th>Resultado</th><th></th></tr></thead>
          <tbody>
            {data.map((a) => (
              <tr key={a.id}>
                <td style={{ whiteSpace: 'nowrap' }}>{fmtDate(a.answered_at)}{a.simulado_id ? <div><small>simulado</small></div> : null}</td>
                <td>{plain(a.statement)}…</td>
                <td><small>{a.discipline}<br />{a.topic}</small></td>
                <td>{a.chosen || '—'}</td>
                <td>{a.correct}</td>
                <td>{a.is_correct ? <span className="badge green">✓ acerto</span> : <span className="badge red">✗ erro</span>}</td>
                <td>{!a.is_correct && <button className="small" onClick={() => setRedo(a.question_id)}>Refazer</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {redo && <RedoModal id={redo} onClose={() => setRedo(null)} />}
    </Card>
  );
}

export function RedoModal({ id, onClose }) {
  const { api } = useConcurso();
  const { data } = useLoad(() => api.get(`/questions/${id}/full`), [id]);
  return (
    <Modal title="Refazer questão" wide onClose={onClose}>
      {data ? <QuestionCard q={{ ...data, alternatives: data.alternatives.map(({ letter, text }) => ({ letter, text })) }} /> : <Spinner />}
    </Modal>
  );
}

const EMPTY_ALTS = ['A', 'B', 'C', 'D', 'E'].map((letter) => ({ letter, text: '', explanation: '' }));

export function QuestionForm({ syl, onClose, onSaved, initial }) {
  const { api } = useConcurso();
  const toast = useToast();
  const [tab, setTab] = useState('manual');
  const [q, setQ] = useState(initial || { origin: 'oficial', banca: 'FCC', ano: '', orgao: '', cargo: '', source_ref: '', difficulty: 2, discipline_id: '', topic_id: '', statement: '', alternatives: EMPTY_ALTS, correct: 'A', comment: '' });
  const [json, setJson] = useState('');
  const [busy, setBusy] = useState(false);
  const topics = syl.find((d) => d.id === Number(q.discipline_id))?.topics || [];
  const set = (k) => (e) => setQ({ ...q, [k]: e.target.value });
  const setAlt = (i, k) => (e) => setQ({ ...q, alternatives: q.alternatives.map((a, j) => (j === i ? { ...a, [k]: e.target.value } : a)) });

  const save = async () => {
    setBusy(true);
    try {
      const body = { ...q, discipline_id: q.discipline_id || null, topic_id: q.topic_id || null };
      if (initial?.id) await api.put(`/questions/${initial.id}`, body);
      else await api.post('/questions', body);
      toast('Questão salva');
      onSaved();
      if (initial?.id) onClose();
      else setQ({ ...q, statement: '', alternatives: EMPTY_ALTS, comment: '' });
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setBusy(false);
    }
  };
  const importJson = async () => {
    try {
      const r = await api.post('/questions/import', { questions: JSON.parse(json) });
      toast(`${r.inserted} questões importadas${r.errors.length ? `, ${r.errors.length} com erro` : ''}`, r.errors.length ? 'error' : 'ok');
      if (r.errors.length) alert(r.errors.join('\n'));
      onSaved();
    } catch (e) {
      toast(e.message, 'error');
    }
  };

  return (
    <Modal title={initial?.id ? 'Editar questão' : 'Cadastrar questões'} wide onClose={onClose}>
      {!initial && <Tabs tabs={[['manual', 'Formulário'], ['json', 'Importar JSON']]} value={tab} onChange={setTab} />}
      {tab === 'manual' ? (
        <div className="stack" style={{ gap: 12 }}>
          <div className="grid g3">
            <label className="field"><span>Origem</span>
              <select value={q.origin} onChange={set('origin')}><option value="oficial">Oficial (prova anterior)</option><option value="autoral_usuario">Autoral (criada por mim)</option></select>
            </label>
            <label className="field"><span>Banca {q.origin === 'oficial' && '*'}</span><input value={q.banca || ''} onChange={set('banca')} /></label>
            <label className="field"><span>Ano {q.origin === 'oficial' && '*'}</span><input type="number" value={q.ano || ''} onChange={set('ano')} /></label>
            <label className="field"><span>Órgão / concurso {q.origin === 'oficial' && '*'}</span><input value={q.orgao || ''} onChange={set('orgao')} placeholder="Ex.: BANESTES" /></label>
            <label className="field"><span>Cargo</span><input value={q.cargo || ''} onChange={set('cargo')} /></label>
            <label className="field"><span>Fonte / referência</span><input value={q.source_ref || ''} onChange={set('source_ref')} placeholder="Caderno, prova, link…" /></label>
            <label className="field"><span>Disciplina</span>
              <select value={q.discipline_id || ''} onChange={(e) => setQ({ ...q, discipline_id: e.target.value, topic_id: '' })}><option value="">—</option>{syl.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select>
            </label>
            <label className="field"><span>Assunto / subtópico</span>
              <select value={q.topic_id || ''} onChange={set('topic_id')}><option value="">—</option>{topics.map((t) => <option key={t.id} value={t.id}>{'— '.repeat(t.depth)}{t.title.slice(0, 80)}</option>)}</select>
            </label>
            <label className="field"><span>Dificuldade</span>
              <select value={q.difficulty} onChange={set('difficulty')}><option value={1}>Fácil</option><option value={2}>Médio</option><option value={3}>Difícil</option></select>
            </label>
          </div>
          <label className="field"><span>Enunciado *</span><textarea value={q.statement} onChange={set('statement')} style={{ minHeight: 120 }} /></label>
          {q.alternatives.map((a, i) => (
            <div key={i} className="grid g2" style={{ gap: 8 }}>
              <label className="field"><span>Alternativa {a.letter}</span><input value={a.text} onChange={setAlt(i, 'text')} /></label>
              <label className="field"><span>Explicação da alternativa {a.letter} (opcional)</span><input value={a.explanation} onChange={setAlt(i, 'explanation')} /></label>
            </div>
          ))}
          <small className="muted">Para questões Certo/Errado, preencha A = “Certo” e B = “Errado” e deixe as demais vazias.</small>
          <div className="grid g3">
            <label className="field"><span>Gabarito *</span>
              <select value={q.correct} onChange={set('correct')}>{q.alternatives.filter((a) => a.text.trim()).map((a) => <option key={a.letter}>{a.letter}</option>)}</select>
            </label>
          </div>
          <label className="field"><span>Comentário explicativo</span><textarea value={q.comment} onChange={set('comment')} /></label>
          <div className="row"><button className="primary" disabled={busy} onClick={save}>Salvar questão</button><button onClick={onClose}>Fechar</button></div>
        </div>
      ) : (
        <div className="stack">
          <p className="muted">Cole um array JSON. Campos: <code>origin</code> (oficial | autoral_usuario), <code>banca</code>, <code>ano</code>, <code>orgao</code>, <code>cargo</code>, <code>source_ref</code>, <code>discipline</code> (nome exato), <code>topic</code> (texto exato do tópico), <code>difficulty</code> (1-3), <code>statement</code>, <code>alternatives</code> [{'{'}letter, text, explanation{'}'}], <code>correct</code>, <code>comment</code>. Questões oficiais sem banca/ano/fonte são recusadas.</p>
          <textarea value={json} onChange={(e) => setJson(e.target.value)} style={{ minHeight: 260, fontFamily: 'monospace', fontSize: '0.8rem' }} placeholder='[{"origin":"oficial","banca":"FCC","ano":2018,"orgao":"BANRISUL","discipline":"Matemática Financeira","statement":"…","alternatives":[{"letter":"A","text":"…"}],"correct":"C","comment":"…"}]' />
          <div className="row"><button className="primary" onClick={importJson}>Importar</button></div>
        </div>
      )}
    </Modal>
  );
}

export { OriginBadge };
