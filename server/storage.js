// Almacenamiento de proyectos en disco: archivos subidos y cada versión de la app.
// data/projects/<id>/uploads/...            fotos y documentos del usuario
// data/projects/<id>/versions/<n>/...       código fuente completo de la versión n
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import { db } from './db.js';

export const TEXT_EXT = new Set(['.html', '.css', '.js', '.json', '.txt', '.md', '.svg', '.webmanifest']);

export function projectDir(id) {
  return path.join(config.dataDir, 'projects', String(id));
}
export function uploadsDir(id) {
  return path.join(projectDir(id), 'uploads');
}
export function versionDir(id, n) {
  return path.join(projectDir(id), 'versions', String(n));
}

// Nombre seguro para un archivo que irá dentro de la app (assets/...).
export function safeAssetName(original, index) {
  const ext = path.extname(original).toLowerCase().replace(/[^.a-z0-9]/g, '') || '.png';
  const base = path
    .basename(original, path.extname(original))
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40);
  return `${base || 'imagen'}-${index}${ext}`;
}

export function listImageAssets(projectId) {
  const rows = db.prepare("SELECT * FROM assets WHERE project_id = ? AND kind = 'image' ORDER BY id").all(projectId);
  return rows.map((r, i) => ({ ...r, appPath: `assets/${safeAssetName(r.original_name, i + 1)}` }));
}

// Lee todos los archivos de texto de una versión (lo que la IA puede ver y editar).
export function readAppFiles(projectId, n) {
  const dir = versionDir(projectId, n);
  const files = {};
  if (!fs.existsSync(dir)) return files;
  const walk = (d) => {
    for (const entry of fs.readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (TEXT_EXT.has(path.extname(entry.name).toLowerCase())) {
        files[path.relative(dir, full).split(path.sep).join('/')] = fs.readFileSync(full, 'utf8');
      }
    }
  };
  walk(dir);
  return files;
}

export function listAllFiles(dir) {
  const out = [];
  const walk = (d) => {
    for (const entry of fs.readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, entry.name);
      if (entry.isDirectory()) walk(full);
      else out.push(path.relative(dir, full).split(path.sep).join('/'));
    }
  };
  if (fs.existsSync(dir)) walk(dir);
  return out;
}

// Comprueba que una ruta generada por la IA no se salga de la carpeta de la app.
export function isSafeRelPath(p) {
  if (!p || p.startsWith('/') || p.includes('\\') || p.includes('\0')) return false;
  const norm = path.posix.normalize(p);
  return !norm.startsWith('..') && norm === p && /^[A-Za-z0-9._\-/]+$/.test(p);
}

// Escribe una versión nueva: archivos de texto + imágenes del usuario en assets/.
export function writeVersion(projectId, n, files, { binaryFrom } = {}) {
  const dir = versionDir(projectId, n);
  fs.mkdirSync(dir, { recursive: true });
  // Copia binarios (imágenes, iconos) de la versión anterior si existe.
  if (binaryFrom) {
    const prev = versionDir(projectId, binaryFrom);
    for (const rel of listAllFiles(prev)) {
      if (TEXT_EXT.has(path.extname(rel).toLowerCase())) continue;
      fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
      fs.copyFileSync(path.join(prev, rel), path.join(dir, rel));
    }
  }
  // Imágenes subidas por el usuario.
  for (const asset of listImageAssets(projectId)) {
    const target = path.join(dir, asset.appPath);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(path.join(uploadsDir(projectId), asset.stored_name), target);
  }
  for (const [rel, content] of Object.entries(files)) {
    if (!isSafeRelPath(rel)) throw new Error(`Ruta de archivo no permitida: ${rel}`);
    const target = path.join(dir, rel);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content);
  }
  return dir;
}

export function deleteProjectFiles(projectId) {
  fs.rmSync(projectDir(projectId), { recursive: true, force: true });
}
