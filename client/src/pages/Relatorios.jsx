import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useConcurso } from '../context.jsx';
import { Card, Stat, Spinner, ErrorBox, Empty, Tabs, DomainBadge, Progress, useLoad } from '../components/ui.jsx';
import { BarChart, LineChart } from '../components/Charts.jsx';
import { fmtDate, fmtMin } from '../util.js';

const MEDAL = { ouro: '🥇', prata: '🥈', bronze: '🥉' };

export default function Relatorios() {
  const { cid, api } = useConcurso();
  const { data: r, loading, error } = useLoad(() => api.get('/reports'), [cid]);
  const [hv, setHv] = useState('dia');
  if (loading && !r) return <Spinner />;
  if (error) return <ErrorBox error={error} />;
  const hours = hv === 'dia' ? r.porDia.map((d) => [fmtDate(d.date, { day: '2-digit', month: '2-digit' }), d.minutes]) : hv === 'semana' ? r.porSemana.map((w) => [fmtDate(w.week, { day: '2-digit', month: '2-digit' }), w.minutes]) : r.porMes.map((m) => [m.month.split('-').reverse().join('/'), m.minutes]);
  const totalMin = r.porMes.reduce((s, m) => s + m.minutes, 0);

  return (
    <div className="stack">
      <div className="page-head">
        <div><h1>Relatórios e desempenho</h1><p className="muted">Estatísticas calculadas exclusivamente com seus dados reais.</p></div>
        <div className="row">
          <a className="btn" href={`/api/c/${cid}/export/csv?type=desempenho`}>CSV desempenho</a>
          <a className="btn" href={`/api/c/${cid}/export/csv?type=respostas`}>CSV respostas</a>
          <a className="btn" href={`/api/c/${cid}/export/csv?type=sessoes`}>CSV horas</a>
          <button onClick={() => window.print()}>Imprimir</button>
        </div>
      </div>

      <div className="grid g4">
        <Stat label="Horas estudadas" value={fmtMin(totalMin)} />
        <Stat label="Questões resolvidas" value={r.questoes.total} sub={`${r.questoes.correct} acertos · ${r.questoes.wrong} erros`} />
        <Stat label="Acertos geral" value={r.questoes.pct != null ? `${r.questoes.pct}%` : '—'} />
        <Stat label="Conteúdos concluídos" value={`${r.edital.concluido}/${r.edital.total}`} sub={`${r.edital.pendentes} pendentes · ${r.edital.pct}%`} />
      </div>

      <div className="grid g2">
        <Card title="Horas estudadas" actions={<Tabs tabs={[['dia', 'Dia'], ['semana', 'Semana'], ['mes', 'Mês']]} value={hv} onChange={setHv} />}>
          {hours.some(([, m]) => m) ? <BarChart labels={hours.map((h) => h[0])} series={[{ label: 'Horas', values: hours.map((h) => Math.round((h[1] / 60) * 10) / 10) }]} ySuffix="h" /> : <Empty>Sem horas registradas.</Empty>}
        </Card>
        <Card title="Evolução semanal dos acertos">
          {r.evolucaoSemanal.length ? <LineChart labels={r.evolucaoSemanal.map((w) => fmtDate(w.week, { day: '2-digit', month: '2-digit' }))} values={r.evolucaoSemanal.map((w) => w.pct)} label="% de acertos" ySuffix="%" yMax={100} /> : <Empty>Sem questões respondidas.</Empty>}
        </Card>
        <Card title="Evolução mensal dos acertos">
          {r.evolucaoMensal.length ? <BarChart labels={r.evolucaoMensal.map((m) => m.month.split('-').reverse().join('/'))} series={[{ label: '% de acertos', values: r.evolucaoMensal.map((m) => m.pct) }]} ySuffix="%" yMax={100} /> : <Empty>Sem questões respondidas.</Empty>}
        </Card>
        <Card title="Comparação entre simulados">
          {r.simulados.length ? (
            <>
              <LineChart labels={r.simulados.map((s) => fmtDate(s.date, { day: '2-digit', month: '2-digit' }))} values={r.simulados.map((s) => s.pct)} label="% de aproveitamento" ySuffix="%" yMax={100} height={200} />
              <table className="table mt"><thead><tr><th>Simulado</th><th>Data</th><th>Acertos</th><th>%</th></tr></thead>
                <tbody>{r.simulados.map((s) => <tr key={s.id}><td>{MEDAL[s.medalha] || ''} {s.title}</td><td>{fmtDate(s.date)}</td><td>{s.acertos}/{s.total}</td><td>{s.pct}%</td></tr>)}</tbody></table>
            </>
          ) : <Empty>Nenhum simulado concluído.</Empty>}
        </Card>
      </div>

      <Card title="Desempenho por disciplina">
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Disciplina</th><th>Conclusão</th><th>Tempo</th><th>Questões</th><th>Acertos</th><th>Domínio</th></tr></thead>
            <tbody>{r.disciplinas.map((d) => (
              <tr key={d.id}>
                <td>{d.name}</td>
                <td style={{ minWidth: 140 }}><Progress value={d.pctConclusao} label={d.name} /><small>{d.concluidos}/{d.topics}</small></td>
                <td>{fmtMin(d.minutos)}</td><td>{d.questoes}</td><td>{d.pctAcertos != null ? `${d.pctAcertos}%` : '—'}</td><td><DomainBadge dominio={d.dominio} /></td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      </Card>

      <div className="grid g2">
        <Card title="Assuntos com maior índice de erros">
          {r.maisErros.length ? r.maisErros.map((t) => (
            <div key={t.id} className="list-item"><div className="grow"><Link to={`/c/${cid}/conteudo/${t.id}`}>{t.title}</Link><div><small>{t.discipline} · {t.wrong} erros em {t.total} questões</small></div></div><span className="badge red">{t.pct}%</span></div>
          )) : <Empty>Ainda não há amostra suficiente.</Empty>}
        </Card>
        <Card title="Indicador de domínio por assunto">
          <p className="muted" style={{ fontSize: '0.85rem' }}>Baixo &lt; 50% · Intermediário 50–69% · Bom 70–84% · Excelente ≥ 85%. Calculado somente com pelo menos {r.minQuestoesDominio} questões no assunto.</p>
          {r.dominioTopicos.length ? (
            <div style={{ maxHeight: 400, overflowY: 'auto' }}>
              {r.dominioTopicos.map((t) => <div key={t.id} className="list-item"><div className="grow"><small>{t.discipline}</small><div>{t.title}</div></div><small>{t.correct}/{t.total}</small><DomainBadge dominio={t.dominio} /></div>)}
            </div>
          ) : <Empty>Sem questões vinculadas a assuntos.</Empty>}
        </Card>
      </div>

      <div className="grid g2">
        <Card title="Consistência e motivação">
          <div className="grid g3">
            <div className="stat"><span className="label">Sequência atual</span><span className="value">{r.streak.current}</span></div>
            <div className="stat"><span className="label">Maior sequência</span><span className="value">{r.streak.best}</span></div>
            <div className="stat"><span className="label">Consistência (28 dias)</span><span className="value">{r.consistencia != null ? `${r.consistencia}%` : '—'}</span></div>
          </div>
          <p className="muted mt">{r.pontos} pontos acumulados · {r.streak.totalDays} dias com estudo</p>
        </Card>
        <Card title="Conquistas">
          <div className="row" style={{ gap: 6 }}>
            {r.conquistas.map((a) => <span key={a.id} className={`badge ${a.unlocked ? 'green' : ''}`} title={a.desc} style={{ opacity: a.unlocked ? 1 : 0.55 }}>{a.unlocked ? '🏅' : '🔒'} {a.title}</span>)}
          </div>
        </Card>
      </div>
    </div>
  );
}
