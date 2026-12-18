// Servidor principal de APP FACTORY AI.
// - Plataforma (API + interfaz) en PORT.
// - Vista previa de las apps generadas en PREVIEW_PORT: otro origen, para que el código generado
//   no pueda leer la sesión ni los datos de la plataforma.
import express from 'express';
import multer from 'multer';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { config, aiEnabled, buildsEnabled } from './config.js';
import { hooks, startBuild as startAndroidBuild, listBuilds, buildDir } from './builds.js';
import { db } from './db.js';
import { hashPassword, verifyPassword, createSession, destroySession, loadUser, requireUser, rateLimit } from './auth.js';
import { uploadsDir, versionDir, deleteProjectFiles, listAllFiles } from './storage.js';
import { startAnalysis, startBuild, startEdit, restoreVersion, aiModeForNewProject, isRunning } from './pipeline.js';
import { monthlySpend } from './ai/client.js';
import { previewToken, verifyPreviewToken, streamZip } from './export.js';

// PREVIEW_MODE=same: la vista previa se sirve en el mismo dominio (para alojamientos con un solo puerto,
// como Render). La app generada se aísla igualmente con la directiva "sandbox" (origen opaco).
const PREVIEW_SAME = process.env.PREVIEW_MODE === 'same';
const PREVIEW_PORT = Number(process.env.PREVIEW_PORT || config.port + 1);
const PREVIEW_ORIGIN = process.env.PREVIEW_ORIGIN || '';

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(express.json({ limit: '1mb' }));
app.use(loadUser);
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  next();
});
// Protección CSRF: toda petición que cambie algo debe venir de nuestra propia interfaz.
app.use('/api', (req, res, next) => {
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) && req.get('X-AFA') !== '1') {
    return res.status(403).json({ error: 'Petición no permitida.' });
  }
  next();
});

const upload = multer({
  storage: multer.diskStorage({
    destination: (req, _file, cb) => {
      const dir = path.join(config.dataDir, 'tmp');
      fs.mkdirSync(dir, { recursive: true });
      cb(null, dir);
    },
    filename: (_req, _file, cb) => cb(null, crypto.randomBytes(12).toString('hex')),
  }),
  limits: { fileSize: config.maxUploadMb * 1024 * 1024, files: 20 },
  fileFilter: (_req, file, cb) => {
    const okImage = /^image\/(png|jpeg|webp|gif|svg\+xml)$/.test(file.mimetype);
    const okDoc = /^(application\/pdf|text\/(plain|markdown|csv|html)|application\/json)$/.test(file.mimetype) || /\.(txt|md|csv|json|pdf)$/i.test(file.originalname);
    if (file.fieldname === 'images' ? okImage : okDoc) cb(null, true);
    else cb(new Error(`El archivo "${file.originalname}" no es de un tipo admitido.`));
  },
});
const uploadFields = upload.fields([{ name: 'images', maxCount: 10 }, { name: 'documents', maxCount: 10 }]);

function saveUploads(projectId, files = {}) {
  const dir = uploadsDir(projectId);
  fs.mkdirSync(dir, { recursive: true });
  const insert = db.prepare('INSERT INTO assets (project_id, kind, original_name, stored_name, mime, size) VALUES (?, ?, ?, ?, ?, ?)');
  for (const [field, kind] of [['images', 'image'], ['documents', 'document']]) {
    for (const f of files[field] || []) {
      const stored = `${kind}-${f.filename}`;
      fs.renameSync(f.path, path.join(dir, stored));
      // Multer entrega el nombre en latin1; lo pasamos a UTF-8 para conservar tildes.
      const name = Buffer.from(f.originalname, 'latin1').toString('utf8');
      insert.run(projectId, kind, name, stored, f.mimetype, f.size);
    }
  }
}

function ownProject(req, res) {
  const p = db.prepare('SELECT * FROM projects WHERE id = ? AND user_id = ?').get(Number(req.params.id), req.user.id);
  if (!p) res.status(404).json({ error: 'No encontramos ese proyecto.' });
  return p;
}

function previewUrl(req, projectId, version) {
  const base = PREVIEW_SAME ? '' : PREVIEW_ORIGIN || `${req.protocol}://${req.hostname}:${PREVIEW_PORT}`;
  return `${base}/p/${previewToken(projectId, version)}/index.html`;
}

// ---------- Estado general ----------
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, ai: aiEnabled(), builds: buildsEnabled(), models: aiEnabled() ? config.models : null, invite_required: Boolean(process.env.INVITE_CODE) });
});

