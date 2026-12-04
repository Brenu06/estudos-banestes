import { Link, useNavigate } from 'react-router-dom';
import { useConcurso } from '../context.jsx';
import { Card, Stat, Progress, Spinner, ErrorBox, Empty, DomainBadge, useLoad, useToast } from '../components/ui.jsx';
import { LineChart, BarChart } from '../components/Charts.jsx';
import { CronogramaCertame } from '../components/Edital.jsx';
import { fmtDate, fmtDateLong, fmtMin, KIND, WD_SHORT, parseISO } from '../util.js';

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite';
}

export default function Dashboard() {
  const { cid, api, info } = useConcurso();
  const nav = useNavigate();
  const toast = useToast();
  const { data: d, loading, error, reload } = useLoad(() => api.get('/dashboard'), [cid]);
  if (loading && !d) return <Spinner />;
  if (error) return <ErrorBox error={error} />;

  const complete = async (it) => {
    try {
      await api.post(`/schedule/items/${it.id}/complete`, {});
      toast('Atividade concluída');
      reload();
    } catch (e) {
      toast(e.message, 'error');
    }
  };

  const ch = d.charts;
  const disc = ch.porDisciplina;
  const shortName = (n) => (n.length > 22 ? n.slice(0, 20) + '…' : n);

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>{greeting()}, {d.userName.split(' ')[0]}!</h1>
          <p className="muted">{fmtDateLong(d.today).replace(/^./, (c) => c.toUpperCase())} · {info.concurso.nome}</p>
        </div>
        <div className="row">
          {d.streak.current > 0 && <span className="badge amber" title="Sequência de dias estudados">🔥 {d.streak.current} {d.streak.current === 1 ? 'dia' : 'dias'} seguidos</span>}
          <span className="badge blue" title="Pontuação por atividades concluídas">{d.pontos} pts</span>
        </div>
      </div>

      {!d.temEdital && (
        <div className="alert warn">
          <strong>Cadastre o conteúdo programático.</strong> O edital deste cargo ainda não foi cadastrado. Cole o texto oficial na página <Link to={`/c/${cid}/edital`}>Edital</Link> para liberar o cronograma, as disciplinas e o acompanhamento.
        </div>
      )}
      {d.temEdital && !d.temCronograma && (
        <div className="alert info">
          Conteúdo cadastrado! Agora <Link to={`/c/${cid}/cronograma`}>gere seu cronograma inteligente</Link> até a prova.
        </div>
      )}
      {d.atrasadas > 0 && (
        <div className="alert warn row between">
          <span><strong>{d.atrasadas}</strong> atividade(s) atrasada(s) no cronograma.</span>
          <Link className="btn small" to={`/c/${cid}/cronograma`}>Ver e redistribuir</Link>
        </div>
      )}

      <div className="grid g4">
        <Stat label="Dias até a prova" value={d.diasRestantes} sub={`Prova em ${fmtDate(d.dataProva)}`} />
        <Stat label="Horas de estudo acumuladas" value={`${d.horasEstudadas} h`} sub={`${fmtMin(d.ultimos7.minutos)} nos últimos 7 dias`} />
        <Stat label="Questões resolvidas" value={d.questoes.total} sub={`${d.ultimos7.total} nos últimos 7 dias`} />
        <Stat label="Percentual de acertos" value={d.questoes.pct != null ? `${d.questoes.pct}%` : '—'} sub={d.ultimos7.pct != null ? `${d.ultimos7.pct}% nos últimos 7 dias` : 'Sem respostas nos últimos 7 dias'} />
        <Stat label="Conclusão do edital" value={`${d.edital.pct}%`} sub={`${d.edital.concluido} de ${d.edital.total} subtópicos`} />
        <Stat label="Matérias estudadas" value={`${d.materiasEstudadas}/${d.totalMaterias}`} sub={`${d.edital.pendentes} conteúdos pendentes`} />
        <Stat label="Revisões programadas" value={d.revisoesHoje} sub={`para hoje · ${d.revisoesProximas} nos próximos 7 dias`} />
        <Stat label="Sequência de estudos" value={`${d.streak.current} ${d.streak.current === 1 ? 'dia' : 'dias'}`} sub={`Recorde: ${d.streak.best} · Consistência: ${d.consistencia != null ? d.consistencia + '%' : '—'}`} />
      </div>

      <div className="grid g3">
        <Card title="Continue de onde parou">
          {d.continuar ? (
            <div className="stack" style={{ gap: 8 }}>
              <span className="muted">{d.continuar.discipline}</span>
              <strong>{d.continuar.topic || 'Disciplina'}</strong>
              <small>Última atividade: {fmtDate(d.continuar.created_at)}</small>
              {d.continuar.topic_id && <button className="primary" onClick={() => nav(`/c/${cid}/conteudo/${d.continuar.topic_id}`)}>Continuar estudando</button>}
            </div>
          ) : <Empty>Nenhuma atividade registrada ainda.</Empty>}
        </Card>

        <Card title="Prioridades de hoje" className="span2">
          {d.prioridades.length ? (
            <div>
              {d.prioridades.map((p, i) => (
                <div key={i} className="list-item">
                  <span className={`badge ${p.type === 'revisao' ? 'blue' : p.type === 'desempenho' ? 'red' : 'amber'}`}>{p.type === 'revisao' ? 'Revisão' : p.type === 'desempenho' ? 'Baixo desempenho' : 'Difícil'}</span>
                  <div className="grow">
                    <Link to={`/c/${cid}/conteudo/${p.topic_id}`}><strong>{p.title}</strong></Link>
                    <div><small>{p.discipline} · {p.reason}</small></div>
                  </div>
                </div>
              ))}
            </div>
          ) : <Empty>Nenhuma prioridade identificada. As prioridades surgem de revisões vencidas, assuntos com baixo percentual de acertos e conteúdos marcados como difíceis.</Empty>}
        </Card>
      </div>

      <div className="grid g3">
        <Card title="Planejamento de hoje" actions={<Link className="btn small" to={`/c/${cid}/cronograma`}>Cronograma</Link>} className="span2">
          {d.hoje.length ? d.hoje.map((it) => (
            <div key={it.id} className={`sched-item ${it.status === 'concluido' ? 'done' : ''}`}>
              <span className="kind-dot" style={{ background: KIND[it.kind]?.color }} title={KIND[it.kind]?.label} />
              <div className="grow" style={{ flex: 1 }}>
                <div className="title"><strong>{it.discipline ? `${it.discipline} – ` : ''}</strong>{it.title}</div>
                <small>{KIND[it.kind]?.label} · {it.activity} · {fmtMin(it.minutes)}{it.questions ? ` · ${it.questions} questões` : ''}</small>
              </div>
              {it.status === 'concluido' ? <span className="badge green">✓ Concluído</span> : <button className="small" onClick={() => complete(it)}>Concluir</button>}
            </div>
          )) : <Empty>{d.temCronograma ? 'Nenhuma atividade planejada para hoje.' : 'Cronograma ainda não gerado.'}</Empty>}
        </Card>
        <Card title="Metas">
          {[
            ['Questões hoje', d.metas.questoesHoje],
            ['Minutos hoje', d.metas.minutosHoje],
            ['Questões na semana', d.metas.questoesSemana],
            ['Horas na semana', d.metas.horasSemana],
          ].map(([label, m]) => (
            <div key={label} style={{ marginBottom: 12 }}>
              <div className="row between"><small>{label}</small><small><strong>{m.atual}</strong> / {m.meta || '—'}</small></div>
              <Progress value={m.meta ? (m.atual / m.meta) * 100 : 0} good={m.meta && m.atual >= m.meta} label={label} />
            </div>
          ))}
        </Card>
      </div>

      {d.certame?.length > 0 && (
        <Card title="Próximas datas do certame" actions={<Link className="btn small" to={`/c/${cid}/edital`}>Edital e cronograma</Link>}>
          <CronogramaCertame concurso={info.concurso} eventos={d.certame} hoje={d.today} />
        </Card>
      )}

      <div className="grid g2">
        <Card title="Desempenho nos últimos 7 dias">
          <BarChart
            labels={d.ultimos7.dias.map((x) => `${WD_SHORT[parseISO(x.date).getDay()]} ${x.date.slice(8)}`)}
            series={[{ label: 'Minutos estudados', values: d.ultimos7.dias.map((x) => x.minutes) }]}
            height={220}
          />
          <small>{d.ultimos7.total} questões · {d.ultimos7.pct != null ? `${d.ultimos7.pct}% de acertos` : 'sem questões'} · {fmtMin(d.ultimos7.minutos)} estudados</small>
        </Card>
        <Card title="Evolução dos acertos (por semana)">
          {ch.evolucao.length ? (
            <LineChart labels={ch.evolucao.map((w) => fmtDate(w.week, { day: '2-digit', month: '2-digit' }))} values={ch.evolucao.map((w) => w.pct)} label="% de acertos" ySuffix="%" yMax={100} height={240} />
          ) : <Empty>Resolva questões para acompanhar sua evolução.</Empty>}
        </Card>
        <Card title="Desempenho por disciplina (% de acertos)">
          {disc.some((x) => x.questoes) ? (
            <BarChart horizontal labels={disc.filter((x) => x.questoes).map((x) => shortName(x.name))} series={[{ label: '% de acertos', values: disc.filter((x) => x.questoes).map((x) => x.pctAcertos) }]} ySuffix="%" yMax={100} height={Math.max(200, disc.filter((x) => x.questoes).length * 30)} />
          ) : <Empty>Sem questões respondidas ainda.</Empty>}
        </Card>
        <Card title="Horas de estudo por semana">
          {ch.horasSemana.some((w) => w.minutes) ? (
            <BarChart labels={ch.horasSemana.map((w) => fmtDate(w.week, { day: '2-digit', month: '2-digit' }))} series={[{ label: 'Horas', values: ch.horasSemana.map((w) => Math.round((w.minutes / 60) * 10) / 10) }]} ySuffix="h" height={240} />
          ) : <Empty>Conclua atividades do cronograma ou registre estudos para ver as horas.</Empty>}
        </Card>
        <Card title="Conclusão de cada matéria">
          {disc.map((x) => (
            <div key={x.id} style={{ marginBottom: 10 }}>
              <div className="row between"><small>{x.name}</small><small>{x.topics ? `${x.pctConclusao}%` : 'sem conteúdo'}</small></div>
              <Progress value={x.pctConclusao} good={x.pctConclusao === 100} label={x.name} />
            </div>
          ))}
        </Card>
        <Card title="Questões corretas × incorretas">
          {d.questoes.total ? (
            <>
              <BarChart
                stacked horizontal
                labels={disc.filter((x) => x.questoes).map((x) => shortName(x.name))}
                series={[
                  { label: 'Corretas', values: disc.filter((x) => x.questoes).map((x) => x.acertos), color: '--good' },
                  { label: 'Incorretas', values: disc.filter((x) => x.questoes).map((x) => x.questoes - x.acertos), color: '--critical' },
                ]}
                height={Math.max(200, disc.filter((x) => x.questoes).length * 30 + 40)}
              />
              <small>Total: {d.questoes.correct} corretas e {d.questoes.wrong} incorretas.</small>
            </>
          ) : <Empty>Sem questões respondidas ainda.</Empty>}
        </Card>
      </div>

      <Card title="Domínio por disciplina">
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Disciplina</th><th>Conteúdo</th><th>Questões</th><th>Acertos</th><th>Domínio</th></tr></thead>
            <tbody>
              {disc.map((x) => (
                <tr key={x.id}>
                  <td>{x.name}</td>
                  <td>{x.concluidos}/{x.topics}</td>
                  <td>{x.questoes}</td>
                  <td>{x.pctAcertos != null ? `${x.pctAcertos}%` : '—'}</td>
                  <td><DomainBadge dominio={x.dominio} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
