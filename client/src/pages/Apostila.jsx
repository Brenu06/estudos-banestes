import { useEffect } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useConcurso } from '../context.jsx';
import { Card, Spinner, ErrorBox, useLoad } from '../components/ui.jsx';
import Markdown from '../components/Markdown.jsx';

/** Apostila da Elite Concurso: sumário por disciplina e leitura seção a seção. */
export default function Apostila() {
  const { cid, api } = useConcurso();
  const { num } = useParams();
  const nav = useNavigate();
  const sum = useLoad(() => api.get('/apostila'), [cid]);
  const sec = useLoad(() => (num ? api.get(`/apostila/${num}`) : Promise.resolve(null)), [cid, num]);

  useEffect(() => {
    if (!num && sum.data?.capitulos?.length) nav(`/c/${cid}/apostila/${sum.data.capitulos[0].secoes[0].num}`, { replace: true });
  }, [num, sum.data, cid, nav]);
  useEffect(() => { window.scrollTo?.(0, 0); }, [num]);

  if (sum.error) return <ErrorBox error={sum.error} />;
  if (!sum.data) return <Spinner />;
  const s = sec.data;
  const capAtual = num?.split('.')[0];

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>Apostila</h1>
          <p className="muted">Material da Elite Concurso para o Técnico Bancário, organizado pelas disciplinas e pelos assuntos do edital.</p>
        </div>
      </div>
      <div className="apostila-layout">
        <Card className="apostila-toc">
          {sum.data.capitulos.map((c) => (
            <details key={c.cap} open={String(Number(c.cap)) === capAtual}>
              <summary>{Number(c.cap)}. {c.disciplina}</summary>
              {c.secoes.map((x) => (
                <Link key={x.num} to={`/c/${cid}/apostila/${x.num}`} className={x.num === num ? 'active' : ''}>
                  {x.num} {x.titulo}
                </Link>
              ))}
            </details>
          ))}
        </Card>
        <div className="stack">
          <ErrorBox error={sec.error} />
          {!s ? <Spinner /> : (
            <Card>
              <small className="muted">{s.disciplina}</small>
              <h2 style={{ marginTop: 4 }}>{s.num} {s.titulo}</h2>
              {s.topicos.length > 0 && (
                <div className="row" style={{ gap: 6, marginBottom: 8 }}>
                  <small className="muted">Assunto do edital:</small>
                  {s.topicos.map((t) => <Link key={t.id} className="badge" to={`/c/${cid}/conteudo/${t.id}`}>{t.title.length > 70 ? t.title.slice(0, 68) + '…' : t.title}</Link>)}
                </div>
              )}
              <Markdown text={s.md} />
              <div className="row between mt" style={{ borderTop: '1px solid var(--border)', paddingTop: 12 }}>
                {s.anterior ? <Link className="btn" to={`/c/${cid}/apostila/${s.anterior.num}`}>‹ {s.anterior.num} {s.anterior.titulo}</Link> : <span />}
                {s.questoes > 0 && s.topicos[0] && (
                  <Link className="btn primary" to={`/c/${cid}/questoes?discipline_id=${s.discipline_id}&topic_id=${s.topicos[0].id}`}>Praticar questões deste assunto ({s.questoes})</Link>
                )}
                {s.proxima ? <Link className="btn" to={`/c/${cid}/apostila/${s.proxima.num}`}>{s.proxima.num} {s.proxima.titulo} ›</Link> : <span />}
              </div>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
