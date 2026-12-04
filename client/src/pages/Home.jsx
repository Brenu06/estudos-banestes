import { useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../context.jsx';
import { useTheme } from '../theme.jsx';
import { Progress, Spinner, ErrorBox, useLoad } from '../components/ui.jsx';
import { fmtDate } from '../util.js';

export default function Home() {
  const nav = useNavigate();
  const { user, setUser } = useAuth();
  const { theme, toggle } = useTheme();
  const { data, loading, error } = useLoad(() => api.get('/concursos'), []);

  return (
    <div className="home">
      <div className="home-inner">
        <div className="row between mb">
          <span className="muted">Olá, {user.name}</span>
          <div className="row">
            <button className="small" onClick={toggle}>{theme === 'dark' ? '☀ Claro' : '☾ Escuro'}</button>
            <button className="small" onClick={async () => { await api.post('/auth/logout'); setUser(null); }}>Sair</button>
          </div>
        </div>
        <div className="home-hero">
          <h1>BANESTES PREPARATÓRIO 2027</h1>
          <p>Sua preparação estratégica começa aqui.</p>
        </div>
        <ErrorBox error={error} />
        {loading ? <Spinner /> : (
          <div className="grid g2">
            {data?.map((c) => (
              <article key={c.id} className="card concurso-card">
                <span className="tag">{c.orgao} · Banca {c.banca}</span>
                <h2>{c.nome}</h2>
                <small className="muted">{c.edital}</small>
                <p className="muted" style={{ margin: 0 }}>{c.descricao}</p>
                <div className="row" style={{ gap: 16 }}>
                  <span className="badge blue">{c.disciplinas} disciplinas</span>
                  <span className="badge">Prova: {fmtDate(c.dataProva)}</span>
                  <span className="badge">{c.diasRestantes} dias restantes</span>
                </div>
                <div>
                  <div className="row between"><strong>Conclusão do conteúdo</strong><span>{c.progresso.pct}%</span></div>
                  <Progress value={c.progresso.pct} label="Conclusão do conteúdo" />
                  <small>
                    {c.progresso.total
                      ? `${c.progresso.concluido} de ${c.progresso.total} subtópicos concluídos`
                      : 'Conteúdo programático ainda não cadastrado'}
                  </small>
                </div>
                <div className="grid g3" style={{ gap: 8 }}>
                  <div className="stat"><span className="label">Progresso geral</span><strong>{c.progresso.em_andamento + c.progresso.concluido} iniciados</strong></div>
                  <div className="stat"><span className="label">Horas estudadas</span><strong>{c.horas} h</strong></div>
                  <div className="stat"><span className="label">Questões</span><strong>{c.questoes.total}{c.questoes.pct != null ? ` · ${c.questoes.pct}%` : ''}</strong></div>
                </div>
                <button className="primary" onClick={() => nav(`/c/${c.id}`)}>Acessar estudos →</button>
              </article>
            ))}
          </div>
        )}
        <p className="muted mt" style={{ textAlign: 'center', fontSize: '0.85rem' }}>
          Os dois concursos são independentes: cada um tem seu próprio conteúdo, cronograma, questões, simulados, revisões e estatísticas.
        </p>
      </div>
    </div>
  );
}
