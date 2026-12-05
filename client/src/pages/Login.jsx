import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { useAuth } from '../context.jsx';

export default function Login() {
  const { setUser } = useAuth();
  const [mode, setMode] = useState('login');
  const [form, setForm] = useState({ name: '', email: '', password: '' });
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [canRegister, setCanRegister] = useState(true);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  useEffect(() => {
    api.get('/auth/status').then((s) => {
      setCanRegister(s.registrationOpen);
      // primeira vez (nenhuma conta ainda): já abre no cadastro
      setMode(s.registrationOpen ? 'register' : 'login');
    }).catch(() => {});
  }, []);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      setUser(await api.post(`/auth/${mode === 'login' ? 'login' : 'register'}`, form));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="home">
      <div className="home-inner" style={{ maxWidth: 440 }}>
        <div className="home-hero">
          <h1>BANESTES PREPARATÓRIO 2027</h1>
          <p>Sua preparação estratégica começa aqui.</p>
        </div>
        <form className="card stack" onSubmit={submit}>
          <h2 style={{ margin: 0 }}>{mode === 'login' ? 'Entrar' : 'Criar conta'}</h2>
          {mode === 'register' && (
            <label className="field"><span>Nome</span><input value={form.name} onChange={set('name')} required autoComplete="name" /></label>
          )}
          <label className="field"><span>E-mail</span><input type="email" value={form.email} onChange={set('email')} required autoComplete="email" /></label>
          <label className="field">
            <span>Senha</span>
            <input type="password" value={form.password} onChange={set('password')} required minLength={mode === 'register' ? 8 : undefined} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} />
          </label>
          {error && <div className="alert error">{error}</div>}
          <button className="primary" disabled={busy}>{busy ? 'Aguarde…' : mode === 'login' ? 'Entrar' : 'Criar conta'}</button>
          {canRegister ? (
            <button type="button" className="ghost" onClick={() => { setMode(mode === 'login' ? 'register' : 'login'); setError(null); }}>
              {mode === 'login' ? 'Não tem conta? Cadastre-se' : 'Já tem conta? Entrar'}
            </button>
          ) : (
            <p className="muted" style={{ fontSize: 13, margin: 0 }}>Novos cadastros estão desativados nesta instalação.</p>
          )}
        </form>
      </div>
    </div>
  );
}
