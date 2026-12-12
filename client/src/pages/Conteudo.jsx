import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useConcurso } from '../context.jsx';
import CopyToClaude, { promptConteudo } from '../components/CopyToClaude.jsx';
import { Card, Spinner, ErrorBox, Empty, Tabs, Modal, DomainBadge, useLoad, useToast } from '../components/ui.jsx';
import Markdown from '../components/Markdown.jsx';
import QuestionCard from '../components/QuestionCard.jsx';
import { STATUS_LABEL, fmtDate, fmtMin, pct } from '../util.js';

const FIELDS = {
  theory: { label: 'Material teórico', ai: 'explicar' },
  summary: { label: 'Resumo', ai: 'resumir' },
  examples: { label: 'Exemplos práticos', ai: 'exemplos' },
  notes: { label: 'Anotações pessoais' },
};

export default function Conteudo() {
  const { topicId } = useParams();
  const { cid, api, info } = useConcurso();
  const toast = useToast();
  const { data, loading, error, reload } = useLoad(() => api.get(`/topics/${topicId}`), [cid, topicId]);
  const [tab, setTab] = useState('theory');
  const [draft, setDraft] = useState({});
  const [edit, setEdit] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [studied, setStudied] = useState(null);
  const [mindmap, setMindmap] = useState(null);

  useEffect(() => {
    if (data) setDraft({ theory: data.user.theory, summary: data.user.summary, examples: data.user.examples, notes: data.user.notes });
  }, [data]);

  if (loading && !data) return <Spinner />;
  if (error) return <ErrorBox error={error} />;
  const { topic, path, discipline, user, children, accuracy, dominio, history, minutes, reviews } = data;

  const save = async (fields) => {
    try {
      await api.put(`/topics/${topic.id}/user`, fields);
      toast('Salvo');
      reload();
    } catch (e) {
      toast(e.message, 'error');
    }
  };
  const genAI = async (action, target) => {
    setAiBusy(true);
    try {
      const r = await api.post('/ai/tool', { action, topicId: topic.id });
      if (target) {
        setDraft((d) => ({ ...d, [target]: (d[target] ? d[target] + '\n\n' : '') + `> Conteúdo gerado por IA (${info.ai.model}) em ${fmtDate(new Date().toISOString())}. Confira normas e leis na fonte oficial.\n\n` + r.text }));
        setEdit(true);
      } else setMindmap(r.text);
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setAiBusy(false);
    }
  };

  return (
    <div className="stack">
      <div>
        <small className="muted"><Link to={`/c/${cid}/disciplinas`}>Disciplinas</Link> › {discipline.name}{path.length > 1 ? ' › ' + path.slice(0, -1).join(' › ') : ''}</small>
        <h1 style={{ marginTop: 4 }}>{topic.code ? `${topic.code} ` : ''}{topic.title}</h1>
        <div className="row">
          <span className={`badge ${user.status === 'concluido' ? 'green' : user.status === 'em_andamento' ? 'amber' : ''}`}>{STATUS_LABEL[user.status]}</span>
          {user.difficult ? <span className="badge amber">Marcado como difícil</span> : null}
          <DomainBadge dominio={dominio} />
          <small className="muted">{fmtMin(minutes)} estudados · {accuracy.total} questões · {accuracy.total ? `${pct(accuracy.correct, accuracy.total)}% de acertos` : 'sem respostas'}</small>
        </div>
      </div>

      <div className="row">
        <button className="primary" onClick={() => setStudied({ minutes: 0 })}>✓ Marcar como estudado</button>
        <button onClick={async () => { await api.post(`/topics/${topic.id}/review`, { reason: 'dificil' }); toast('Adicionado à lista de revisão'); reload(); }}>↻ Adicionar à revisão</button>
        <button onClick={() => save({ difficult: !user.difficult })}>{user.difficult ? 'Desmarcar difícil' : '⚑ Marcar como difícil'}</button>
        <select value={user.status} onChange={(e) => save({ status: e.target.value })} style={{ width: 170 }} aria-label="Status">
          {Object.entries(STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <CopyToClaude className="" label="Estudar com o Claude" text={() => promptConteudo(info, { discipline: discipline.name, path, title: topic.title })} />
        <button disabled={aiBusy} onClick={() => genAI('mapa_mental')}>✦ Mapa mental</button>
      </div>

      {children.length > 0 && (
        <Card title="Subtópicos">
          {children.map((c) => <div key={c.id}><Link to={`/c/${cid}/conteudo/${c.id}`}>{c.code ? `${c.code} ` : ''}{c.title}</Link></div>)}
        </Card>
      )}

      {data.apostila?.length > 0 && (
        <Card title="Material da apostila (Elite Concurso)">
          {data.apostila.map((sec, i) => (
            <details key={sec.num} open={i === 0} style={{ marginBottom: 8 }}>
              <summary style={{ cursor: 'pointer', fontWeight: 600 }}>
                {sec.num} {sec.titulo} <Link to={`/c/${cid}/apostila/${sec.num}`} style={{ fontWeight: 400, fontSize: '0.85rem', marginLeft: 6 }}>abrir na apostila ›</Link>
              </summary>
              <Markdown text={sec.md} />
            </details>
          ))}
        </Card>
      )}

      <Tabs tabs={[...Object.entries(FIELDS).map(([k, v]) => [k, v.label]), ['questoes', `Questões (${data.questionsAvailable})`], ['historico', 'Histórico']]} value={tab} onChange={(t) => { setTab(t); setEdit(false); }} />

      {FIELDS[tab] && (
        <Card
          title={FIELDS[tab].label}
          actions={
            <>
              {FIELDS[tab].ai && <button className="small" disabled={aiBusy} onClick={() => genAI(FIELDS[tab].ai, tab)}>{aiBusy ? 'Gerando…' : '✦ Gerar com IA'}</button>}
              {edit ? (
                <>
                  <button className="small primary" onClick={async () => { await save({ [tab]: draft[tab] }); setEdit(false); }}>Salvar</button>
                  <button className="small" onClick={() => { setEdit(false); setDraft({ ...draft, [tab]: user[tab] }); }}>Cancelar</button>
                </>
              ) : <button className="small" onClick={() => setEdit(true)}>✎ Editar</button>}
            </>
          }
        >
          {edit ? (
            <textarea value={draft[tab] || ''} onChange={(e) => setDraft({ ...draft, [tab]: e.target.value })} style={{ minHeight: 320, fontFamily: 'inherit' }} placeholder="Escreva aqui (aceita Markdown: **negrito**, listas com -, títulos com #)…" />
          ) : user[tab] ? <Markdown text={user[tab]} /> : (
            <Empty>
              {tab === 'notes' ? 'Nenhuma anotação. Clique em Editar para escrever.' : `Nenhum ${FIELDS[tab].label.toLowerCase()} salvo. Escreva o seu próprio ou use "Gerar com IA" (revise antes de salvar).`}
            </Empty>
          )}
        </Card>
      )}

      {tab === 'questoes' && <TopicQuestions topicId={topic.id} />}

      {tab === 'historico' && (
        <div className="grid g2">
          <Card title="Histórico de desempenho">
            {history.length ? (
              <table className="table"><thead><tr><th>Data</th><th>Questões</th><th>Acertos</th></tr></thead>
                <tbody>{history.map((h) => <tr key={h.date}><td>{fmtDate(h.date)}</td><td>{h.total}</td><td>{pct(h.correct, h.total)}%</td></tr>)}</tbody></table>
            ) : <Empty>Nenhuma questão respondida neste conteúdo.</Empty>}
          </Card>
          <Card title="Revisões">
            {reviews.length ? reviews.map((r) => (
              <div key={r.id} className="list-item"><div className="grow">{r.stage}ª revisão · {r.reason.replace('_', ' ')}</div><small>{r.done_at ? `feita em ${fmtDate(r.done_at)}` : `prevista para ${fmtDate(r.due_date)}`}</small></div>
            )) : <Empty>Nenhuma revisão agendada.</Empty>}
          </Card>
        </div>
      )}

      {studied && (
        <Modal title="Marcar como estudado" onClose={() => setStudied(null)}>
          <p>O conteúdo será marcado como concluído e entrará no ciclo de revisão espaçada ({info.settings.intervalosRevisao.join(', ')} dias).</p>
          <label className="field"><span>Tempo estudado agora (minutos, opcional)</span><input type="number" min="0" value={studied.minutes} onChange={(e) => setStudied({ minutes: e.target.value })} /></label>
          <div className="row mt">
            <button className="primary" onClick={async () => { await api.post(`/topics/${topic.id}/studied`, { minutes: Number(studied.minutes) || 0 }); setStudied(null); toast('Conteúdo concluído'); reload(); }}>Confirmar</button>
            <button onClick={() => setStudied(null)}>Cancelar</button>
          </div>
        </Modal>
      )}
      {mindmap && <Modal title="Mapa mental" wide onClose={() => setMindmap(null)}><Markdown text={mindmap} /><div className="row mt"><button onClick={() => { setDraft((d) => ({ ...d, summary: (d.summary ? d.summary + '\n\n' : '') + '## Mapa mental\n' + mindmap })); setTab('summary'); setEdit(true); setMindmap(null); }}>Adicionar ao resumo</button></div></Modal>}
    </div>
  );
}

function TopicQuestions({ topicId }) {
  const { api, info } = useConcurso();
  const toast = useToast();
  const { data, loading, reload } = useLoad(() => api.get(`/questions?topic_id=${topicId}&limit=50`), [topicId]);
  const [busy, setBusy] = useState(false);
  const generate = async () => {
    setBusy(true);
    try {
      const r = await api.post('/questions/generate', { topicId, count: 5 });
      toast(`${r.created} questões autorais geradas`);
      reload();
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setBusy(false);
    }
  };
  if (loading && !data) return <Spinner />;
  return (
    <div className="stack">
      <div className="row between">
        <small className="muted">Questões oficiais têm prioridade. Questões geradas por IA são identificadas como autorais.</small>
        <button className="small" disabled={busy || !info.ai.configured} title={info.ai.configured ? '' : 'Configure a IA no servidor'} onClick={generate}>{busy ? 'Gerando…' : '✦ Gerar 5 questões inéditas (IA)'}</button>
      </div>
      {data.items.length ? data.items.map((q, i) => <QuestionCard key={q.id} q={q} index={i + 1} />) : <Card><Empty>Nenhuma questão cadastrada para este conteúdo. Cadastre questões oficiais no Banco de Questões ou gere questões autorais com IA.</Empty></Card>}
    </div>
  );
}
