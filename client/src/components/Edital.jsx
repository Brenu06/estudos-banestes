import { fmtDate, fmtMin } from '../util.js';

/** Estrutura oficial da prova (dados do edital, somente leitura). */
export function ProvaEstrutura({ prova, compact = false }) {
  if (!prova) return null;
  const total = prova.provas.reduce((s, p) => s + p.questoes, 0);
  return (
    <div className="stack" style={{ gap: 10 }}>
      <p style={{ margin: 0 }}>
        <strong>{total} questões</strong> objetivas de múltipla escolha ({prova.alternativas} alternativas), duração de <strong>{fmtMin(prova.duracaoMin)}</strong>.
        Cada prova vale de 0 a {prova.escala}; a nota final é a média ponderada e a aprovação exige <strong>nota igual ou superior a {prova.notaMinima.toFixed(2).replace('.', ',')}</strong>.
      </p>
      <div className="table-wrap">
        <table className="table">
          <thead><tr><th>Prova / disciplina</th><th>Questões</th><th>Peso</th></tr></thead>
          <tbody>
            {prova.provas.map((p) => [
              <tr key={p.nome}><td><strong>{p.nome}</strong></td><td><strong>{p.questoes}</strong></td><td><strong>{p.peso}</strong></td></tr>,
              ...(compact ? [] : p.disciplinas.map((d) => (
                <tr key={p.nome + d.nome}><td style={{ paddingLeft: 24 }}>{d.nome}</td><td>{d.questoes ?? '—'}</td><td></td></tr>
              ))),
              p.observacao && !compact ? <tr key={p.nome + 'obs'}><td colSpan={3}><small className="muted">{p.observacao}</small></td></tr> : null,
            ])}
          </tbody>
        </table>
      </div>
      {!compact && (
        <details>
          <summary style={{ cursor: 'pointer' }}>Critérios de avaliação e desempate</summary>
          <ul>{prova.criterios.map((c) => <li key={c}><small>{c}</small></li>)}</ul>
        </details>
      )}
      <small className="muted">Fonte: {prova.fonte}.</small>
    </div>
  );
}

const periodo = (e) => (e.fim && e.fim !== e.inicio ? `${fmtDate(e.inicio)} a ${fmtDate(e.fim)}` : fmtDate(e.inicio));

/** Cronograma oficial do certame (Anexo V). */
export function CronogramaCertame({ concurso, eventos, hoje }) {
  const list = eventos || concurso.cronograma || [];
  return (
    <div className="stack" style={{ gap: 6 }}>
      {list.map((e) => {
        const passado = hoje && (e.fim || e.inicio) < hoje;
        return (
          <div key={e.inicio + e.evento} className="list-item" style={{ opacity: passado ? 0.55 : 1 }}>
            <span className={`badge ${e.prova ? 'red' : e.destaque ? 'blue' : ''}`} style={{ minWidth: 150, justifyContent: 'center' }}>{periodo(e)}</span>
            <div className="grow">{e.destaque ? <strong>{e.evento}</strong> : e.evento}{passado && <small className="muted"> · encerrado</small>}</div>
          </div>
        );
      })}
      {!eventos && <small className="muted">Fonte: {concurso.fonteCronograma}.</small>}
    </div>
  );
}
