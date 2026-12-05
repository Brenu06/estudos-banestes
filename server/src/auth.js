/**
 * Autenticação: senhas com scrypt + token assinado (HMAC-SHA256) em cookie httpOnly.
 */
import crypto from 'node:crypto';
import { get, getAppSecret } from './db.js';

// SESSION_SECRET (variável de ambiente) tem prioridade; sem ela, usa o segredo gerado e guardado no banco.
const secret = () => process.env.SESSION_SECRET || getAppSecret();
const TOKEN_TTL_MS = 1000 * 60 * 60 * 24 * 30; // 30 dias
export const COOKIE = 'bp_session';

export function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(pw, salt, 64);
  return `${salt.toString('hex')}:${hash.toString('hex')}`;
}
export function verifyPassword(pw, stored) {
  const [saltHex, hashHex] = stored.split(':');
  const hash = crypto.scryptSync(pw, Buffer.from(saltHex, 'hex'), 64);
  return crypto.timingSafeEqual(hash, Buffer.from(hashHex, 'hex'));
}

const b64 = (s) => Buffer.from(s).toString('base64url');
const sign = (data) => crypto.createHmac('sha256', secret()).update(data).digest('base64url');

export function createToken(userId) {
  const payload = b64(JSON.stringify({ uid: userId, exp: Date.now() + TOKEN_TTL_MS }));
  return `${payload}.${sign(payload)}`;
}
export function readToken(token) {
  if (!token || typeof token !== 'string') return null;
  const [payload, sig] = token.split('.');
  if (!payload || !sig) return null;
  const expected = sign(payload);
  if (expected.length !== sig.length || !crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(sig))) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString());
    if (data.exp < Date.now()) return null;
    return data.uid;
  } catch {
    return null;
  }
}

export function setSessionCookie(res, userId) {
  res.cookie(COOKIE, createToken(userId), {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production' && process.env.INSECURE_COOKIE !== '1',
    maxAge: TOKEN_TTL_MS,
  });
}

/**
 * Cadastro: livre enquanto não houver nenhum usuário (o primeiro é o dono).
 * Depois disso só com ALLOW_REGISTRATION=true.
 */
export async function registrationOpen() {
  if (String(process.env.ALLOW_REGISTRATION).toLowerCase() === 'true') return true;
  return !(await get('SELECT 1 FROM users LIMIT 1'));
}

/** Middleware: exige usuário autenticado. */
export async function requireAuth(req, res, next) {
  const uid = readToken(req.cookies?.[COOKIE]);
  const user = uid ? await get('SELECT id, name, email FROM users WHERE id = ?', uid) : null;
  if (!user) return res.status(401).json({ error: 'Não autenticado' });
  req.user = user;
  next();
}
