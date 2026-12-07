import { fmtDate } from '../util.js';

export const NIVEL = {
  forte: { label: 'Domínio bom', badge: 'green', plano: 'Só revisão rápida e questões' },
  medio: { label: 'Domínio médio', badge: 'amber', plano: 'Estudo normal' },
  fraco: { label: 'Precisa de reforço', badge: 'red', plano: 'Estudo reforçado (mais tempo)' },
  sem_dados: { label: 'Sem questões no banco', badge: '', plano: 'Estudo normal' },
};

/** Tabela do diagnóstico por disciplina: acertos, nível e o que o cronograma personalizado fará. */
export function DiagnosticoTabela({ disciplinas }) {
  return (
    <div className="table-wrap">
      <table className="table">
        <thead><tr><th>Disciplina</th><th>Acertos</th><th>Nível</th><th>No cronograma personalizado</th></tr></thead>
        <tbody>
          {disciplinas.map((d) => {
            const n = NIVEL[d.nivel] || NIVEL.sem_dados;
            return (
              <tr key={d.discipline_id}>
                <td>{d.discipline}</td>
                <td>{d.total ? `${d.acertos}/${d.total}` : '—'}</td>
                <td><span className={`badge ${n.badge}`}>{n.label}</span></td>
                <td><small>{n.plano}</small></td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** Resumo em uma linha: quantas disciplinas em cada nível. */
export function DiagnosticoResumo({ ultimo }) {
  const c = { forte: 0, medio: 0, fraco: 0 };
  for (const d of ultimo.disciplinas) if (c[d.nivel] != null) c[d.nivel]++;
  return (
    <span>
      Nivelamento de {fmtDate(ultimo.finished_at)}: {ultimo.acertos}/{ultimo.total} acertos ({ultimo.pct}%) ·{' '}
      <span className="badge green">{c.forte} bom</span> <span className="badge amber">{c.medio} médio</span> <span className="badge red">{c.fraco} reforço</span>
    </span>
  );
}
