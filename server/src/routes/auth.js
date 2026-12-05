import { Router } from 'express';
import { get, run } from '../db.js';
import { hashPassword, verifyPassword, setSessionCookie, requireAuth, registrationOpen, COOKIE } from '../auth.js';
import { nowLocal } from '../services/dates.js';

const r = Router();

r.get('/status', async (req, res) => res.json({ registrationOpen: await registrationOpen() }));

r.post('/register', async (req, res) => {
  if (!(await registrationOpen())) return res.status(403).json({ error: 'Novos cadastros estão desativados nesta instalação. Entre com a conta existente.' });
  const { name, email, password } = req.body || {};
  if (!name?.trim() || !email?.trim() || !password) return res.status(400).json({ error: 'Preencha nome, e-mail e senha' });
  if (String(password).length < 8) return res.status(400).json({ error: 'A senha deve ter pelo menos 8 caracteres' });
  const em = String(email).trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(em)) return res.status(400).json({ error: 'E-mail inválido' });
  if (await get('SELECT 1 FROM users WHERE email = ?', em)) return res.status(409).json({ error: 'E-mail já cadastrado' });
  const out = await run('INSERT INTO users (name, email, password_hash, created_at) VALUES (?, ?, ?, ?)', name.trim(), em, hashPassword(password), nowLocal());
  setSessionCookie(res, Number(out.lastInsertRowid));
  res.json({ id: Number(out.lastInsertRowid), name: name.trim(), email: em });
});

r.post('/login', async (req, res) => {
  const { email, password } = req.body || {};
  const u = await get('SELECT * FROM users WHERE email = ?', String(email || '').trim().toLowerCase());
  if (!u || !verifyPassword(String(password || ''), u.password_hash)) return res.status(401).json({ error: 'E-mail ou senha incorretos' });
  setSessionCookie(res, u.id);
  res.json({ id: u.id, name: u.name, email: u.email });
});

r.post('/logout', async (req, res) => {
  res.clearCookie(COOKIE);
  res.json({ ok: true });
});

r.get('/me', requireAuth, (req, res) => res.json(req.user));

r.put('/me', requireAuth, async (req, res) => {
  const { name, password, currentPassword } = req.body || {};
  if (name?.trim()) await run('UPDATE users SET name = ? WHERE id = ?', name.trim(), req.user.id);
  if (password) {
    const u = await get('SELECT password_hash FROM users WHERE id = ?', req.user.id);
    if (!verifyPassword(String(currentPassword || ''), u.password_hash)) return res.status(400).json({ error: 'Senha atual incorreta' });
    if (String(password).length < 8) return res.status(400).json({ error: 'A nova senha deve ter pelo menos 8 caracteres' });
    await run('UPDATE users SET password_hash = ? WHERE id = ?', hashPassword(password), req.user.id);
  }
  res.json(await get('SELECT id, name, email FROM users WHERE id = ?', req.user.id));
});

export default r;
