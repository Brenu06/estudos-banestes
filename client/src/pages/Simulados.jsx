import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useConcurso } from '../context.jsx';
import { Card, Spinner, ErrorBox, Empty, Tabs, useLoad, useToast } from '../components/ui.jsx';
import { LineChart } from '../components/Charts.jsx';
import { fmtDate, fmtMin, fmtSec } from '../util.js';
import { useTopics } from './Questoes.jsx';
import { ProvaEstrutura } from '../components/Edital.jsx';
import { DiagnosticoResumo } from '../components/Nivelamento.jsx';

const MEDAL = { ouro: '🥇 Ouro', prata: '🥈 Prata', bronze: '🥉 Bronze' };
const KIND_LABEL = { elite: 'Apostila Elite', nivelamento: 'Nivelamento', completo: 'Completo', personalizado: 'Personalizado', caderno_erros: 'Caderno de erros', periodico: 'Periódico' };

export default function Simulados() {
  const { cid, api, info } = useConcurso();
  const nav = useNavigate();
  const toast = useToast();
  const { data, loading, error, reload } = useLoad(() => api.get('/simulados'), [cid]);
  const syl = useTopics();
  const niv = useLoad(() => api.get('/nivelamento'), [cid]);
  const [params] = useSearchParams();
  const [tab, setTab] = useState(params.get('tab') || 'personalizado');
  const [tamanho, setTamanho] = useState('padrao');
  const [cfg, setCfg] = useState({ count: 20, minutes: 60, disciplineIds: [], topicIds: [], difficulty: '', mode: 'todas', origin: '' });
  const [busy, setBusy] = useState(false);

  const start = async (kind, config = {}) => {
    setBusy(true);
    try {
      const r = await api.post('/simulados', { kind, config });
      if (r.warnings?.length) toast(r.warnings.join(' '));
      nav(`/c/${cid}/simulados/${r.id}`);
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  if (loading && !data) return <Spinner />;
  if (error) return <ErrorBox error={error} />;
  const done = data.items.filter((s) => s.finished_at).reverse();
  const est = data.estrutura;
  const toggle = (k, id) => setCfg({ ...cfg, [k]: cfg[k].includes(id) ? cfg[k].filter((x) => x !== id) : [...cfg[k], id] });

  return (
    <div className="stack">
      <div className="page-head">
        <div><h1>Simulados</h1><p className="muted">Simulados completos, personalizados, do caderno de erros e periódicos.</p></div>
      </div>

      <div className="grid g2">
        <Card title="Novo simulado">
          <Tabs tabs={[['personalizado', 'Personalizado'], ['completo', 'Completo (edital)'], ...(data.prontos?.length ? [['elite', 'Apostila (prontos)']] : []), ['nivelamento', 'Nivelamento'], ['caderno_erros', 'Caderno de erros']]} value={tab} onChange={setTab} />
          {tab === 'elite' && (
            <div className="stack">
              <p style={{ margin: 0 }}>
                Os {data.prontos.length} simulados do material da Elite Concurso, cada um com 70 questões na distribuição do edital, 4 horas e nota
                calculada como na prova. As questões desses simulados não aparecem no banco de questões nem nos outros simulados, para que você os faça sem ter
                visto as questões antes.
              </p>
              {data.prontos.map((p) => (
                <div key={p.numero} className="list-item">
                  <div className="grow">
                    <strong>{p.titulo}</strong>
                    <div><small>{p.questoes} questões · 4 h{p.ultimo ? ` · último: nota ${String(p.ultimo.nota).replace('.', ',')} (${p.ultimo.pct}%) em ${fmtDate(p.ultimo.data)}` : ''}</small></div>
                  </div>
                  {p.emAndamento ? <Link className="btn small primary" to={`/c/${cid}/simulados/${p.emAndamento}`}>Continuar</Link>
                    : <button className="small primary" disabled={busy} onClick={() => start('elite', { numero: p.numero })}>{p.ultimo ? 'Refazer' : 'Iniciar'}</button>}
                  {p.ultimo && <Link className="btn small" to={`/c/${cid}/simulados/${p.ultimo.id}`}>Resultado</Link>}
                </div>
              ))}
            </div>
          )}
          {tab === 'nivelamento' && (
            <div className="stack">
              <p style={{ margin: 0 }}>
                Simulado curto, com questões de todas as disciplinas, espalhadas pelos assuntos do edital. Ele mede o que você já domina e
                pode servir de base para o <strong>cronograma personalizado</strong>: o conteúdo que você dominar vira só revisão rápida, e o tempo
                economizado vai para as matérias em que você foi pior.
              </p>
              <div className="alert">
                <strong>Dica:</strong> se não souber uma questão, deixe em branco em vez de chutar. Um chute certo faz o conteúdo parecer dominado e
                ele recebe menos tempo no cronograma.
              </div>
              {niv.data?.ultimo && <div><DiagnosticoResumo ultimo={niv.data.ultimo} /> · <Link to={`/c/${cid}/simulados/${niv.data.ultimo.id}`}>ver resultado</Link></div>}
              {niv.data?.emAndamento ? (
                <Link className="btn primary" to={`/c/${cid}/simulados/${niv.data.emAndamento}`}>Continuar nivelamento em andamento</Link>
              ) : (
                <>
                  <label className="field"><span>Tamanho</span>
                    <select value={tamanho} onChange={(e) => setTamanho(e.target.value)}>
                      {(niv.data?.tamanhos || []).map((t) => (
                        <option key={t.key} value={t.key}>
                          {{ rapido: 'Rápido', padrao: 'Padrão', detalhado: 'Detalhado' }[t.key]}: {t.questoes} questões ({t.porDisciplina} por disciplina) · cerca de {t.minutos} min
                          {t.porDisciplina === 1 ? ' · menos preciso' : ''}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button className="primary" disabled={busy} onClick={() => start('nivelamento', { tamanho })}>{niv.data?.ultimo ? 'Refazer nivelamento' : 'Iniciar nivelamento'}</button>
                </>
              )}
            </div>
          )}
          {tab === 'completo' && (
            <div className="stack">
              <p style={{ margin: 0 }}>Reproduz a prova oficial: mesmo número de questões por prova e disciplina, mesma duração e cálculo da nota conforme o edital.</p>
              <ProvaEstrutura prova={est} compact />
              <button className="primary" disabled={busy} onClick={() => start('completo')}>Iniciar simulado completo</button>
            </div>
          )}
          {tab === 'personalizado' && (
            <div className="stack" style={{ gap: 12 }}>
              <div className="grid g3">
                <label className="field"><span>Quantidade de questões</span><input type="number" min="1" max="200" value={cfg.count} onChange={(e) => setCfg({ ...cfg, count: e.target.value })} /></label>
                <label className="field"><span>Tempo (minutos)</span><input type="number" min="0" value={cfg.minutes} onChange={(e) => setCfg({ ...cfg, minutes: e.target.value })} /></label>
                <label className="field"><span>Dificuldade</span><select value={cfg.difficulty} onChange={(e) => setCfg({ ...cfg, difficulty: e.target.value })}><option value="">Todas</option><option value="1">Fácil</option><option value="2">Médio</option><option value="3">Difícil</option></select></label>
                <label className="field"><span>Questões</span><select value={cfg.mode} onChange={(e) => setCfg({ ...cfg, mode: e.target.value })}><option value="todas">Todas</option><option value="ineditas">Apenas não resolvidas</option><option value="resolvidas">Apenas já resolvidas</option></select></label>
                <label className="field"><span>Origem</span><select value={cfg.origin} onChange={(e) => setCfg({ ...cfg, origin: e.target.value })}><option value="">Todas</option><option value="oficial">Apenas oficiais</option><option value="inedita_fcc">Apenas inéditas estilo FCC</option>{info?.apostila && <option value="apostila">Apenas da apostila Elite</option>}<option value="autoral_ia">Apenas autorais (IA)</option></select></label>
              </div>
              <div>
                <strong style={{ fontSize: '0.85rem' }}>Disciplinas (nenhuma = todas)</strong>
                <div className="row" style={{ gap: 6, marginTop: 6 }}>
                  {syl.data?.map((d) => (
                    <label key={d.id} className="check badge" style={{ padding: '3px 10px' }}><input type="checkbox" checked={cfg.disciplineIds.includes(d.id)} onChange={() => toggle('disciplineIds', d.id)} /> {d.name}</label>
                  ))}
                </div>
              </div>
              {cfg.disciplineIds.length > 0 && (
                <details>
                  <summary style={{ cursor: 'pointer' }}>Filtrar por assuntos (opcional)</summary>
                  <div style={{ maxHeight: 220, overflow: 'auto', marginTop: 6 }}>
                    {syl.data.filter((d) => cfg.disciplineIds.includes(d.id)).flatMap((d) => d.topics).map((t) => (
                      <label key={t.id} className="check" style={{ display: 'flex', paddingLeft: t.depth * 16 }}><input type="checkbox" checked={cfg.topicIds.includes(t.id)} onChange={() => toggle('topicIds', t.id)} /> {t.title}</label>
                    ))}
                  </div>
                </details>
              )}
              <button className="primary" disabled={busy} onClick={() => start('personalizado', { ...cfg, count: Number(cfg.count), minutes: Number(cfg.minutes) || null })}>Iniciar simulado</button>
            </div>
          )}
          {tab === 'caderno_erros' && (
            <div className="stack">
              <p>Simulado montado exclusivamente com as questões do seu caderno de erros.</p>
              <label className="field"><span>Quantidade (vazio = todas)</span><input type="number" min="1" value={cfg.nbCount || ''} onChange={(e) => setCfg({ ...cfg, nbCount: e.target.value })} /></label>
              <button className="primary" disabled={busy} onClick={() => start('caderno_erros', { count: Number(cfg.nbCount) || null, minutes: null })}>Iniciar</button>
            </div>
          )}
        </Card>

        <Card title="Simulados periódicos programados">
          {data.programados.length ? data.programados.map((p, i) => (
            <div key={i} className="list-item">
              <div className="grow"><strong>{p.title}</strong><div><small>{fmtDate(p.date)} · {fmtMin(p.minutes)}</small></div></div>
              {p.status === 'concluido' ? <span className="badge green">feito</span> : <button className="small" disabled={busy} onClick={() => start('completo', { title: p.title })}>Fazer agora</button>}
            </div>
          )) : <Empty>Nenhum simulado programado. Gere o cronograma e ajuste a frequência (semanal, quinzenal, mensal) em Configurações; o período final antes da prova recebe simulados automaticamente.</Empty>}
        </Card>
      </div>

      {done.length > 1 && (
        <Card title="Comparativo entre simulados (% de aproveitamento)">
          <LineChart labels={done.map((s) => fmtDate(s.finished_at, { day: '2-digit', month: '2-digit' }))} values={done.map((s) => s.result.pct)} label="% de aproveitamento" ySuffix="%" yMax={100} height={220} />
        </Card>
      )}

      <Card title="Histórico">
        {data.items.length ? (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Simulado</th><th>Tipo</th><th>Data</th><th>Questões</th><th>Resultado</th><th>Tempo</th><th></th></tr></thead>
              <tbody>
                {data.items.map((s) => (
                  <tr key={s.id}>
                    <td>{s.title}</td>
                    <td>{KIND_LABEL[s.kind]}</td>
                    <td>{fmtDate(s.started_at)}</td>
                    <td>{s.n}</td>
                    <td>{s.result ? <>{s.result.acertos}/{s.result.total} ({s.result.pct}%) {s.result.medalha && <span className="badge amber">{MEDAL[s.result.medalha]}</span>}</> : <span className="badge">em andamento</span>}</td>
                    <td>{s.time_used_sec ? fmtSec(s.time_used_sec) : '—'}</td>
                    <td className="row" style={{ gap: 4 }}>
                      <Link className="btn small" to={`/c/${cid}/simulados/${s.id}`}>{s.finished_at ? 'Revisar' : 'Continuar'}</Link>
                      {!s.finished_at && <button className="small ghost danger" onClick={async () => { if (confirm('Descartar simulado?')) { await api.del(`/simulados/${s.id}`); reload(); } }}>✕</button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <Empty>Nenhum simulado realizado.</Empty>}
      </Card>
    </div>
  );
}