// ---------- Cuentas ----------
app.post('/api/auth/register', rateLimit(10, 60_000), (req, res) => {
  const name = String(req.body.name || '').trim();
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '');
  if (!name || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return res.status(400).json({ error: 'Escribe tu nombre y un correo válido.' });
  if (password.length < 8) return res.status(400).json({ error: 'La contraseña debe tener al menos 8 caracteres.' });
  // Si se define INVITE_CODE, solo quien lo conozca puede crear cuenta (evita que extraños gasten tu IA).
  if (process.env.INVITE_CODE && String(req.body.invite || '').trim() !== process.env.INVITE_CODE) {
    return res.status(403).json({ error: 'El código de invitación no es correcto.' });
  }
  if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(email)) return res.status(409).json({ error: 'Ya existe una cuenta con ese correo.' });
  const { lastInsertRowid } = db.prepare('INSERT INTO users (email, name, password_hash) VALUES (?, ?, ?)').run(email, name, hashPassword(password));
  createSession(res, Number(lastInsertRowid));
  res.json({ ok: true });
});

app.post('/api/auth/login', rateLimit(10, 60_000), (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
  if (!user || !verifyPassword(String(req.body.password || ''), user.password_hash)) {
    return res.status(401).json({ error: 'Correo o contraseña incorrectos.' });
  }
  createSession(res, user.id);
  res.json({ ok: true });
});

app.post('/api/auth/logout', (req, res) => {
  destroySession(req, res);
  res.json({ ok: true });
});

app.get('/api/me', requireUser, (req, res) => {
  res.json({ user: req.user, usage: { spent_usd: monthlySpend(req.user.id), budget_usd: config.monthlyBudgetUsd }, ai: aiEnabled() });
});

// ---------- Proyectos ----------
app.get('/api/projects', requireUser, (req, res) => {
  const rows = db
    .prepare(`SELECT p.id, p.name, p.status, p.stage, p.progress, p.current_version, p.mode, p.created_at, p.updated_at,
       (SELECT stored_name FROM assets a WHERE a.project_id = p.id AND a.kind = 'image' ORDER BY a.id LIMIT 1) AS cover,
       (SELECT id FROM assets a WHERE a.project_id = p.id AND a.kind = 'image' ORDER BY a.id LIMIT 1) AS cover_id
       FROM projects p WHERE p.user_id = ? ORDER BY p.updated_at DESC`)
    .all(req.user.id);
  res.json({ projects: rows });
});

