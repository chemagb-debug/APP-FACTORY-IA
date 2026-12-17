// MODO PLANTILLA (sin clave de IA).
// No es inteligencia artificial: genera una app básica pero 100% funcional (lista de elementos con
// búsqueda, favoritos, edición y ajustes) personalizada con el nombre, colores y logotipo del usuario.
// Sirve para probar toda la plataforma de punta a punta antes de configurar la IA.

const PALETTES = [
  { words: ['restaurante', 'comida', 'receta', 'cocina', 'café', 'cafe', 'pizza'], primary: '#e4572e', accent: '#ffc914', background: '#1b1414' },
  { words: ['salud', 'médico', 'medico', 'clínica', 'clinica', 'farmacia', 'medicina'], primary: '#2bb3a3', accent: '#7dd3fc', background: '#0d1b1e' },
  { words: ['deporte', 'gimnasio', 'entreno', 'fitness', 'correr', 'fútbol', 'futbol'], primary: '#22c55e', accent: '#facc15', background: '#0b1410' },
  { words: ['tienda', 'producto', 'venta', 'catálogo', 'catalogo', 'compra'], primary: '#8b5cf6', accent: '#f472b6', background: '#120f1d' },
  { words: ['viaje', 'turismo', 'hotel', 'ruta'], primary: '#0ea5e9', accent: '#fbbf24', background: '#0a1420' },
  { words: ['niño', 'nino', 'colegio', 'escuela', 'estudio', 'clase'], primary: '#f97316', accent: '#38bdf8', background: '#161210' },
];
const COLOR_WORDS = {
  rojo: '#ef4444', azul: '#3b82f6', verde: '#22c55e', amarillo: '#eab308', naranja: '#f97316', morado: '#8b5cf6',
  violeta: '#8b5cf6', rosa: '#ec4899', negro: '#111827', gris: '#6b7280', turquesa: '#14b8a6', dorado: '#d4a017', blanco: '#f3f4f6',
};

function pickPalette(text) {
  const t = text.toLowerCase();
  for (const p of PALETTES) if (p.words.some((w) => t.includes(w))) return { primary: p.primary, accent: p.accent, background: p.background };
  return { primary: '#4f7cff', accent: '#a855f7', background: '#0b1020' };
}

function guessName(description) {
  const quoted = /[«"“']([^«»"“”']{2,30})[»"”']/.exec(description);
  if (quoted) return quoted[1].trim();
  const called = /(?:llamad[ao]|se llame|nombre(?: de)?)\s+([A-ZÁÉÍÓÚÑ0-9][\wÁÉÍÓÚÑáéíóúñ]*(?:\s+[A-ZÁÉÍÓÚÑ0-9][\wÁÉÍÓÚÑáéíóúñ]*){0,2})/.exec(description);
  if (called) return called[1].trim();
  const words = description.replace(/[^\wÁÉÍÓÚÑáéíóúñ\s]/g, ' ').split(/\s+/).filter((w) => w.length > 4);
  return words.length ? `Mi ${words[0].toLowerCase()}` : 'Mi aplicación';
}

function guessItemWord(description) {
  const t = description.toLowerCase();
  const map = [
    ['receta', 'receta', 'recetas'], ['producto', 'producto', 'productos'], ['cliente', 'cliente', 'clientes'],
    ['tarea', 'tarea', 'tareas'], ['contacto', 'contacto', 'contactos'], ['libro', 'libro', 'libros'],
    ['cita', 'cita', 'citas'], ['gasto', 'gasto', 'gastos'], ['ejercicio', 'ejercicio', 'ejercicios'],
    ['evento', 'evento', 'eventos'], ['nota', 'nota', 'notas'], ['plato', 'plato', 'platos'],
  ];
  for (const [k, s, p] of map) if (t.includes(k)) return { singular: s, plural: p };
  return { singular: 'elemento', plural: 'elementos' };
}

