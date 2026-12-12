import { useCallback, useEffect, useState } from 'react';
import { NavLink, Outlet, useNavigate, useParams, useLocation } from 'react-router-dom';
import { api, capi } from '../api.js';
import { ConcursoCtx, useAuth } from '../context.jsx';
import { Spinner } from './ui.jsx';
import { useTheme } from '../theme.jsx';

const NAV = [
  ['', '▦', 'Dashboard'],
  ['cronograma', '🗓', 'Cronograma'],
  ['calendario', '📅', 'Calendário'],
  ['disciplinas', '📚', 'Disciplinas'],
  ['apostila', '📖', 'Apostila'],
  ['questoes', '✎', 'Banco de questões'],
  ['simulados', '⏱', 'Simulados'],
  ['revisoes', '↻', 'Revisões pendentes'],
  ['erros', '✗', 'Caderno de erros'],
  ['flashcards', '🃏', 'Flashcards'],
  ['assistente', '✦', 'Assistente IA'],
  ['relatorios', '📈', 'Relatórios'],
  ['edital', '📄', 'Edital'],
  ['configuracoes', '⚙', 'Configurações'],
];

export default function ConcursoLayout() {
  const { cid } = useParams();
  const nav = useNavigate();
  const loc = useLocation();
  const { user, setUser } = useAuth();
  const { theme, toggle } = useTheme();
  const [info, setInfo] = useState(null);
  const [error, setError] = useState(null);
  const [open, setOpen] = useState(false);
  const capiC = capi(cid);

  const reloadInfo = useCallback(async () => {
    try {
      setInfo(await capi(cid).get('/info'));
    } catch (e) {
      setError(e.message);
    }
  }, [cid]);

  useEffect(() => {
    setInfo(null);
    reloadInfo();
    localStorage.setItem('ultimoConcurso', cid);
  }, [cid, reloadInfo]);
  useEffect(() => setOpen(false), [loc.pathname]);

  // lembretes (notificações do navegador) uma vez por dia/concurso
  useEffect(() => {
    if (!info || typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
    const key = `notif-${cid}-${new Date().toDateString()}`;
    if (sessionStorage.getItem(key) || localStorage.getItem(key)) return;
    localStorage.setItem(key, '1');
    const n = info.settings.notificacoes || {};
    capi(cid).get('/dashboard').then((d) => {
      const msgs = [];
      if (n.revisoes && d.revisoesHoje) msgs.push(`${d.revisoesHoje} revisão(ões) para hoje`);
      if (n.atrasos && d.atrasadas) msgs.push(`${d.atrasadas} atividade(s) atrasada(s)`);
      if (n.simulados && d.hoje.some((i) => i.kind === 'simulado' && i.status !== 'concluido')) msgs.push('simulado programado para hoje');
      if (msgs.length) new Notification(`BANESTES – ${info.concurso.nome}`, { body: msgs.join(' · ') });
    }).catch(() => {});
  }, [info, cid]);

  if (error) return <div className="main"><div className="alert error">{error}</div></div>;
  if (!info) return <Spinner />;

  const logout = async () => {
    await api.post('/auth/logout');
    setUser(null);
    nav('/login');
  };

  return (
    <ConcursoCtx.Provider value={{ cid, api: capiC, info, reloadInfo }}>
      <div className="app">
        <div className="topbar">
          <button onClick={() => setOpen(true)} aria-label="Abrir menu">☰</button>
          <strong style={{ fontSize: '0.95rem' }}>{info.concurso.nome}</strong>
        </div>
        <aside className={`sidebar ${open ? 'open' : ''}`}>
          <div className="brand">
            BANESTES PREPARATÓRIO 2027
            <small>{info.concurso.nome}</small>
          </div>
          <nav aria-label="Navegação do concurso">
            {NAV.filter(([path]) => path !== 'apostila' || info.apostila).map(([path, icon, label]) => (
              <NavLink key={path} to={`/c/${cid}${path ? '/' + path : ''}`} end={!path}>
                <span aria-hidden="true" style={{ width: 18, textAlign: 'center' }}>{icon}</span>
                {label}
              </NavLink>
            ))}
          </nav>
          <div className="side-foot">
            <button onClick={() => nav('/')}>⇄ Trocar de concurso</button>
            <button onClick={toggle}>{theme === 'dark' ? '☀ Modo claro' : '☾ Modo escuro'}</button>
            <button onClick={logout}>⎋ Sair ({user.name.split(' ')[0]})</button>
          </div>
        </aside>
        {open && <div className="modal-back" style={{ zIndex: 35, background: 'rgba(0,0,0,.3)' }} onClick={() => setOpen(false)} />}
        <main className="main">
          <Outlet key={cid} />
        </main>
      </div>
    </ConcursoCtx.Provider>
  );
}
