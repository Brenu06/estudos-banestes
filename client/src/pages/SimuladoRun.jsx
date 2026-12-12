import { useEffect, useRef, useState } from 'react';
import RichText, { plain } from '../components/RichText.jsx';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { DiagnosticoTabela } from '../components/Nivelamento.jsx';
import { useConcurso } from '../context.jsx';
import { Card, Spinner, ErrorBox, Stat, Modal, useLoad, useToast } from '../components/ui.jsx';
import { BarChart } from '../components/Charts.jsx';
import Markdown from '../components/Markdown.jsx';
import { OriginBadge, fonteElite } from '../components/QuestionCard.jsx';
import { fmtSec, fmtDate } from '../util.js';

const MEDAL = { ouro: '🥇 Medalha de ouro', prata: '🥈 Medalha de prata', bronze: '🥉 Medalha de bronze' };

export default function SimuladoRun() {
  const { sid } = useParams();
  const { cid, api } = useConcurso();
  const { data, loading, error, reload } = useLoad(() => api.get(`/simulados/${sid}`), [cid, sid]);
  if (loading && !data) return <Spinner />;
  if (error) return <ErrorBox error={error} />;
  return data.finished_at ? <Result s={data} /> : <Running s={data} onFinish={reload} />;
}

function Running({ s, onFinish }) {
  const { api } = useConcurso();
  const toast = useToast();
  const [answers, setAnswers] = useState(s.config.progress || {});
  const [idx, setIdx] = useState(0);
  const startKey = `sim-start-${s.id}`;
  const [startedAt] = useState(() => Number(localStorage.getItem(startKey)) || (localStorage.setItem(startKey, Date.now()), Date.now()));
  const [now, setNow] = useState(Date.now());
  const [busy, setBusy] = useState(false);
  const saveTimer = useRef();
  const finishedRef = useRef(false);

  const elapsed = Math.floor((now - startedAt) / 1000);
  const limit = s.duration_min ? s.duration_min * 60 : null;
  const remaining = limit ? limit - elapsed : null;

  useEffect(() => {
    const h = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(h);
  }, []);

  // salvamento automático do progresso
  useEffect(() => {
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => api.put(`/simulados/${s.id}/progress`, { answers }).catch(() => {}), 600);
  }, [answers, api, s.id]);

  const finish = async (auto = false) => {
    if (finishedRef.current) return;
    const blank = s.questions.length - Object.keys(answers).length;
    if (!auto && !confirm(blank ? `Há ${blank} questão(ões) em branco. Encerrar o simulado?` : 'Encerrar o simulado?')) return;
    finishedRef.current = true;
    setBusy(true);
    try {
      await api.post(`/simulados/${s.id}/finish`, { answers, timeUsedSec: limit ? Math.min(elapsed, limit) : elapsed });
      localStorage.removeItem(startKey);
      onFinish();
    } catch (e) {
      finishedRef.current = false;
      toast(e.message, 'error');
      setBusy(false);
    }
  };

  useEffect(() => {
    if (remaining != null && remaining <= 0) {
      toast('Tempo esgotado! Simulado encerrado automaticamente.');
      finish(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [remaining]);

  const q = s.questions[idx];
  return (
    <div className="stack">
      <div className="page-head">
        <div><h1>{s.title}</h1><p className="muted">{s.questions.length} questões · respostas salvas automaticamente</p></div>
        <div className="row">
          <span className={`badge ${remaining != null && remaining < 300 ? 'red' : 'blue'}`} style={{ fontSize: '1rem', padding: '4px 12px' }} aria-live="polite">
            ⏱ {remaining != null ? `${fmtSec(remaining)} restantes` : fmtSec(elapsed)}
          </span>
          <button className="primary" disabled={busy} onClick={() => finish(false)}>Encerrar e corrigir</button>
        </div>
      </div>
      <Card>
        <div className="row" style={{ gap: 4 }}>
          {s.questions.map((qq, i) => (
            <button key={qq.id} className={`small ${i === idx ? 'primary' : ''}`} style={{ minWidth: 38, ...(answers[qq.id] && i !== idx ? { background: 'var(--primary-soft)' } : {}) }} onClick={() => setIdx(i)} aria-label={`Questão ${i + 1}${answers[qq.id] ? ' (respondida)' : ''}`}>
              {i + 1}
            </button>
          ))}
        </div>
      </Card>
      <Card>
        <div className="row mb" style={{ gap: 6 }}>
          <strong>Questão {idx + 1}</strong>
          <OriginBadge q={q} />
          {q.discipline && <span className="badge">{q.discipline}</span>}
        </div>
        <div className="question"><RichText text={q.statement} /></div>
        <div className="alts">
          {q.alternatives.map((a) => (
            <button key={a.letter} className={`alt ${answers[q.id] === a.letter ? 'selected' : ''}`} onClick={() => setAnswers({ ...answers, [q.id]: a.letter })}>
              <span className="letter">{a.letter}</span><span><RichText text={a.text} /></span>
            </button>
          ))}
        </div>
        <div className="row between">
          <button disabled={idx === 0} onClick={() => setIdx(idx - 1)}>‹ Anterior</button>
          {answers[q.id] && <button className="ghost small" onClick={() => { const a = { ...answers }; delete a[q.id]; setAnswers(a); }}>Limpar resposta</button>}
          {idx < s.questions.length - 1 ? <button className="primary" onClick={() => setIdx(idx + 1)}>Próxima ›</button> : <button className="primary" onClick={() => finish(false)}>Encerrar</button>}
        </div>
      </Card>
    </div>
  );
}

function Result({ s }) {
  const { cid } = useConcurso();
  const r = s.result;
  const [review, setReview] = useState(null);
  const prev = s.anteriores || [];
  const avgPrev = prev.length ? Math.round(prev.reduce((t, p) => t + p.result.pct, 0) / prev.length) : null;
  return (
    <div className="stack">
      <div className="page-head">
        <div><h1>Resultado – {s.title}</h1><p className="muted">Concluído em {fmtDate(s.finished_at)}</p></div>
        <div className="row">{r.medalha && <span className="badge amber" style={{ fontSize: '0.95rem' }}>{MEDAL[r.medalha]}</span>}<Link className="btn" to={`/c/${cid}/simulados`}>Voltar</Link></div>
      </div>
      <div className="grid g4">
        <Stat label="Nota total" value={r.pesosAplicados ? `${r.nota} / ${r.notaMax}` : `${r.acertos} / ${r.total}`} sub={r.pesosAplicados ? 'média ponderada das provas (escala do edital)' : 'pontuação: 1 ponto por acerto'} />
        <Stat label="Aproveitamento" value={`${r.pct}%`} sub={avgPrev != null ? `Média dos 5 anteriores: ${avgPrev}%` : 'Primeiro simulado'} />
        <Stat label="Acertos · Erros · Em branco" value={`${r.acertos} · ${r.erros} · ${r.branco}`} />
        <Stat label="Tempo utilizado" value={fmtSec(r.tempoSeg)} sub={s.duration_min ? `de ${s.duration_min} min` : 'sem limite'} />
      </div>
      {r.criterio && (
        <div className={`alert ${r.criterio.atingiu ? 'ok' : 'warn'}`}>
          Nota mínima para aprovação, conforme o edital ({String(r.criterio.notaMinimaTotal.toFixed?.(2) ?? r.criterio.notaMinimaTotal).replace('.', ',')}): <strong>{r.criterio.atingiu ? 'atingida' : 'não atingida'}</strong>.
          {r.completoConformeEdital === false && ' Atenção: o banco não tinha questões suficientes para reproduzir a prova inteira; a nota foi calculada sobre as questões disponíveis.'}
          {r.criterio.fonte && <div><small>Fonte: {r.criterio.fonte}.</small></div>}
        </div>
      )}
      {r.nivelamento && <NivelamentoResultado diag={r.nivelamento} />}
      {r.provas && (
        <Card title="Nota por prova">
          <table className="table"><thead><tr><th>Prova</th><th>Acertos</th><th>Nota (0 a {r.notaMax})</th><th>Peso</th></tr></thead>
            <tbody>{r.provas.map((p) => <tr key={p.nome}><td>{p.nome}</td><td>{p.acertos}/{p.questoes}{p.questoes !== p.questoesEdital ? ` (edital: ${p.questoesEdital})` : ''}</td><td>{p.nota}</td><td>{p.peso}</td></tr>)}</tbody></table>
        </Card>
      )}
      <div className="grid g2">
        <Card title="Desempenho por disciplina">
          <BarChart horizontal labels={r.porDisciplina.map((d) => (d.discipline.length > 24 ? d.discipline.slice(0, 22) + '…' : d.discipline))} series={[{ label: '% de acertos', values: r.porDisciplina.map((d) => d.pct) }]} ySuffix="%" yMax={100} height={Math.max(180, r.porDisciplina.length * 32)} />
          <table className="table mt"><thead><tr><th>Disciplina</th><th>Acertos</th><th>Erros</th><th>Branco</th></tr></thead>
            <tbody>{r.porDisciplina.map((d) => <tr key={d.discipline}><td>{d.discipline}</td><td>{d.acertos}/{d.total}</td><td>{d.erros}</td><td>{d.branco}</td></tr>)}</tbody></table>
        </Card>
        <Card title="Assuntos que precisam de reforço">
          {r.reforco.length ? r.reforco.map((t) => (
            <div key={t.topic_id} className="list-item"><div className="grow"><Link to={`/c/${cid}/conteudo/${t.topic_id}`}>{t.topic}</Link><div><small>{t.discipline}</small></div></div><span className="badge red">{t.erros} erro(s)</span></div>
          )) : <p className="muted">Nenhum assunto com erro. 🎉</p>}
          <p className="muted mt" style={{ fontSize: '0.85rem' }}>As questões erradas foram adicionadas ao caderno de erros e os assuntos entraram na fila de revisão.</p>
          {prev.length > 0 && (
            <>
              <h3 className="mt">Comparativo com simulados anteriores</h3>
              {prev.map((p) => <div key={p.id} className="row between"><small>{p.title} ({fmtDate(p.finished_at)})</small><small>{p.result.pct}% {p.result.pct < r.pct ? '↑' : p.result.pct > r.pct ? '↓' : '='}</small></div>)}
            </>
          )}
        </Card>
      </div>
      <Card title="Revisão das questões">
        {s.questions.map((q, i) => {
          const ok = q.chosen === q.correct;
          return (
            <div key={q.id} className="list-item" style={{ cursor: 'pointer' }} onClick={() => setReview(i)}>
              <span className={`badge ${q.chosen == null ? '' : ok ? 'green' : 'red'}`}>{i + 1}</span>
              <div className="grow"><div style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{plain(q.statement)}</div><small>{q.discipline} · sua resposta: {q.chosen || 'em branco'} · gabarito: {q.correct}</small></div>
            </div>
          );
        })}
      </Card>
      {review != null && (
        <Modal title={`Questão ${review + 1}`} wide onClose={() => setReview(null)}>
          {(() => {
            const q = s.questions[review];
            return (
              <div>
                <div className="row mb"><OriginBadge q={q} />{q.discipline && <span className="badge">{q.discipline}</span>}{q.topic && <span className="badge">{q.topic}</span>}</div>
                {q.origin === 'apostila' && fonteElite(q.source_ref) && <small className="muted" style={{ display: 'block', marginBottom: 8 }}>Fonte: {fonteElite(q.source_ref)}</small>}
                <div className="question"><RichText text={q.statement} /></div>
                <div className="alts">
                  {q.alternatives.map((a) => (
                    <div key={a.letter}>
                      <div className={`alt btn ${a.letter === q.correct ? 'correct' : a.letter === q.chosen ? 'wrong' : ''}`}><span className="letter">{a.letter}</span><span><RichText text={a.text} /></span></div>
                      {a.explanation && <div className="alt-exp">{a.explanation}</div>}
                    </div>
                  ))}
                </div>
                {q.comment && <><strong>Comentário</strong><Markdown text={q.comment} /></>}
                <div className="row mt">
                  <button disabled={review === 0} onClick={() => setReview(review - 1)}>‹ Anterior</button>
                  <button disabled={review === s.questions.length - 1} onClick={() => setReview(review + 1)}>Próxima ›</button>
                </div>
              </div>
            );
          })()}
        </Modal>
      )}
    </div>
  );
}

function NivelamentoResultado({ diag }) {
  const { cid, api, info, reloadInfo } = useConcurso();
  const nav = useNavigate();
  const [busy, setBusy] = useState(false);
  const usar = async (modo) => {
    setBusy(true);
    try {
      await api.put('/settings', { modoCronograma: modo });
      await reloadInfo?.();
      nav(`/c/${cid}/cronograma?aplicar=1`);
    } finally {
      setBusy(false);
    }
  };
  const ativo = info.settings.modoCronograma === 'nivelamento';
  return (
    <Card title="Diagnóstico do nivelamento">
      <p style={{ marginTop: 0 }}>
        Veja abaixo o seu nível em cada disciplina. No <strong>cronograma personalizado</strong>, o conteúdo em que você foi bem vira só revisão
        rápida, e o tempo que sobra vai para os pontos fracos. Se preferir, continue com o <strong>cronograma padrão</strong>, que dá o mesmo
        tratamento a todo o edital. Você pode trocar a qualquer momento na página Cronograma.
      </p>
      <DiagnosticoTabela disciplinas={diag.disciplinas} />
      <div className="row mt">
        <button className="primary" disabled={busy} onClick={() => usar('nivelamento')}>{ativo ? 'Atualizar cronograma personalizado' : 'Usar cronograma personalizado'}</button>
        <button disabled={busy} onClick={() => usar('padrao')}>{ativo ? 'Voltar para o cronograma padrão' : 'Manter cronograma padrão'}</button>
      </div>
    </Card>
  );
}
