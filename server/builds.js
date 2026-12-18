// Fase 5: fabricar APK y AAB. La plataforma pide a GitHub Actions que compile (allí sí hay Android SDK),
// y el workflow devuelve los archivos por un enlace firmado. Ver .github/workflows/build-android.yml.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import multer from 'multer';
import { config, buildsEnabled } from './config.js';
import { db } from './db.js';
import { projectDir, versionDir } from './storage.js';
import { signToken, verifyToken, encrypt, decrypt, streamZip } from './export.js';

const BUILD_TIMEOUT_MIN = 45;

export function buildDir(projectId, buildId) {
  return path.join(projectDir(projectId), 'builds', String(buildId));
}

function appIdFor(p) {
  return `com.appfactory.u${p.user_id}p${p.id}`;
}

export function listBuilds(projectId) {
  // Las compilaciones que llevan demasiado tiempo sin respuesta se dan por fallidas.
  db.prepare(`UPDATE builds SET status='failed', error='La compilación no respondió a tiempo. Vuelve a intentarlo.', finished_at=datetime('now')
    WHERE project_id = ? AND status='queued' AND created_at < datetime('now', ?)`).run(projectId, `-${BUILD_TIMEOUT_MIN} minutes`);
  return db.prepare('SELECT id, version, version_code, version_name, status, error, created_at, finished_at FROM builds WHERE project_id = ? ORDER BY id DESC LIMIT 10').all(projectId)
    .map((b) => ({ ...b, has_apk: b.status === 'ok' && fs.existsSync(path.join(buildDir(projectId, b.id), 'app.apk')) }));
}

export async function startBuild(project) {
  if (!buildsEnabled()) throw new Error('La compilación Android aún no está configurada en el servidor.');
  if (!project.current_version) throw new Error('Tu aplicación aún no tiene ninguna versión.');
  const running = db.prepare("SELECT 1 FROM builds WHERE project_id = ? AND status='queued' AND created_at > datetime('now', ?)").get(project.id, `-${BUILD_TIMEOUT_MIN} minutes`);
  if (running) throw new Error('Ya se está fabricando tu aplicación. Espera a que termine.');

  const code = (db.prepare('SELECT MAX(version_code) AS c FROM builds WHERE project_id = ?').get(project.id).c || 0) + 1;
  const name = `1.0.${code}`;
  const { lastInsertRowid } = db.prepare("INSERT INTO builds (project_id, version, version_code, version_name, status) VALUES (?, ?, ?, ?, 'queued')")
    .run(project.id, project.current_version, code, name);
  const id = Number(lastInsertRowid);

  // Clave de firma del proyecto: se crea una sola vez y se reutiliza en todas las versiones.
  if (!db.prepare('SELECT 1 FROM signing_keys WHERE project_id = ?').get(project.id)) {
    db.prepare('INSERT INTO signing_keys (project_id, alias, password_enc) VALUES (?, ?, ?)')
      .run(project.id, 'upload', encrypt(Buffer.from(crypto.randomBytes(24).toString('base64url'))));
  }

  const base = config.publicUrl;
  const inputs = {
    build_id: `p${project.id}-b${id}`,
    source_url: `${base}/hooks/build/${signToken('src', id, 60)}/source`,
    key_url: `${base}/hooks/build/${signToken('key', id, 60)}/key`,
    upload_url: `${base}/hooks/build/${signToken('up', id, BUILD_TIMEOUT_MIN + 15)}/upload`,
    app_id: appIdFor(project),
    app_name: project.name.slice(0, 50),
    version_code: String(code),
    version_name: name,
  };
  const res = await fetch(`${process.env.GITHUB_API_URL || 'https://api.github.com'}/repos/${config.githubBuildRepo}/actions/workflows/build-android.yml/dispatches`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${config.githubBuildToken}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'app-factory-ai',
    },
    body: JSON.stringify({ ref: 'main', inputs }),
  });
  if (!res.ok) {
    const detail = await res.text();
    console.error('GitHub dispatch', res.status, detail);
    db.prepare("UPDATE builds SET status='failed', error=?, finished_at=datetime('now') WHERE id = ?")
      .run(`No se pudo iniciar la compilación (GitHub respondió ${res.status}). Revisa GITHUB_BUILD_TOKEN.`, id);
    throw new Error('No se pudo iniciar la compilación. Revisa la configuración del servidor.');
  }
  return id;
}

