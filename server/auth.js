// Usuarios y sesiones: contraseñas con scrypt, sesión en cookie httpOnly.
import crypto from 'node:crypto';
import { db } from './db.js';
import { config } from './config.js';

const SESSION_DAYS = 30;

export function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 64);
  return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
}

export function verifyPassword(password, stored) {
  const [, saltHex, hashHex] = stored.split('$');
  const hash = crypto.scryptSync(password, Buffer.from(saltHex, 'hex'), 64);
  return crypto.timingSafeEqual(hash, Buffer.from(hashHex, 'hex'));
}

export function createSession(res, userId) {
  const token = crypto.randomBytes(32).toString('hex');
  const expires = new Date(Date.now() + SESSION_DAYS * 864e5);
  db.prepare('INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)').run(token, userId, expires.toISOString());
  res.cookie('afa_session', token, { httpOnly: true, sameSite: 'lax', secure: config.secureCookies, expires });
}

export function destroySession(req, res) {
  const token = readCookie(req, 'afa_session');
  if (token) db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
  res.clearCookie('afa_session');
}

function readCookie(req, name) {
  const header = req.headers.cookie || '';
  for (const part of header.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return decodeURIComponent(v.join('='));
  }
  return null;
}

export function loadUser(req, _res, next) {
  const token = readCookie(req, 'afa_session');
  if (token) {
    const row = db
      .prepare('SELECT u.id, u.email, u.name, s.expires_at FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ?')
      .get(token);
    if (row && new Date(row.expires_at) > new Date()) req.user = { id: row.id, email: row.email, name: row.name };
  }
  next();
}

export function requireUser(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Necesitas iniciar sesión.' });
  next();
}

// Límite simple de intentos para login/registro (por IP).
const attempts = new Map();
export function rateLimit(max, windowMs) {
  return (req, res, next) => {
    const key = `${req.ip}:${req.path}`;
    const now = Date.now();
    const list = (attempts.get(key) || []).filter((t) => now - t < windowMs);
    if (list.length >= max) return res.status(429).json({ error: 'Demasiados intentos. Espera un momento.' });
    list.push(now);
    attempts.set(key, list);
    next();
  };
}