app.post('/api/projects', requireUser, (req, res) => {
  uploadFields(req, res, (err) => {
    if (err) return res.status(400).json({ error: err.message });
    const description = String(req.body.description || '').trim();
    if (description.length < 10) return res.status(400).json({ error: 'Cuéntanos un poco más sobre tu aplicación (al menos una frase).' });
    const { lastInsertRowid } = db
      .prepare('INSERT INTO projects (user_id, name, description, instructions, status, stage, mode) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(req.user.id, 'Nueva aplicación', description.slice(0, 20000), String(req.body.instructions || '').slice(0, 20000), 'analyzing', 'Estamos entendiendo tu idea', aiModeForNewProject());
    const id = Number(lastInsertRowid);
    saveUploads(id, req.files);
    startAnalysis(id);
    res.json({ id });
  });
});

app.get('/api/projects/:id', requireUser, (req, res) => {
  const p = ownProject(req, res);
  if (!p) return;
  const assets = db.prepare('SELECT id, kind, original_name, mime, size FROM assets WHERE project_id = ? ORDER BY id').all(p.id);
  const versions = db.prepare('SELECT number, summary, request, check_report, created_at FROM versions WHERE project_id = ? ORDER BY number DESC').all(p.id)
    .map((v) => ({ ...v, check_report: v.check_report ? JSON.parse(v.check_report) : null }));
  const messages = db.prepare('SELECT role, content, created_at FROM messages WHERE project_id = ? ORDER BY id').all(p.id);
  res.json({
    project: { ...p, analysis: p.analysis ? JSON.parse(p.analysis) : null, answers: p.answers ? JSON.parse(p.answers) : null, running: isRunning(p.id) },
    assets,
    versions,
    messages,
    preview_url: p.current_version ? previewUrl(req, p.id, p.current_version) : null,
    builds: listBuilds(p.id),
    builds_enabled: buildsEnabled(),
  });
});

app.post('/api/projects/:id/answers', requireUser, (req, res) => {
  const p = ownProject(req, res);
  if (!p) return;
  if (p.status !== 'needs_input') return res.status(409).json({ error: 'Este proyecto ya está en marcha.' });
  const answers = { ...(req.body.answers || {}), accepted_suggestions: req.body.accepted_suggestions || [], extra: String(req.body.extra || '').slice(0, 5000) };
  db.prepare('UPDATE projects SET answers = ? WHERE id = ?').run(JSON.stringify(answers), p.id);
  startBuild(p.id);
  res.json({ ok: true });
});

app.post('/api/projects/:id/assets', requireUser, (req, res) => {
  const p = ownProject(req, res);
  if (!p) return;
  uploadFields(req, res, (err) => {
    if (err) return res.status(400).json({ error: err.message });
    saveUploads(p.id, req.files);
    res.json({ ok: true });
  });
});

app.get('/api/projects/:id/assets/:assetId', requireUser, (req, res) => {
  const p = ownProject(req, res);
  if (!p) return;
  const a = db.prepare('SELECT * FROM assets WHERE id = ? AND project_id = ?').get(Number(req.params.assetId), p.id);
  if (!a) return res.status(404).end();
  res.setHeader('Content-Type', a.mime === 'image/svg+xml' ? 'text/plain' : a.mime);
  res.setHeader('Content-Security-Policy', "default-src 'none'");
  res.sendFile(path.join(uploadsDir(p.id), a.stored_name));
});

app.post('/api/projects/:id/chat', requireUser, (req, res) => {
  const p = ownProject(req, res);
  if (!p) return;
  const message = String(req.body.message || '').trim();
  if (!message) return res.status(400).json({ error: 'Escribe qué quieres cambiar.' });
  if (!p.current_version) return res.status(409).json({ error: 'Tu aplicación aún se está construyendo.' });
  if (!startEdit(p.id, message.slice(0, 5000))) return res.status(409).json({ error: 'Espera a que termine el cambio anterior.' });
  res.json({ ok: true });
});

app.post('/api/projects/:id/retry', requireUser, (req, res) => {
  const p = ownProject(req, res);
  if (!p) return;
  if (p.status !== 'error') return res.status(409).json({ error: 'No hay nada que reintentar.' });
  const started = !p.analysis ? startAnalysis(p.id) : p.current_version ? (db.prepare("UPDATE projects SET status='ready', error=NULL, stage='Tu aplicación está lista', progress=100 WHERE id=?").run(p.id), true) : startBuild(p.id);
  res.json({ ok: Boolean(started) });
});

app.post('/api/projects/:id/versions/:n/restore', requireUser, (req, res) => {
  const p = ownProject(req, res);
  if (!p) return;
  const n = Number(req.params.n);
  if (!db.prepare('SELECT 1 FROM versions WHERE project_id = ? AND number = ?').get(p.id, n)) return res.status(404).json({ error: 'Esa versión no existe.' });
  if (!restoreVersion(p.id, n)) return res.status(409).json({ error: 'Espera a que termine el trabajo en curso.' });
  res.json({ ok: true });
});

app.get('/api/projects/:id/download', requireUser, (req, res) => {
  const p = ownProject(req, res);
  if (!p) return;
  const v = Number(req.query.version || p.current_version);
  if (!v || !fs.existsSync(versionDir(p.id, v))) return res.status(404).json({ error: 'Aún no hay ninguna versión para descargar.' });
  streamZip(res, p, v);
});

// ---------- Fase 5: APK y AAB ----------
app.post('/api/projects/:id/builds', requireUser, async (req, res) => {
  const p = ownProject(req, res);
  if (!p) return;
  try {
    res.json({ id: await startAndroidBuild(p) });
  } catch (e) {
    res.status(409).json({ error: e.message });
  }
});

app.get('/api/projects/:id/builds/:bid/:kind(apk|aab)', requireUser, (req, res) => {
  const p = ownProject(req, res);
  if (!p) return;
  const b = db.prepare("SELECT * FROM builds WHERE id = ? AND project_id = ? AND status = 'ok'").get(Number(req.params.bid), p.id);
  const file = b && path.join(buildDir(p.id, b.id), `app.${req.params.kind}`);
  if (!file || !fs.existsSync(file)) return res.status(404).json({ error: 'Ese archivo ya no está disponible.' });
  const slug = p.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9]+/g, '-').toLowerCase() || 'mi-app';
  res.setHeader('Content-Type', req.params.kind === 'apk' ? 'application/vnd.android.package-archive' : 'application/octet-stream');
  res.download(file, `${slug}-${b.version_name}.${req.params.kind}`);
});