// ---------- Enlaces que usa el workflow (sin sesión; protegidos por firma) ----------
export const hooks = express.Router();
const upload = multer({ dest: path.join(config.dataDir, 'tmp'), limits: { fileSize: 200 * 1024 * 1024 } });

function getBuild(id) {
  return id ? db.prepare('SELECT b.*, p.name, p.user_id FROM builds b JOIN projects p ON p.id = b.project_id WHERE b.id = ?').get(id) : null;
}

hooks.get('/build/:token/source', (req, res) => {
  const b = getBuild(verifyToken(req.params.token, 'src'));
  if (!b || !fs.existsSync(versionDir(b.project_id, b.version))) return res.status(404).send('No encontrado');
  streamZip(res, { id: b.project_id, name: b.name }, b.version);
});

// La clave solo se puede descargar UNA vez por compilación.
hooks.get('/build/:token/key', (req, res) => {
  const b = getBuild(verifyToken(req.params.token, 'key'));
  if (!b || b.key_fetched || b.status !== 'queued') return res.status(404).send('No encontrado');
  db.prepare('UPDATE builds SET key_fetched = 1 WHERE id = ?').run(b.id);
  const k = db.prepare('SELECT * FROM signing_keys WHERE project_id = ?').get(b.project_id);
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    alias: k.alias,
    password: decrypt(Buffer.from(k.password_enc)).toString(),
    exists: Boolean(k.keystore_enc),
    keystore_b64: k.keystore_enc ? decrypt(Buffer.from(k.keystore_enc)).toString('base64') : null,
  });
});

hooks.post('/build/:token/upload', upload.fields([{ name: 'apk' }, { name: 'aab' }, { name: 'keystore' }, { name: 'log' }]), (req, res) => {
  const files = req.files || {};
  const cleanup = () => Object.values(files).flat().forEach((f) => fs.rmSync(f.path, { force: true }));
  const b = getBuild(verifyToken(req.params.token, 'up'));
  if (!b || b.status !== 'queued') { cleanup(); return res.status(404).send('No encontrado'); }
  if (req.body.status === 'ok' && files.apk && files.aab) {
    const dir = buildDir(b.project_id, b.id);
    fs.mkdirSync(dir, { recursive: true });
    fs.renameSync(files.apk[0].path, path.join(dir, 'app.apk'));
    fs.renameSync(files.aab[0].path, path.join(dir, 'app.aab'));
    if (files.keystore) {
      const k = db.prepare('SELECT keystore_enc FROM signing_keys WHERE project_id = ?').get(b.project_id);
      if (!k.keystore_enc) db.prepare('UPDATE signing_keys SET keystore_enc = ? WHERE project_id = ?').run(encrypt(fs.readFileSync(files.keystore[0].path)), b.project_id);
    }
    db.prepare("UPDATE builds SET status='ok', finished_at=datetime('now') WHERE id = ?").run(b.id);
  } else {
    const log = files.log ? fs.readFileSync(files.log[0].path, 'utf8').slice(-4000) : '';
    console.error(`[compilación ${b.id}] falló:\n${log}`);
    db.prepare("UPDATE builds SET status='failed', error=?, finished_at=datetime('now') WHERE id = ?")
      .run('La compilación ha fallado. Vuelve a intentarlo; si se repite, avisa al administrador.', b.id);
  }
  cleanup();
  res.json({ ok: true });
});
