import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useConcurso } from '../context.jsx';
import { Card, Spinner, ErrorBox, Empty, Modal, useLoad, useToast } from '../components/ui.jsx';
import { fmtDate, pct, todayISO } from '../util.js';

const REASON = { estudo: 'Conteúdo estudado', erro: 'Questão errada', baixo_desempenho: 'Baixo percentual de acertos', dificil: 'Marcado como difícil', simulado: 'Erro em simulado' };

export default function Revisoes() {
  const { cid, api, info } = useConcurso();
  const toast = useToast();
  const { data, loading, error, reload } = useLoad(() => api.get('/reviews'), [cid]);
  const [doing, setDoing] = useState(null);

  const complete = async (result) => {
    try {
      const r = await api.post(`/reviews/${doing.id}/complete`, { result, minutes: Number(doing.minutes) || 0 });
      toast(r.next ? `Revisão registrada. Próxima em ${fmtDate(r.next)}` : 'Ciclo de revisões concluído!');
      setDoing(null);
      reload();
    } catch (e) {
      toast(e.message, 'error');
    }
  };

  if (loading && !data) return <Spinner />;
  if (error) return <ErrorBox error={error} />;
  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>Revisões pendentes</h1>
          <p className="muted">Revisão espaçada com intervalos de {data.intervalos.join(', ')} dias (configurável). Inclui conteúdos estudados, questões erradas, assuntos com baixo desempenho, conteúdos difíceis e erros em simulados.</p>
        </div>
      </div>
      <Card title={`Para hoje (${data.due.length})`}>
        {data.due.length ? data.due.map((r) => (
          <div key={r.id} className="list-item">
            <span className={`badge ${r.due_date < todayISO() ? 'red' : 'blue'}`}>{r.stage}ª</span>
            <div className="grow">
              <Link to={`/c/${cid}/conteudo/${r.topic_id}`}><strong>{r.code ? `${r.code} ` : ''}{r.topic}</strong></Link>
              <div><small>{r.discipline} · {REASON[r.reason] || r.reason} · {r.due_date < todayISO() ? `atrasada desde ${fmtDate(r.due_date)}` : 'hoje'}{r.answered ? ` · ${pct(r.correct, r.answered)}% de acertos em ${r.answered} questões` : ''}</small></div>
            </div>
            <div className="row" style={{ gap: 4 }}>
              {r.questions_available > 0 && <Link className="btn small" to={`/c/${cid}/conteudo/${r.topic_id}`}>Questões</Link>}
              <button className="small primary" onClick={() => setDoing({ ...r, minutes: 15 })}>Revisar</button>
            </div>
          </div>
        )) : <Empty>Nenhuma revisão pendente para hoje. 🎉</Empty>}
      </Card>
      <Card title="Próximos 30 dias">
        {data.upcoming.length ? (
          <table className="table"><thead><tr><th>Data</th><th>Conteúdo</th><th>Disciplina</th><th>Etapa</th><th>Motivo</th></tr></thead>
            <tbody>{data.upcoming.map((r) => <tr key={r.id}><td>{fmtDate(r.due_date)}</td><td>{r.topic}</td><td>{r.discipline}</td><td>{r.stage}ª</td><td>{REASON[r.reason] || r.reason}</td></tr>)}</tbody></table>
        ) : <Empty>Nenhuma revisão agendada.</Empty>}
      </Card>
      {doing && (
        <Modal title="Registrar revisão" onClose={() => setDoing(null)}>
          <p><strong>{doing.topic}</strong><br /><small>{doing.discipline}</small></p>
          <p className="muted">Revise o resumo, os flashcards e resolva algumas questões do conteúdo. Como foi?</p>
          <label className="field"><span>Tempo de revisão (minutos)</span><input type="number" min="0" value={doing.minutes} onChange={(e) => setDoing({ ...doing, minutes: e.target.value })} /></label>
          <div className="row mt">
            <button className="primary" onClick={() => complete('ok')}>✓ Revisado – avançar para a próxima etapa</button>
            <button onClick={() => complete('dificil')}>Tive dificuldade – reiniciar ciclo</button>
          </div>
          <small className="muted">Intervalos atuais: {info.settings.intervalosRevisao.join(', ')} dias.</small>
        </Modal>
      )}
    </div>
  );
}
