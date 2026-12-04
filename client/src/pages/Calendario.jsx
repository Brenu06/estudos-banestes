import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useConcurso } from '../context.jsx';
import { Card, Spinner, ErrorBox, useLoad } from '../components/ui.jsx';
import { fmtMin, parseISO, todayISO, WD_SHORT } from '../util.js';

export default function Calendario() {
  const { cid, api, info } = useConcurso();
  const nav = useNavigate();
  const [month, setMonth] = useState(todayISO().slice(0, 7));
  const { data, loading, error } = useLoad(() => api.get(`/calendar?month=${month}`), [cid, month]);

  const move = (n) => {
    const [y, m] = month.split('-').map(Number);
    const d = new Date(y, m - 1 + n, 1);
    setMonth(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
  };
  const label = new Date(`${month}-15T12:00`).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
  const lead = data ? parseISO(data.from).getDay() : 0;

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>Calendário</h1>
          <p className="muted">{info.concurso.nome} · estudos programados e concluídos, revisões, simulados e datas importantes.</p>
        </div>
        <div className="row">
          <button onClick={() => move(-1)} aria-label="Mês anterior">‹</button>
          <strong style={{ textTransform: 'capitalize', minWidth: 160, textAlign: 'center' }}>{label}</strong>
          <button onClick={() => move(1)} aria-label="Próximo mês">›</button>
          <button onClick={() => setMonth(todayISO().slice(0, 7))}>Hoje</button>
        </div>
      </div>
      <div className="legend">
        <span>📘 estudos programados</span><span>✓ atividades concluídas</span><span>↻ revisões</span><span>⏱ simulado</span><span>⌀ dia sem estudo</span><span>🎯 data importante</span>
      </div>
      <ErrorBox error={error} />
      {loading && !data ? <Spinner /> : data && (
        <Card>
          <div className="cal">
            {WD_SHORT.map((d) => <div key={d} className="dow">{d}</div>)}
            {Array.from({ length: lead }, (_, i) => <div key={`o${i}`} className="cell out" />)}
            {data.days.map((d) => {
              const past = d.date < todayISO();
              const noStudy = d.semEstudo || (past && !d.studied && d.total > 0 && d.done === 0);
              return (
                <button key={d.date} className={`cell ${d.date === todayISO() ? 'today' : ''} ${d.important.length ? 'prova' : ''}`} onClick={() => nav(`/c/${cid}/cronograma`)} title="Abrir no cronograma">
                  <span className="num">{Number(d.date.slice(8))}</span>
                  {d.important.map((x) => <span key={x}>🎯 {x}</span>)}
                  {d.studyItems > 0 && <span>📘 {d.studyItems} estudo(s) · {fmtMin(d.planned)}</span>}
                  {d.done > 0 && <span style={{ color: 'var(--good-text)' }}>✓ {d.done}/{d.total} concluídas</span>}
                  {d.studied > 0 && <span>⏲ {fmtMin(d.studied)} estudados</span>}
                  {d.revisoes > 0 && <span>↻ {d.revisoes} revisão(ões)</span>}
                  {(d.simulado || d.simuladoFeito > 0) && <span>⏱ simulado{d.simuladoFeito ? ' ✓' : ''}</span>}
                  {noStudy && <span style={{ color: 'var(--critical-text)' }}>⌀ sem estudo</span>}
                </button>
              );
            })}
          </div>
        </Card>
      )}
    </div>
  );
}
