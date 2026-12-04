import { useState } from 'react';
import { useConcurso } from '../context.jsx';
import { Card, Spinner, ErrorBox, Empty, Modal, Tabs, useLoad, useToast } from '../components/ui.jsx';
import { useTopics } from './Questoes.jsx';
import { DIFF_LABEL, fmtDate, todayISO } from '../util.js';

export default function Flashcards() {
  const { cid, api, info } = useConcurso();
  const toast = useToast();
  const [tab, setTab] = useState('revisar');
  const [disc, setDisc] = useState('');
  const { data, loading, error, reload } = useLoad(() => api.get(`/flashcards${disc ? `?discipline_id=${disc}` : ''}`), [cid, disc]);
  const syl = useTopics();
  const [form, setForm] = useState(null);
  const [i, setI] = useState(0);
  const [flip, setFlip] = useState(false);
  const [gen, setGen] = useState({ topicId: '', count: 8, disciplineId: '' });
  const [busy, setBusy] = useState(false);

  if (loading && !data) return <Spinner />;
  if (error) return <ErrorBox error={error} />;
  const due = data.filter((c) => c.due_date <= todayISO());
  const card = due[i % Math.max(1, due.length)];

  const rate = async (rating) => {
    const r = await api.post(`/flashcards/${card.id}/rate`, { rating });
    toast(`Próxima revisão em ${r.interval} dia(s)`);
    setFlip(false);
    reload();
  };
  const save = async () => {
    try {
      if (form.id) await api.put(`/flashcards/${form.id}`, form);
      else await api.post('/flashcards', { ...form, discipline_id: form.discipline_id || null, topic_id: form.topic_id || null });
      toast('Cartão salvo');
      setForm(form.id ? null : { ...form, front: '', back: '' });
      reload();
    } catch (e) {
      toast(e.message, 'error');
    }
  };
  const generate = async () => {
    setBusy(true);
    try {
      const r = await api.post('/flashcards/generate', { topicId: gen.topicId, count: gen.count });
      toast(`${r.created} cartões gerados por IA`);
      reload();
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setBusy(false);
    }
  };
  const topicsOf = (id) => syl.data?.find((d) => d.id === Number(id))?.topics || [];

  return (
    <div className="stack">
      <div className="page-head">
        <div><h1>Flashcards</h1><p className="muted">{data.length} cartões · {due.length} para revisar hoje. O agendamento é automático conforme sua avaliação (fácil, médio, difícil).</p></div>
        <div className="row">
          <select value={disc} onChange={(e) => { setDisc(e.target.value); setI(0); }} style={{ width: 240 }}><option value="">Todas as disciplinas</option>{info.disciplines.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select>
          <button className="primary" onClick={() => setForm({ front: '', back: '', discipline_id: disc, topic_id: '', difficulty: 2 })}>+ Novo cartão</button>
        </div>
      </div>
      <Tabs tabs={[['revisar', `Revisar (${due.length})`], ['todos', 'Todos os cartões'], ['ia', 'Gerar com IA']]} value={tab} onChange={setTab} />
      {tab === 'revisar' && (card ? (
        <div className="stack" style={{ maxWidth: 720, margin: '0 auto', width: '100%' }}>
          <small className="muted">{card.discipline}{card.topic ? ` · ${card.topic}` : ''} · {DIFF_LABEL[card.difficulty]}{card.origin === 'ia' ? ' · gerado por IA' : ''}</small>
          <div className="card flash" onClick={() => setFlip(!flip)} role="button" tabIndex={0} onKeyDown={(e) => e.key === ' ' && setFlip(!flip)}>
            {flip ? card.back : card.front}
          </div>
          {!flip ? <button className="primary" onClick={() => setFlip(true)}>Mostrar resposta</button> : (
            <div className="row" style={{ justifyContent: 'center' }}>
              <button onClick={() => rate('dificil')}>Difícil</button>
              <button onClick={() => rate('medio')}>Médio</button>
              <button className="primary" onClick={() => rate('facil')}>Fácil</button>
            </div>
          )}
        </div>
      ) : <Card><Empty>Nenhum cartão para revisar hoje.</Empty></Card>)}
      {tab === 'todos' && (
        <Card>
          {data.length ? (
            <div className="table-wrap"><table className="table"><thead><tr><th>Frente</th><th>Verso</th><th>Disciplina / assunto</th><th>Dificuldade</th><th>Próxima revisão</th><th></th></tr></thead>
              <tbody>{data.map((c) => (
                <tr key={c.id}><td>{c.front}</td><td>{c.back}</td><td><small>{c.discipline}<br />{c.topic}</small></td><td>{DIFF_LABEL[c.difficulty]}</td><td>{fmtDate(c.due_date)}</td>
                  <td className="row" style={{ gap: 4 }}><button className="small" onClick={() => setForm(c)}>✎</button><button className="small ghost danger" onClick={async () => { if (confirm('Excluir cartão?')) { await api.del(`/flashcards/${c.id}`); reload(); } }}>✕</button></td></tr>
              ))}</tbody></table></div>
          ) : <Empty>Nenhum cartão criado.</Empty>}
        </Card>
      )}
      {tab === 'ia' && (
        <Card title="Gerar cartões com IA">
          {!info.ai.configured && <div className="alert warn mb">A IA não está configurada no servidor (variável ANTHROPIC_API_KEY).</div>}
          <div className="grid g3">
            <label className="field"><span>Disciplina</span><select value={gen.disciplineId} onChange={(e) => setGen({ ...gen, disciplineId: e.target.value, topicId: '' })}><option value="">—</option>{info.disciplines.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></label>
            <label className="field"><span>Conteúdo</span><select value={gen.topicId} onChange={(e) => setGen({ ...gen, topicId: e.target.value })}><option value="">—</option>{topicsOf(gen.disciplineId).map((t) => <option key={t.id} value={t.id}>{'— '.repeat(t.depth)}{t.title.slice(0, 80)}</option>)}</select></label>
            <label className="field"><span>Quantidade</span><input type="number" min="1" max="20" value={gen.count} onChange={(e) => setGen({ ...gen, count: e.target.value })} /></label>
          </div>
          <button className="primary mt" disabled={!gen.topicId || busy || !info.ai.configured} onClick={generate}>{busy ? 'Gerando…' : 'Gerar cartões'}</button>
        </Card>
      )}
      {form && (
        <Modal title={form.id ? 'Editar cartão' : 'Novo cartão'} onClose={() => setForm(null)}>
          <div className="stack" style={{ gap: 10 }}>
            {!form.id && (
              <div className="grid g3">
                <label className="field"><span>Disciplina</span><select value={form.discipline_id || ''} onChange={(e) => setForm({ ...form, discipline_id: e.target.value, topic_id: '' })}><option value="">—</option>{info.disciplines.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></label>
                <label className="field"><span>Assunto</span><select value={form.topic_id || ''} onChange={(e) => setForm({ ...form, topic_id: e.target.value })}><option value="">—</option>{topicsOf(form.discipline_id).map((t) => <option key={t.id} value={t.id}>{'— '.repeat(t.depth)}{t.title.slice(0, 70)}</option>)}</select></label>
                <label className="field"><span>Dificuldade</span><select value={form.difficulty} onChange={(e) => setForm({ ...form, difficulty: e.target.value })}><option value={1}>Fácil</option><option value={2}>Médio</option><option value={3}>Difícil</option></select></label>
              </div>
            )}
            <label className="field"><span>Frente (pergunta / conceito)</span><textarea value={form.front} onChange={(e) => setForm({ ...form, front: e.target.value })} /></label>
            <label className="field"><span>Verso (resposta / explicação)</span><textarea value={form.back} onChange={(e) => setForm({ ...form, back: e.target.value })} /></label>
            <div className="row"><button className="primary" onClick={save}>Salvar</button><button onClick={() => setForm(null)}>Fechar</button></div>
          </div>
        </Modal>
      )}
    </div>
  );
}
