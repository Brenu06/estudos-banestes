import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { DiagnosticoResumo } from '../components/Nivelamento.jsx';
import { useConcurso } from '../context.jsx';
import { Card, Spinner, ErrorBox, Empty, Modal, Tabs, useLoad, useToast } from '../components/ui.jsx';
import { addDays, fmtDate, fmtMin, KIND, startOfWeek, todayISO, weekdayName, parseISO } from '../util.js';

function range(view, anchor) {
  if (view === 'dia') return [anchor, anchor];
  if (view === 'semana') {
    const s = startOfWeek(anchor);
    return [s, addDays(s, 6)];
  }
  const s = anchor.slice(0, 8) + '01';
  const d = parseISO(s);
  d.setMonth(d.getMonth() + 1);
  d.setDate(0);
  return [s, `${s.slice(0, 8)}${String(d.getDate()).padStart(2, '0')}`];
}

export default function Cronograma() {
  const { cid, api, info } = useConcurso();
  const toast = useToast();
  const [view, setView] = useState('semana');
  const [anchor, setAnchor] = useState(todayISO());
  const [from, to] = range(view, anchor);
  const { data, loading, error, reload } = useLoad(() => api.get(`/schedule?from=${from}&to=${to}`), [cid, from, to]);
  const [summary, setSummary] = useState(null);
  const [busy, setBusy] = useState(false);
  const [completing, setCompleting] = useState(null);
  const [extra, setExtra] = useState(null);
  const [overdue, setOverdue] = useState(null);
  const [params, setParams] = useSearchParams();
  const pedirAplicar = params.get('aplicar') === '1';

  const byDate = useMemo(() => {
    const m = {};
    for (const it of data?.items || []) (m[it.date] ||= []).push(it);
    return m;
  }, [data]);

  const generate = async (redistribute) => {
    if (!redistribute && data?.items?.length && !confirm('Regenerar o cronograma? Atividades concluídas e estudos extras são mantidos; o restante é redistribuído a partir de hoje.')) return;
    setBusy(true);
    try {
      const s = await api.post(redistribute ? '/schedule/redistribute' : '/schedule/generate', {});
      setSummary(s);
      if (pedirAplicar) setParams({}, { replace: true });
      toast(redistribute === 'aplicar' ? 'Cronograma atualizado' : redistribute ? 'Atividades atrasadas redistribuídas' : 'Cronograma gerado');
      reload();
      setOverdue(null);
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const act = async (fn, msg) => {
    try {
      const r = await fn();
      if (msg) toast(typeof msg === 'function' ? msg(r) : msg);
      reload();
      if (overdue) setOverdue(await api.get('/schedule/overdue'));
    } catch (e) {
      toast(e.message, 'error');
    }
  };

  const shift = (dir) => setAnchor(addDays(anchor, dir * (view === 'dia' ? 1 : view === 'semana' ? 7 : 30)));
  const dates = [];
  for (let d = from; d <= to; d = addDays(d, 1)) dates.push(d);

  const Item = ({ it }) => (
    <div className={`sched-item ${it.status === 'concluido' ? 'done' : ''}`}>
      <span className="kind-dot" style={{ background: KIND[it.kind]?.color }} title={KIND[it.kind]?.label} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div className="title">
          {it.discipline && <strong>{it.discipline} – </strong>}
          {it.topic_id ? <Link to={`/c/${cid}/conteudo/${it.topic_id}`}>{it.topic_code ? `${it.topic_code} ` : ''}{it.title}</Link> : it.title}
          {it.parts > 1 && <small> (parte {it.part}/{it.parts})</small>}
        </div>
        <small>
          {KIND[it.kind]?.label} · {it.activity} · {fmtMin(it.minutes)}
          {it.questions ? ` · ${it.questions} questões` : ''}
          {it.status === 'concluido' && it.actual_minutes != null ? ` · realizado: ${fmtMin(it.actual_minutes)}` : ''}
        </small>
        {it.kind === 'revisao' && it.status !== 'concluido' && <div><Link className="small" to={`/c/${cid}/revisoes`}>Abrir revisões pendentes →</Link></div>}
        {it.kind === 'simulado' && it.status !== 'concluido' && <div><Link className="small" to={`/c/${cid}/simulados`}>Fazer simulado →</Link></div>}
      </div>
      <div className="row" style={{ gap: 4 }}>
        {it.status === 'concluido' ? (
          <button className="small ghost" onClick={() => act(() => api.post(`/schedule/items/${it.id}/uncomplete`, {}), 'Conclusão desfeita')} title="Desfazer">↺</button>
        ) : (
          <>
            <button className="small" onClick={() => setCompleting({ ...it, actual: it.minutes })}>✓ Concluir</button>
            <button className="small ghost" title="Reprogramar para o próximo dia livre" onClick={() => act(() => api.post(`/schedule/items/${it.id}/reschedule`, {}), (r) => `Reprogramada para ${fmtDate(r.date)}`)}>⇥</button>
            {it.kind === 'extra' && <button className="small ghost danger" title="Remover" onClick={() => act(() => api.del(`/schedule/items/${it.id}`), 'Removida')}>✕</button>}
          </>
        )}
      </div>
    </div>
  );

  const DayBlock = ({ d }) => {
    const items = byDate[d] || [];
    const total = items.filter((i) => i.status !== 'reprogramado').reduce((s, i) => s + i.minutes, 0);
    const done = items.filter((i) => i.status === 'concluido').length;
    return (
      <div className={`day-card ${d === todayISO() ? 'today' : ''}`}>
        <div className="row between">
          <strong>{weekdayName(d).replace(/^./, (c) => c.toUpperCase())}</strong>
          <small>{fmtDate(d)}</small>
        </div>
        <small className="muted">
          {items.length ? `Tempo total: ${fmtMin(total)} · ${done}/${items.length} concluídas` : d === data?.dataProva ? '🎯 Dia da prova' : 'Sem atividades'}
          {d < todayISO() && items.some((i) => i.status === 'pendente') && <span className="badge red" style={{ marginLeft: 6 }}>atrasado</span>}
        </small>
        <div style={{ marginTop: 6 }}>{items.map((it) => <Item key={it.id} it={it} />)}</div>
      </div>
    );
  };

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>Cronograma inteligente</h1>
          <p className="muted">Todos os subtópicos do edital distribuídos até a prova ({fmtDate(info.settings.dataProva)}), com revisões e simulados reservados.</p>
        </div>
        <div className="row">
          <button onClick={() => setExtra({ date: todayISO(), minutes: 30, done: true })}>+ Estudo extra</button>
          <button className="primary" disabled={busy} onClick={() => generate(false)}>{busy ? 'Gerando…' : data?.items?.length ? 'Regenerar cronograma' : 'Gerar cronograma'}</button>
        </div>
      </div>

      <TipoCronograma onChanged={() => setParams({ aplicar: '1' }, { replace: true })} />

      {pedirAplicar && (
        <div className="alert warn row between">
          <span>O tipo de cronograma mudou. Regenere o cronograma para aplicar. As atividades já concluídas são mantidas.</span>
          <button className="small primary" disabled={busy} onClick={() => generate('aplicar')}>{busy ? 'Gerando…' : 'Aplicar agora'}</button>
        </div>
      )}

      {summary && (
        <div className={`alert ${summary.avisos.length ? 'warn' : 'ok'}`}>
          <strong>Cronograma {summary.modo === 'nivelamento' ? 'personalizado ' : ''}gerado:</strong> {summary.dias} dias ({fmtDate(summary.inicio)} a {fmtDate(summary.fim)}), {summary.subtopicosPendentes} subtópicos pendentes distribuídos, {summary.horasEstudo} h de estudo, {summary.horasRevisao} h de revisões e {summary.simulados} simulados.
          {summary.nivelamento && <div>Com base no nivelamento: {summary.nivelamento.revisao} subtópicos só com revisão rápida, {summary.nivelamento.normal} com estudo normal e {summary.nivelamento.reforco} com estudo reforçado.</div>}
          {summary.avisos.map((a, i) => <div key={i}>⚠ {a}</div>)}
        </div>
      )}

      {data?.overdue > 0 && (
        <div className="alert warn row between">
          <span><strong>{data.overdue}</strong> atividade(s) atrasada(s). A redistribuição reorganiza o que falta a partir de hoje sem ultrapassar a carga diária configurada.</span>
          <div className="row">
            <button className="small" onClick={async () => setOverdue(await api.get('/schedule/overdue'))}>Ver atrasadas</button>
            <button className="small primary" disabled={busy} onClick={() => generate(true)}>Redistribuir</button>
          </div>
        </div>
      )}

      <div className="row between">
        <Tabs tabs={[['dia', 'Diária'], ['semana', 'Semanal'], ['mes', 'Mensal']]} value={view} onChange={setView} />
        <div className="row">
          <button className="small" onClick={() => shift(-1)} aria-label="Anterior">‹</button>
          <button className="small" onClick={() => setAnchor(todayISO())}>Hoje</button>
          <button className="small" onClick={() => shift(1)} aria-label="Próximo">›</button>
          <input type="date" value={anchor} onChange={(e) => e.target.value && setAnchor(e.target.value)} style={{ width: 160 }} />
        </div>
      </div>
      <div className="legend">{Object.entries(KIND).map(([k, v]) => <span key={k}><i style={{ background: v.color }} />{v.label}</span>)}</div>

      <ErrorBox error={error} />
      {loading && !data ? <Spinner /> : !data?.items?.length && view !== 'dia' && !Object.keys(byDate).length ? (
        <Card>
          <Empty title="Nenhuma atividade neste período">
            <p>Gere o cronograma para distribuir automaticamente todos os subtópicos do edital. Ajuste horários, férias, simulados e revisões em <Link to={`/c/${cid}/configuracoes`}>Configurações</Link>.</p>
          </Empty>
        </Card>
      ) : view === 'dia' ? (
        <DayBlock d={from} />
      ) : view === 'semana' ? (
        <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))' }}>{dates.map((d) => <DayBlock key={d} d={d} />)}</div>
      ) : (
        <Card>
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Data</th><th>Atividades</th><th>Tempo</th><th>Status</th></tr></thead>
              <tbody>
                {dates.map((d) => {
                  const items = byDate[d] || [];
                  return (
                    <tr key={d} style={d === todayISO() ? { background: 'var(--primary-soft)' } : undefined}>
                      <td style={{ whiteSpace: 'nowrap' }}><button className="small ghost" onClick={() => { setAnchor(d); setView('dia'); }}>{fmtDate(d, { day: '2-digit', month: '2-digit' })} {weekdayName(d).slice(0, 3)}</button></td>
                      <td>{items.length ? items.map((i) => <div key={i.id}><span className="kind-dot" style={{ background: KIND[i.kind]?.color, display: 'inline-block', marginRight: 6, marginTop: 0 }} />{i.discipline ? `${i.discipline} – ` : ''}{i.title}</div>) : <small className="muted">—</small>}</td>
                      <td>{fmtMin(items.reduce((s, i) => s + i.minutes, 0))}</td>
                      <td>{items.length ? `${items.filter((i) => i.status === 'concluido').length}/${items.length}` : ''}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {completing && (
        <Modal title="Concluir atividade" onClose={() => setCompleting(null)}>
          <p><strong>{completing.title}</strong></p>
          <label className="field"><span>Tempo efetivamente estudado (minutos)</span>
            <input type="number" min="0" value={completing.actual} onChange={(e) => setCompleting({ ...completing, actual: e.target.value })} />
          </label>
          <div className="row mt">
            <button className="primary" onClick={async () => { await act(() => api.post(`/schedule/items/${completing.id}/complete`, { actualMinutes: Number(completing.actual) }), 'Atividade concluída'); setCompleting(null); }}>Concluir</button>
            <button onClick={() => setCompleting(null)}>Cancelar</button>
          </div>
        </Modal>
      )}

      {extra && <ExtraModal extra={extra} setExtra={setExtra} onSave={async (body) => { await act(() => api.post('/schedule/extra', body), 'Estudo extra registrado'); setExtra(null); }} />}

      {overdue && (
        <Modal title="Atividades atrasadas" onClose={() => setOverdue(null)} wide>
          {overdue.length ? overdue.map((it) => (
            <div key={it.id} className="list-item">
              <div className="grow"><strong>{it.title}</strong><div><small>{fmtDate(it.date)} · {KIND[it.kind]?.label} · {fmtMin(it.minutes)}</small></div></div>
              <button className="small" onClick={() => act(() => api.post(`/schedule/items/${it.id}/complete`, {}), 'Concluída')}>Concluir</button>
              <button className="small" onClick={() => act(() => api.post(`/schedule/items/${it.id}/reschedule`, {}), (r) => `Reprogramada para ${fmtDate(r.date)}`)}>Reprogramar</button>
            </div>
          )) : <Empty>Nenhuma atividade atrasada.</Empty>}
          <div className="row mt"><button className="primary" onClick={() => generate(true)}>Redistribuir todas automaticamente</button></div>
        </Modal>
      )}
    </div>
  );
}

function ExtraModal({ extra, setExtra, onSave }) {
  const { info, api } = useConcurso();
  const { data: syl } = useLoad(() => api.get('/syllabus'), []);
  const topics = syl?.find((d) => d.id === Number(extra.disciplineId))?.topics || [];
  return (
    <Modal title="Adicionar estudo extra" onClose={() => setExtra(null)}>
      <div className="grid g2">
        <label className="field"><span>Data</span><input type="date" value={extra.date} onChange={(e) => setExtra({ ...extra, date: e.target.value })} /></label>
        <label className="field"><span>Minutos</span><input type="number" min="1" value={extra.minutes} onChange={(e) => setExtra({ ...extra, minutes: e.target.value })} /></label>
        <label className="field"><span>Disciplina</span>
          <select value={extra.disciplineId || ''} onChange={(e) => setExtra({ ...extra, disciplineId: e.target.value, topicId: '' })}>
            <option value="">—</option>
            {info.disciplines.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
        </label>
        <label className="field"><span>Conteúdo (opcional)</span>
          <select value={extra.topicId || ''} onChange={(e) => setExtra({ ...extra, topicId: e.target.value })}>
            <option value="">—</option>
            {topics.map((t) => <option key={t.id} value={t.id}>{'  '.repeat(t.depth)}{t.code ? t.code + ' ' : ''}{t.title.slice(0, 90)}</option>)}
          </select>
        </label>
        <label className="field span2"><span>Título (se não escolher um conteúdo)</span><input value={extra.title || ''} onChange={(e) => setExtra({ ...extra, title: e.target.value })} placeholder="Ex.: Leitura da Resolução CMN…" /></label>
        <label className="check"><input type="checkbox" checked={!!extra.done} onChange={(e) => setExtra({ ...extra, done: e.target.checked })} /> Já realizei este estudo</label>
      </div>
      <div className="row mt">
        <button className="primary" onClick={() => onSave({ date: extra.date, minutes: Number(extra.minutes), disciplineId: extra.disciplineId || null, topicId: extra.topicId || null, title: extra.title, done: extra.done })}>Salvar</button>
        <button onClick={() => setExtra(null)}>Cancelar</button>
      </div>
    </Modal>
  );
}

function TipoCronograma({ onChanged }) {
  const { cid, api, info, reloadInfo } = useConcurso();
  const toast = useToast();
  const { data } = useLoad(() => api.get('/nivelamento'), [cid]);
  const [busy, setBusy] = useState(false);
  const modo = info.settings.modoCronograma || 'padrao';
  const ultimo = data?.ultimo;
  const escolher = async (m) => {
    if (m === modo) return;
    setBusy(true);
    try {
      await api.put('/settings', { modoCronograma: m });
      await reloadInfo();
      onChanged();
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setBusy(false);
    }
  };
  const Opcao = ({ m, titulo, children, disabled }) => (
    <label className={`card choice ${modo === m ? 'selected' : ''}`} style={{ padding: 12, cursor: disabled ? 'not-allowed' : 'pointer', opacity: disabled ? 0.6 : 1, borderColor: modo === m ? 'var(--primary)' : undefined, borderWidth: modo === m ? 2 : undefined }}>
      <div style={{ display: 'flex', flexDirection: 'row', gap: 10, alignItems: 'flex-start', textAlign: 'left' }}>
        <input type="radio" name="modoCronograma" checked={modo === m} disabled={disabled || busy} onChange={() => escolher(m)} style={{ marginTop: 3, width: 'auto', flex: 'none' }} />
        <div><strong>{titulo}</strong><div><small>{children}</small></div></div>
      </div>
    </label>
  );
  return (
    <Card title="Tipo de cronograma">
      <div className="grid g2">
        <Opcao m="padrao" titulo="Padrão">Todo o edital recebe o mesmo tratamento, ajustado pela dificuldade dos assuntos e pelo seu desempenho nas questões.</Opcao>
        <Opcao m="nivelamento" titulo="Personalizado pelo nivelamento" disabled={!ultimo && modo !== 'nivelamento'}>
          Baseado no simulado de nivelamento: o conteúdo que você domina vira só revisão rápida, e o tempo que sobra vai para os pontos fracos.
        </Opcao>
      </div>
      <div className="mt" style={{ fontSize: '0.9rem' }}>
        {ultimo ? (
          <><DiagnosticoResumo ultimo={ultimo} /> · <Link to={`/c/${cid}/simulados/${ultimo.id}`}>ver diagnóstico</Link> · <Link to={`/c/${cid}/simulados?tab=nivelamento`}>refazer</Link></>
        ) : (
          <span className="muted">Para liberar o cronograma personalizado, faça antes o <Link to={`/c/${cid}/simulados?tab=nivelamento`}>simulado de nivelamento</Link>.</span>
        )}
      </div>
    </Card>
  );
}
