// "Estamos comprobando que todo funciona": pruebas automáticas de cada versión.
// 1) Revisión estática (archivos obligatorios, sintaxis JS, manifest, rutas, recursos externos).
// 2) Prueba en un navegador simulado (jsdom): abre la app, recorre las pantallas y pulsa los botones,
//    registrando cualquier error de JavaScript y botones sin ninguna acción asociada.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { JSDOM, VirtualConsole, ResourceLoader } from 'jsdom';
import { listAllFiles } from './storage.js';

const REQUIRED = ['index.html', 'styles.css', 'app.js', 'manifest.json'];

class LocalLoader extends ResourceLoader {
  constructor(dir, errors) {
    super();
    this.dir = dir;
    this.errors = errors;
  }
  fetch(url) {
    const u = new URL(url);
    if (u.hostname !== 'app.local') {
      this.errors.push(`La app intenta cargar algo de internet (${u.hostname}); no funcionará sin conexión.`);
      return Promise.resolve(Buffer.from(''));
    }
    const rel = decodeURIComponent(u.pathname.replace(/^\//, ''));
    const full = path.join(this.dir, rel);
    if (!full.startsWith(this.dir) || !fs.existsSync(full)) {
      this.errors.push(`Falta el archivo "${rel}" que usa la app.`);
      return Promise.resolve(Buffer.from(''));
    }
    return Promise.resolve(fs.readFileSync(full));
  }
}

function staticChecks(dir) {
  const errors = [];
  const warnings = [];
  const files = listAllFiles(dir);
  for (const f of REQUIRED) if (!files.includes(f)) errors.push(`Falta el archivo obligatorio ${f}.`);

  for (const f of files.filter((f) => f.endsWith('.js'))) {
    try {
      new vm.Script(fs.readFileSync(path.join(dir, f), 'utf8'), { filename: f });
    } catch (e) {
      errors.push(`Error de sintaxis en ${f}: ${e.message}`);
    }
  }
  if (files.includes('manifest.json')) {
    try {
      const m = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
      for (const k of ['name', 'short_name', 'start_url', 'display', 'icons']) if (!m[k]) errors.push(`manifest.json no tiene "${k}".`);
      for (const icon of m.icons || []) if (icon.src && !files.includes(icon.src)) errors.push(`El icono ${icon.src} del manifest no existe.`);
    } catch (e) {
      errors.push(`manifest.json no es válido: ${e.message}`);
    }
  }
  for (const f of files.filter((f) => /\.(html|css|js)$/.test(f))) {
    const src = fs.readFileSync(path.join(dir, f), 'utf8');
    const ext = src.match(/(?:src|href)\s*=\s*["'](https?:)?\/\/[^"']+["']|@import\s+url\(["']?https?:|fetch\(\s*["']https?:/g);
    if (ext) warnings.push(`${f} hace referencia a recursos de internet: ${ext.slice(0, 2).join(', ')}`);
  }
  return { errors, warnings, files };
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function runtimeChecks(dir) {
  const errors = [];
  const warnings = [];
  const stats = { screens: 0, clicks: 0 };
  const virtualConsole = new VirtualConsole();
  const seen = new Set();
  const pushErr = (msg) => {
    const m = String(msg).split('\n')[0].slice(0, 300);
    if (!seen.has(m)) { seen.add(m); errors.push(m); }
  };
  virtualConsole.on('jsdomError', (e) => {
    const msg = e?.detail?.message || e?.message || String(e);
    if (/Not implemented|Could not parse CSS/.test(msg)) return; // limitaciones del navegador simulado
    pushErr(`Error de JavaScript: ${msg}`);
  });
  virtualConsole.on('error', (...args) => pushErr(`Error en consola: ${args.map(String).join(' ')}`));

  const html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');
  const listeners = new WeakMap();
  const loader = new LocalLoader(dir, errors);
  const dom = new JSDOM(html, {
    url: 'http://app.local/index.html',
    runScripts: 'dangerously',
    resources: loader,
    pretendToBeVisual: true,
    virtualConsole,
    beforeParse(window) {
      window.alert = () => {};
      window.confirm = () => true;
      window.prompt = () => 'prueba';
      window.scrollTo = () => {};
      window.matchMedia = window.matchMedia || (() => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} }));
      window.Notification = class { static permission = 'default'; static requestPermission() { return Promise.resolve('denied'); } };
      if (!window.crypto?.subtle) window.crypto = globalThis.crypto;
      window.navigator.vibrate = () => true;
      const orig = window.EventTarget.prototype.addEventListener;
      window.EventTarget.prototype.addEventListener = function (type, fn, opts) {
        if (!listeners.has(this)) listeners.set(this, new Set());
        listeners.get(this).add(type);
        return orig.call(this, type, fn, opts);
      };
    },
  });
  const { window } = dom;
  await new Promise((resolve) => {
    if (window.document.readyState === 'complete') resolve();
    else window.addEventListener('load', resolve);
    setTimeout(resolve, 5000);
  });
  await wait(150);

  const doc = window.document;
  const hasHandler = (el) => {
    for (let n = el; n; n = n.parentNode || (n === doc ? window : null)) {
      const set = listeners.get(n);
      if (set && (set.has('click') || set.has('pointerdown') || set.has('touchstart') || set.has('mousedown') || set.has('pointerup'))) return true;
      if (n.getAttribute && n.getAttribute('onclick')) return true;
      if (n === window) break;
    }
    if (el.tagName === 'A' && el.getAttribute('href')) return true;
    const form = el.closest && el.closest('form');
    if (form && (el.type === 'submit' || el.getAttribute('type') === null) && (listeners.get(form)?.has('submit') || form.getAttribute('onsubmit') || form.getAttribute('action'))) return true;
    if (el.tagName === 'LABEL' || el.tagName === 'SUMMARY') return true;
    return false;
  };

  // Pantallas: enlaces internos con hash + la inicial.
  const routes = new Set(['']);
  const collectRoutes = () => doc.querySelectorAll('a[href^="#"]').forEach((a) => { const h = a.getAttribute('href'); if (h.length > 1) routes.add(h); });
  collectRoutes();
  const dead = new Set();
  const go = async (hash) => {
    window.location.hash = hash || '#';
    await wait(40);
  };
  const sel = 'button, a[href], [role="button"], [data-action], input[type="checkbox"], input[type="radio"]';
  for (const route of [...routes].slice(0, 15)) {
    await go(route);
    stats.screens++;
    collectRoutes();
    const count = Math.min(doc.querySelectorAll(sel).length, 30);
    for (let i = 0; i < count; i++) {
      await go(route);
      const el = doc.querySelectorAll(sel)[i];
      if (!el || el.disabled) continue;
      if (el.tagName === 'BUTTON' && !hasHandler(el)) {
        const label = (el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 40);
        dead.add(`"${label || 'sin texto'}" en ${route || 'la pantalla inicial'}`);
      }
      // Rellena formularios para que los envíos no fallen solo por validación.
      const form = el.closest('form');
      if (form) {
        form.querySelectorAll('input:not([type=checkbox]):not([type=radio]):not([type=file]), textarea').forEach((inp) => {
          if (!inp.value) inp.value = inp.type === 'number' ? '1' : inp.type === 'email' ? 'prueba@ejemplo.com' : inp.type === 'date' ? '2025-01-01' : inp.type === 'time' ? '10:00' : inp.type === 'password' ? 'Clave123!' : 'Prueba';
        });
      }
      try {
        el.click();
        stats.clicks++;
      } catch (e) {
        pushErr(`Error al pulsar un botón: ${e.message}`);
      }
      await wait(25);
    }
  }
  if (dead.size) warnings.push(`Botones que no hacen nada: ${[...dead].slice(0, 6).join('; ')}`);
  window.close();
  return { errors, warnings, stats };
}

export async function checkApp(dir) {
  const s = staticChecks(dir);
  let r = { errors: [], warnings: [], stats: { screens: 0, clicks: 0 } };
  if (s.files.includes('index.html')) {
    try {
      r = await runtimeChecks(dir);
    } catch (e) {
      r.errors.push(`No se pudo abrir la app para probarla: ${e.message}`);
    }
  }
  const errors = [...s.errors, ...r.errors];
  const warnings = [...s.warnings, ...r.warnings];
  return { ok: errors.length === 0, errors, warnings, stats: r.stats, files: s.files.length };
}