app.delete('/api/projects/:id', requireUser, (req, res) => {
  const p = ownProject(req, res);
  if (!p) return;
  if (isRunning(p.id)) return res.status(409).json({ error: 'Espera a que termine el trabajo en curso.' });
  db.prepare('DELETE FROM projects WHERE id = ?').run(p.id);
  deleteProjectFiles(p.id);
  res.json({ ok: true });
});

// Enlaces firmados que usa el servidor de compilación (GitHub Actions).
app.use('/hooks', hooks);

// ---------- Vista previa en el mismo dominio (modo PREVIEW_MODE=same) ----------
if (PREVIEW_SAME) app.get('/p/:token/*', servePreview);

// ---------- Interfaz ----------
app.use(express.static(config.publicDir, { extensions: ['html'] }));
app.get(/^\/(?!api\/).*/, (_req, res) => res.sendFile(path.join(config.publicDir, 'index.html')));

app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(500).json({ error: 'Error inesperado del servidor.' });
});

// ---------- Servidor de vista previa (origen separado) ----------
const preview = express();
preview.disable('x-powered-by');
preview.get('/p/:token/*', servePreview);
// En un documento aislado (sandbox) el navegador bloquea localStorage. Este pequeño sustituto guarda
// los datos en window.name, que se conserva al recargar la vista previa, para que la app funcione igual.
const STORAGE_SHIM = `<script>(function(){try{window.localStorage.getItem('x');return}catch(e){}
var K='__afa__',d={};try{d=JSON.parse(window.name||'{}')[K]||{}}catch(e){}
function save(){var o={};try{o=JSON.parse(window.name||'{}')}catch(e){}o[K]=d;window.name=JSON.stringify(o)}
function mk(p){var m=p?d:{};return{getItem:function(k){return Object.prototype.hasOwnProperty.call(m,k)?m[k]:null},setItem:function(k,v){m[k]=String(v);if(p)save()},removeItem:function(k){delete m[k];if(p)save()},clear:function(){for(var k in m)delete m[k];if(p)save()},key:function(i){return Object.keys(m)[i]||null},get length(){return Object.keys(m).length}}}
try{Object.defineProperty(window,'localStorage',{value:mk(true),configurable:true});Object.defineProperty(window,'sessionStorage',{value:mk(false),configurable:true})}catch(e){}})();</script>`;

function servePreview(req, res) {
  const info = verifyPreviewToken(req.params.token);
  if (!info) return res.status(403).send('Enlace de vista previa caducado. Vuelve a abrirlo desde APP FACTORY AI.');
  const dir = versionDir(info.projectId, info.version);
  const rel = req.params[0] || 'index.html';
  const full = path.resolve(dir, rel);
  if (!full.startsWith(dir + path.sep) || !fs.existsSync(full) || !fs.statSync(full).isFile()) return res.status(404).send('No encontrado');
  // La app generada no puede conectarse a ningún servidor externo.
  let csp = "default-src 'self' 'unsafe-inline' data: blob:; connect-src 'self'; frame-ancestors *";
  if (PREVIEW_SAME) csp += '; sandbox allow-scripts allow-forms allow-modals allow-popups allow-downloads';
  res.setHeader('Content-Security-Policy', csp);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'no-store');
  if (PREVIEW_SAME && rel.endsWith('.html')) {
    const html = fs.readFileSync(full, 'utf8');
    const i = html.search(/<head[^>]*>/i);
    const out = i === -1 ? STORAGE_SHIM + html : html.replace(/<head[^>]*>/i, (m) => m + STORAGE_SHIM);
    return res.type('html').send(out);
  }
  res.sendFile(full);
}

export function start() {
  const main = app.listen(config.port, () => {
    console.log(`APP FACTORY AI en http://localhost:${config.port}`);
    console.log(PREVIEW_SAME ? 'Vista previa en el mismo dominio (/p/...)' : `Vista previa en el puerto ${PREVIEW_PORT}`);
    console.log(aiEnabled() ? `IA activada (${config.models.code})` : 'IA NO configurada: se usará el modo plantilla. Define ANTHROPIC_API_KEY para activarla.');
  });
  const prev = PREVIEW_SAME ? null : preview.listen(PREVIEW_PORT);
  return { main, prev };
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) start();
export { app, preview, listAllFiles };