export function templateAnalysis(description) {
  const name = guessName(description);
  const words = guessItemWord(description);
  return {
    app_name: name,
    tagline: description.split(/[.\n]/)[0].slice(0, 90),
    summary_for_user:
      `Vamos a crear "${name}", una app para gestionar tus ${words.plural}: podrás añadirlos, buscarlos, marcarlos como favoritos, editarlos y borrarlos. ` +
      'Se guardan en tu teléfono y funcionan sin internet.',
    screens: [
      { name: 'Inicio', purpose: `Lista de ${words.plural} con buscador` },
      { name: 'Nuevo', purpose: `Formulario para añadir o editar ${words.plural}` },
      { name: 'Favoritos', purpose: `Tus ${words.plural} marcados con estrella` },
      { name: 'Ajustes', purpose: 'Información de la app y borrar datos' },
    ],
    features: [`Añadir, editar y borrar ${words.plural}`, 'Buscador', 'Favoritos', 'Datos guardados en el teléfono'],
    data: [`${words.plural} con título, descripción y fecha`],
    style: { ...pickPalette(description), mood: 'moderno y limpio' },
    questions: [],
    suggestions: [],
    limitations: [
      'Modo plantilla: la plataforma está funcionando sin clave de IA, así que se usa una app base personalizada. Con la IA activada la app se diseña a medida de tu idea.',
    ],
    item_words: words,
  };
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

export function templateFiles(plan, { logoPath } = {}) {
  const { app_name: name, tagline, style } = plan;
  const words = plan.item_words || { singular: 'elemento', plural: 'elementos' };
  const scale = plan.button_scale || 1;
  const storageKey = 'app_' + name.toLowerCase().replace(/[^a-z0-9]+/g, '_');
  const icon = logoPath || 'assets/icon.svg';
  const files = {};

  files['index.html'] = `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <meta name="theme-color" content="${style.primary}">
  <title>${esc(name)}</title>
  <link rel="manifest" href="manifest.json">
  <link rel="icon" href="${icon}">
  <link rel="stylesheet" href="styles.css">
</head>
<body>
  <header class="top">
    <img class="logo" src="${icon}" alt="">
    <div><h1>${esc(name)}</h1><p class="tag">${esc(tagline)}</p></div>
  </header>
  <main id="view"></main>
  <nav class="tabs">
    <a href="#inicio" data-tab="inicio">Inicio</a>
    <a href="#nuevo" data-tab="nuevo">Añadir</a>
    <a href="#favoritos" data-tab="favoritos">Favoritos</a>
    <a href="#ajustes" data-tab="ajustes">Ajustes</a>
  </nav>
  <div id="toast" class="toast" hidden></div>
  <script src="app.js"></script>
</body>
</html>
`;

  files['styles.css'] = `:root{--primary:${style.primary};--accent:${style.accent};--bg:${style.background};--card:rgba(255,255,255,.06);--text:#f5f7ff;--muted:#a9b1c7;--scale:${scale}}
*{box-sizing:border-box}
body{margin:0;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;background:var(--bg);color:var(--text);min-height:100vh;padding-bottom:calc(76px + env(safe-area-inset-bottom))}
.top{display:flex;gap:12px;align-items:center;padding:calc(16px + env(safe-area-inset-top)) 18px 14px;background:linear-gradient(135deg,var(--primary),var(--accent))}
.logo{width:46px;height:46px;border-radius:12px;object-fit:cover;background:#fff2}
h1{margin:0;font-size:1.25rem}.tag{margin:2px 0 0;font-size:.85rem;opacity:.9}
main{padding:18px;max-width:760px;margin:0 auto;animation:fade .25s ease}
@keyframes fade{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}
.search{width:100%;padding:14px 16px;border-radius:14px;border:1px solid #ffffff22;background:var(--card);color:var(--text);font-size:1rem;margin-bottom:14px}
.card{background:var(--card);border:1px solid #ffffff14;border-radius:16px;padding:14px 16px;margin-bottom:12px;display:flex;gap:12px;align-items:flex-start}
.card h3{margin:0 0 4px;font-size:1.05rem}.card p{margin:0;color:var(--muted);white-space:pre-wrap}
.card small{color:var(--muted);display:block;margin-top:6px}.grow{flex:1;min-width:0}
.actions{display:flex;gap:6px}
button,.btn{font:inherit;border:0;border-radius:12px;cursor:pointer;min-height:calc(44px * var(--scale));padding:0 calc(16px * var(--scale));font-size:calc(1rem * var(--scale))}
.btn-primary{background:var(--primary);color:#fff;width:100%;font-weight:600}
.btn-ghost{background:#ffffff14;color:var(--text)}
.icon-btn{background:#ffffff10;color:var(--text);min-width:calc(44px * var(--scale));padding:0}
.fav-on{color:#facc15}
label{display:block;margin:14px 0 6px;font-weight:600}
input,textarea{width:100%;padding:14px;border-radius:12px;border:1px solid #ffffff22;background:var(--card);color:var(--text);font:inherit}
textarea{min-height:120px;resize:vertical}
.error{color:#fca5a5;font-size:.9rem;margin-top:6px}
.empty{text-align:center;color:var(--muted);padding:40px 10px}.empty .big{font-size:3rem}
.tabs{position:fixed;left:0;right:0;bottom:0;display:flex;background:#0008;backdrop-filter:blur(12px);border-top:1px solid #ffffff18;padding-bottom:env(safe-area-inset-bottom)}
.tabs a{flex:1;text-align:center;padding:16px 4px;color:var(--muted);text-decoration:none;font-weight:600;font-size:calc(.9rem * var(--scale))}
.tabs a.active{color:#fff;box-shadow:inset 0 3px 0 var(--accent)}
.toast{position:fixed;left:50%;bottom:90px;transform:translateX(-50%);background:#111c;padding:12px 18px;border-radius:12px;border:1px solid #ffffff22}
.section{background:var(--card);border-radius:16px;padding:16px;margin-bottom:14px}
`;

  files['app.js'] = `// ${name}: app generada por APP FACTORY AI (modo plantilla)
(function () {
  'use strict';
  var KEY = ${JSON.stringify(storageKey)};
  var WORD = ${JSON.stringify(words)};
  var view = document.getElementById('view');

  function load() { try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch (e) { return []; } }
  function save(items) { localStorage.setItem(KEY, JSON.stringify(items)); }
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function toast(msg) {
    var t = document.getElementById('toast'); t.textContent = msg; t.hidden = false;
    clearTimeout(toast.timer); toast.timer = setTimeout(function () { t.hidden = true; }, 2000);
  }

  function card(item) {
    return '<div class="card"><div class="grow"><h3>' + esc(item.title) + '</h3><p>' + esc(item.notes || '') + '</p>' +
      '<small>' + new Date(item.created).toLocaleDateString() + '</small></div><div class="actions">' +
      '<button class="icon-btn ' + (item.fav ? 'fav-on' : '') + '" data-action="fav" data-id="' + item.id + '" aria-label="Favorito">★</button>' +
      '<button class="icon-btn" data-action="edit" data-id="' + item.id + '" aria-label="Editar">✎</button>' +
      '<button class="icon-btn" data-action="delete" data-id="' + item.id + '" aria-label="Borrar">🗑</button></div></div>';
  }
  function emptyState(text, withButton) {
    return '<div class="empty"><div class="big">✨</div><p>' + text + '</p>' +
      (withButton ? '<a class="btn btn-primary" style="display:inline-flex;align-items:center;justify-content:center;width:auto;text-decoration:none" href="#nuevo">Añadir ' + WORD.singular + '</a>' : '') + '</div>';
  }

  function renderList(onlyFav) {
    var q = (renderList.query || '').toLowerCase();
    var items = load().filter(function (i) { return (!onlyFav || i.fav) && (i.title + ' ' + (i.notes || '')).toLowerCase().indexOf(q) !== -1; });
    var html = onlyFav ? '<h2>Favoritos</h2>' : '<input class="search" id="q" placeholder="Buscar ' + WORD.plural + '…" value="' + esc(renderList.query || '') + '">';
    if (!items.length) html += onlyFav ? emptyState('Aún no tienes favoritos. Pulsa la estrella de un ' + WORD.singular + '.', false) : emptyState(q ? 'No hay resultados.' : 'Todavía no hay ' + WORD.plural + '.', !q);
    else html += items.map(card).join('');
    view.innerHTML = html;
    var input = document.getElementById('q');
    if (input) input.addEventListener('input', function () { renderList.query = input.value; renderList(false); var i = document.getElementById('q'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); });
  }

  function renderForm(id) {
    var item = id ? load().filter(function (i) { return i.id === id; })[0] : null;
    view.innerHTML = '<h2>' + (item ? 'Editar ' : 'Nuevo ') + WORD.singular + '</h2><form id="f" novalidate>' +
      '<label for="t">Título</label><input id="t" maxlength="80" value="' + esc(item ? item.title : '') + '"><div class="error" id="err"></div>' +
      '<label for="n">Descripción</label><textarea id="n">' + esc(item ? item.notes : '') + '</textarea>' +
      '<p><button class="btn-primary" type="submit">Guardar</button></p>' +
      (item ? '<p><button class="btn-ghost" type="button" id="cancel" style="width:100%">Cancelar</button></p>' : '') + '</form>';
    document.getElementById('f').addEventListener('submit', function (e) {
      e.preventDefault();
      var title = document.getElementById('t').value.trim();
      if (!title) { document.getElementById('err').textContent = 'Escribe un título.'; return; }
      var items = load(); var notes = document.getElementById('n').value.trim();
      if (item) items = items.map(function (i) { return i.id === item.id ? Object.assign({}, i, { title: title, notes: notes }) : i; });
      else items.unshift({ id: uid(), title: title, notes: notes, fav: false, created: Date.now() });
      save(items); toast('Guardado'); location.hash = '#inicio';
    });
    var c = document.getElementById('cancel'); if (c) c.addEventListener('click', function () { history.back(); });
  }

  function renderSettings() {
    var n = load().length;
    view.innerHTML = '<h2>Ajustes</h2><div class="section"><p>Tienes <b>' + n + '</b> ' + WORD.plural + ' guardados en este dispositivo.</p></div>' +
      '<div class="section"><button class="btn-ghost" id="export" style="width:100%">Copiar mis datos</button></div>' +
      '<div class="section"><button class="btn-ghost" id="wipe" style="width:100%;color:#fca5a5">Borrar todos los datos</button></div>';
    document.getElementById('wipe').addEventListener('click', function () {
      if (confirm('¿Seguro que quieres borrar todos los ' + WORD.plural + '? No se puede deshacer.')) { save([]); toast('Datos borrados'); renderSettings(); }
    });
    document.getElementById('export').addEventListener('click', function () {
      var data = JSON.stringify(load(), null, 2);
      if (navigator.clipboard) navigator.clipboard.writeText(data).then(function () { toast('Datos copiados'); }, function () { toast('No se pudo copiar'); });
      else toast('Tu dispositivo no permite copiar');
    });
  }

  view.addEventListener('click', function (e) {
    var b = e.target.closest('[data-action]'); if (!b) return;
    var id = b.getAttribute('data-id'); var items = load();
    if (b.dataset.action === 'fav') { save(items.map(function (i) { return i.id === id ? Object.assign({}, i, { fav: !i.fav }) : i; })); route(); }
    if (b.dataset.action === 'edit') location.hash = '#editar/' + id;
    if (b.dataset.action === 'delete' && confirm('¿Borrar este ' + WORD.singular + '?')) { save(items.filter(function (i) { return i.id !== id; })); toast('Borrado'); route(); }
  });

  function route() {
    var h = (location.hash || '#inicio').slice(1); var parts = h.split('/');
    document.querySelectorAll('.tabs a').forEach(function (a) { a.classList.toggle('active', a.dataset.tab === parts[0]); });
    if (parts[0] === 'nuevo') renderForm(null);
    else if (parts[0] === 'editar') renderForm(parts[1]);
    else if (parts[0] === 'favoritos') renderList(true);
    else if (parts[0] === 'ajustes') renderSettings();
    else renderList(false);
  }
  window.addEventListener('hashchange', route);
  route();
})();
`;

  files['manifest.json'] = JSON.stringify(
    {
      name,
      short_name: name.slice(0, 12),
      start_url: 'index.html',
      display: 'standalone',
      theme_color: style.primary,
      background_color: style.background,
      icons: [{ src: icon, sizes: '512x512', type: icon.endsWith('.svg') ? 'image/svg+xml' : 'image/png' }],
    },
    null,
    2,
  );

  files['assets/icon.svg'] = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${style.primary}"/><stop offset="1" stop-color="${style.accent}"/></linearGradient></defs><rect width="512" height="512" rx="112" fill="url(#g)"/><text x="256" y="330" font-family="Arial,sans-serif" font-size="240" font-weight="700" text-anchor="middle" fill="#fff">${esc(name.trim()[0] || 'A').toUpperCase()}</text></svg>`;
  return files;
}

// Cambios por conversación en modo plantilla: solo color, tamaño de botones y nombre.
export function templateEdit(plan, message) {
  const t = message.toLowerCase();
  const next = JSON.parse(JSON.stringify(plan));
  const done = [];
  for (const [word, hex] of Object.entries(COLOR_WORDS)) {
    if (t.includes(word)) { next.style.primary = hex; done.push(`he cambiado el color principal a ${word}`); break; }
  }
  if (/bot(o|ó)n(es)? m(a|á)s grandes?|m(a|á)s grandes?/.test(t)) { next.button_scale = Math.min(1.6, (plan.button_scale || 1) + 0.2); done.push('he agrandado los botones'); }
  if (/m(a|á)s peque(ñ|n)os?/.test(t)) { next.button_scale = Math.max(0.8, (plan.button_scale || 1) - 0.15); done.push('he reducido los botones'); }
  const rename = /(?:ll(a|á)mala|cambia(?:r)? el nombre a|nombre)\s+[«"“]?([^«»"“”]{2,30})[»"”]?$/i.exec(message.trim());
  if (rename) { next.app_name = rename[2].trim(); done.push(`he cambiado el nombre a "${next.app_name}"`); }
  return { plan: next, done };
}
