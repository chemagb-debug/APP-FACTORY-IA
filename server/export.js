// Descarga del código fuente de una versión (ZIP) y enlaces firmados para la vista previa.
import archiver from 'archiver';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import { versionDir } from './storage.js';

// Secreto para firmar enlaces de vista previa (se crea una vez y se guarda en data/).
const secretFile = path.join(config.dataDir, 'secret.key');
let secret = process.env.APP_SECRET;
if (!secret) {
  if (!fs.existsSync(secretFile)) fs.writeFileSync(secretFile, crypto.randomBytes(32).toString('hex'), { mode: 0o600 });
  secret = fs.readFileSync(secretFile, 'utf8').trim();
}

export function previewToken(projectId, version, hours = 24 * 7) {
  const exp = Math.floor(Date.now() / 1000) + hours * 3600;
  const payload = `${projectId}.${version}.${exp}`;
  const sig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

export function verifyPreviewToken(token) {
  const parts = String(token).split('.');
  if (parts.length !== 4) return null;
  const [projectId, version, exp, sig] = parts;
  const expected = crypto.createHmac('sha256', secret).update(`${projectId}.${version}.${exp}`).digest('base64url');
  if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  if (Number(exp) < Date.now() / 1000) return null;
  return { projectId: Number(projectId), version: Number(version) };
}

export function streamZip(res, project, version) {
  const dir = versionDir(project.id, version);
  const slug = project.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9]+/g, '-').toLowerCase() || 'mi-app';
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', `attachment; filename="${slug}-v${version}.zip"`);
  const zip = archiver('zip', { zlib: { level: 9 } });
  zip.on('error', (e) => res.destroy(e));
  zip.pipe(res);
  zip.directory(dir, `${slug}/www`);
  zip.append(
    `${project.name} (versión ${version})\n\nCreada con APP FACTORY AI.\n\n` +
      'La carpeta www contiene la aplicación completa. Para probarla en un ordenador, abre www/index.html con el navegador.\n' +
      'Este mismo código es el que la plataforma empaqueta como APK/AAB de Android.\n',
    { name: `${slug}/LEEME.txt` },
  );
  zip.finalize();
}

// Firma genérica para enlaces de un uso concreto (p. ej. compilaciones): "propósito.id.caducidad.firma".
export function signToken(purpose, id, minutes) {
  const exp = Math.floor(Date.now() / 1000) + minutes * 60;
  const payload = `${purpose}.${id}.${exp}`;
  return `${payload}.${crypto.createHmac('sha256', secret).update(payload).digest('base64url')}`;
}
export function verifyToken(token, purpose) {
  const parts = String(token).split('.');
  if (parts.length !== 4 || parts[0] !== purpose) return null;
  const expected = crypto.createHmac('sha256', secret).update(parts.slice(0, 3).join('.')).digest('base64url');
  if (parts[3].length !== expected.length || !crypto.timingSafeEqual(Buffer.from(parts[3]), Buffer.from(expected))) return null;
  if (Number(parts[2]) < Date.now() / 1000) return null;
  return Number(parts[1]);
}

// Cifrado de datos sensibles en disco (claves de firma) con AES-256-GCM.
const encKey = crypto.createHash('sha256').update(`${secret}:claves-de-firma`).digest();
export function encrypt(buf) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', encKey, iv);
  const data = Buffer.concat([c.update(buf), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), data]);
}
export function decrypt(buf) {
  const d = crypto.createDecipheriv('aes-256-gcm', encKey, buf.subarray(0, 12));
  d.setAuthTag(buf.subarray(12, 28));
  return Buffer.concat([d.update(buf.subarray(28)), d.final()]);
}
