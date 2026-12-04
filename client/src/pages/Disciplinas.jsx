import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useConcurso } from '../context.jsx';
import { Card, Progress, Spinner, ErrorBox, Empty, DomainBadge, useLoad, useToast } from '../components/ui.jsx';
import { STATUS_LABEL, fmtMin, pct } from '../util.js';

export default function Disciplinas() {
  const { cid, api } = useConcurso();
  const toast = useToast();
  const { data, loading, error, reload } = useLoad(() => api.get('/syllabus'), [cid]);
  const [open, setOpen] = useState({});
  const [filter, setFilter] = useState('');
  const [editing, setEditing] = useState(false);

  if (loading && !data) return <Spinner />;
  if (error) return <ErrorBox error={error} />;
  const empty = data.every((d) => !d.topics.length);

  const setStatus = async (t, status) => {
    try {
      await api.put(`/topics/${t.id}/user`, { status });
      reload();
    } catch (e) {
      toast(e.message, 'error');
    }
  };
  const addTopic = async (d, parent) => {
    const title = prompt(`Novo ${parent ? 'subtópico de "' + parent.title.slice(0, 40) + '"' : 'assunto em ' + d.name}:`);
    if (!title?.trim()) return;
    try {
      await api.post('/topics', { disciplineId: d.id, parentId: parent?.id || null, title });
      reload();
    } catch (e) {
      toast(e.message, 'error');
    }
  };
  const editTopic = async (t) => {
    const title = prompt('Editar texto do tópico:', t.title);
    if (title == null || !title.trim()) return;
    await api.put(`/topics/${t.id}`, { title });
    reload();
  };
  const delTopic = async (t) => {
    if (!confirm(`Excluir "${t.title}" e seus subtópicos? O progresso vinculado será perdido.`)) return;
    await api.del(`/topics/${t.id}`);
    reload();
  };
  const setDiff = async (t, difficulty) => {
    await api.put(`/topics/${t.id}`, { difficulty: Number(difficulty) });
    reload();
  };

  const f = filter.toLowerCase();
  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>Disciplinas</h1>
          <p className="muted">Conteúdo programático organizado em disciplinas, assuntos e subtópicos, mantendo a hierarquia do edital.</p>
        </div>
        <div className="row">
          <input placeholder="Buscar conteúdo…" value={filter} onChange={(e) => setFilter(e.target.value)} style={{ width: 220 }} />
          <button onClick={() => setEditing(!editing)}>{editing ? 'Concluir edição' : '✎ Editar estrutura'}</button>
          <Link className="btn" to={`/c/${cid}/edital`}>Importar edital</Link>
        </div>
      </div>
      {empty && (
        <div className="alert warn">O conteúdo programático ainda não foi cadastrado. Acesse <Link to={`/c/${cid}/edital`}>Edital</Link> e cole o texto oficial de cada disciplina.</div>
      )}
      {data.map((d) => {
        const s = d.stats;
        const isOpen = open[d.id] ?? !!f;
        const topics = f ? d.topics.filter((t) => t.title.toLowerCase().includes(f)) : d.topics;
        if (f && !topics.length) return null;
        return (
          <Card key={d.id}>
            <div className="row between" style={{ cursor: 'pointer' }} onClick={() => setOpen({ ...open, [d.id]: !isOpen })}>
              <div style={{ flex: 1, minWidth: 220 }}>
                <h3 style={{ margin: 0 }}>{isOpen ? '▾' : '▸'} {d.name}</h3>
                <small className="muted">
                  {s.topics} subtópicos · {s.concluidos} concluídos · {s.emAndamento} em andamento · {s.questoes} questões resolvidas
                  {s.pctAcertos != null && ` · ${s.pctAcertos}% de acertos`} · {fmtMin(s.minutos)} estudados
                </small>
              </div>
              <div style={{ width: 220 }}>
                <div className="row between"><small>Conclusão</small><small>{s.pctConclusao}%</small></div>
                <Progress value={s.pctConclusao} good={s.pctConclusao === 100} label={`Conclusão de ${d.name}`} />
              </div>
              <DomainBadge dominio={s.dominio} />
            </div>
            {isOpen && (
              <div className="mt">
                {!d.topics.length && <Empty>Nenhum tópico cadastrado nesta disciplina.</Empty>}
                {topics.map((t) => (
                  <div key={t.id} className="tree-row" style={{ paddingLeft: 6 + t.depth * 22 }}>
                    <span className={`status-dot ${t.status}`} title={STATUS_LABEL[t.status]} />
                    <div className="t-title">
                      {t.code && <small className="muted">{t.code} </small>}
                      <Link to={`/c/${cid}/conteudo/${t.id}`} style={{ color: 'var(--text)', fontWeight: t.depth === 0 ? 600 : 400 }}>{t.title}</Link>
                      {t.difficult && <span className="badge amber" style={{ marginLeft: 6 }}>difícil</span>}
                    </div>
                    {t.answered > 0 && <small className="muted" title="Questões respondidas e acertos">{t.answered}q · {pct(t.correct, t.answered)}%</small>}
                    {editing ? (
                      <div className="row" style={{ gap: 4 }}>
                        <select value={t.difficulty} onChange={(e) => setDiff(t, e.target.value)} style={{ width: 90, padding: '2px 4px' }} aria-label="Dificuldade">
                          <option value={1}>Fácil</option><option value={2}>Médio</option><option value={3}>Difícil</option>
                        </select>
                        <button className="small ghost" onClick={() => addTopic(d, t)} title="Adicionar subtópico">＋</button>
                        <button className="small ghost" onClick={() => editTopic(t)} title="Editar">✎</button>
                        <button className="small ghost danger" onClick={() => delTopic(t)} title="Excluir">✕</button>
                      </div>
                    ) : t.leaf && (
                      <select value={t.status} onChange={(e) => setStatus(t, e.target.value)} style={{ width: 140, padding: '2px 6px', fontSize: '0.8rem' }} aria-label="Status">
                        {Object.entries(STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                      </select>
                    )}
                  </div>
                ))}
                {editing && <button className="small mt" onClick={() => addTopic(d, null)}>＋ Novo assunto</button>}
              </div>
            )}
          </Card>
        );
      })}
    </div>
  );
}
