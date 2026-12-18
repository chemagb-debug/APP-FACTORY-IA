// Mis Gastos: app generada por APP FACTORY AI (modo plantilla)
(function () {
  'use strict';
  var KEY = "app_mis_gastos";
  var WORD = {"singular":"gasto","plural":"gastos"};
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
