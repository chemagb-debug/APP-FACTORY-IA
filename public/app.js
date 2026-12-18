// APP FACTORY AI: interfaz del usuario (sin dependencias externas).
const $app = document.getElementById('app');
const state = { me: null, health: null, pollTimer: null, pending: { images: [], documents: [] } };

// ---------- utilidades ----------
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
async function api(path, { method = 'GET', body, form } = {}) {
  const opts = { method, headers: { 'X-AFA': '1' }, credentials: 'same-origin' };
  if (form) opts.body = form;
  else if (body !== undefined) { opts.body = JSON.stringify(body); opts.headers['Content-Type'] = 'application/json'; }
  const res = await fetch(path, opts);
  const data = res.headers.get('content-type')?.includes('json') ? await res.json() : {};
  if (!res.ok) { const e = new Error(data.error || 'Algo no ha salido bien.'); e.status = res.status; throw e; }
  return data;
}
function toast(msg, isErr = false) {
  const t = document.getElementById('toast');
  t.textContent = msg; t.className = 'toast' + (isErr ? ' err' : ''); t.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), 3500);
}
const STATUS = {
  analyzing: 'Entendiendo tu idea', needs_input: 'Esperando tu visto bueno', building: 'En construcción', ready: 'Lista', error: 'Necesita atención',
};
const ICON = {
  photo: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="5" width="18" height="14" rx="3"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-8 8"/></svg>',
  doc: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h6"/></svg>',
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 5v14M5 12h14"/></svg>',
  spark: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2l2.2 6.6L21 11l-6.8 2.4L12 20l-2.2-6.6L3 11l6.8-2.4z"/></svg>',
};

// ---------- enrutador ----------
async function route() {
  clearInterval(state.pollTimer);
  const hash = location.hash || '#/';
  if (!state.me) {
    try { state.me = await api('/api/me'); } catch { state.me = null; }
  }
  if (!state.me) return renderAuth();
  document.getElementById('topbar').hidden = false;
  document.getElementById('userName').textContent = state.me.user.name;
  updateUsage();
  document.querySelectorAll('[data-nav]').forEach((a) => a.classList.remove('active'));
  const m = hash.match(/^#\/proyecto\/(\d+)/);
  if (m) return renderProject(Number(m[1]));
  if (hash.startsWith('#/proyectos')) { document.querySelector('[data-nav=projects]').classList.add('active'); return renderProjects(true); }
  document.querySelector('[data-nav=home]').classList.add('active');
  return renderHome();
}
window.addEventListener('hashchange', route);

function updateUsage() {
  const u = state.me?.usage;
  const el = document.getElementById('usage');
  if (!u) return;
  el.textContent = state.me.ai ? `IA: ${u.spent_usd.toFixed(2)} / ${u.budget_usd} $` : 'IA sin configurar';
}

// ---------- acceso ----------
function renderAuth() {
  document.getElementById('topbar').hidden = true;
  $app.innerHTML = `
  <section class="auth fade-in">
    <div class="hero">
      <div class="brand" style="margin-bottom:28px"><img src="/logo.svg" alt=""><span>APP FACTORY <b>AI</b></span></div>
      <h1>Tu idea.<br><span class="grad">Tu aplicación.</span><br>Sin saber programar.</h1>
      <p>Cuéntanos qué aplicación quieres, añade tus fotos y pulsa un botón. Nuestro equipo de inteligencia artificial la diseña, la programa, la prueba y te la entrega lista.</p>
      <ul>
        <li><span>1</span> Explica tu idea con tus palabras</li>
        <li><span>2</span> Pruébala en un móvil en la pantalla</li>
        <li><span>3</span> Pide cambios hablando</li>
        <li><span>4</span> Descárgala</li>
      </ul>
    </div>
    <div class="card">
      <div class="tabs"><button class="active" data-mode="register" type="button">Crear cuenta</button><button data-mode="login" type="button">Ya tengo cuenta</button></div>
      <form id="authForm" novalidate>
        <div id="nameField"><label for="name">Tu nombre</label><input id="name" type="text" autocomplete="name" required></div>
        <label for="email">Correo electrónico</label><input id="email" type="email" autocomplete="email" required>
        <label for="password">Contraseña</label><input id="password" type="password" autocomplete="new-password" minlength="8" required>
        <div id="inviteField" hidden><label for="invite">Código de invitación</label><input id="invite" type="text" autocomplete="off"></div>
        <div class="form-error" id="authErr"></div>
        <button class="btn primary" style="width:100%;margin-top:8px" id="authSubmit">Empezar a crear</button>
      </form>
    </div>
  </section>`;
  let mode = 'register';
  let inviteRequired = false;
  api('/api/health').then((h) => { inviteRequired = h.invite_required; document.getElementById('inviteField').hidden = !inviteRequired || mode === 'login'; }).catch(() => {});
  $app.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => {
    mode = b.dataset.mode;
    $app.querySelectorAll('[data-mode]').forEach((x) => x.classList.toggle('active', x === b));
    document.getElementById('nameField').hidden = mode === 'login';
    document.getElementById('inviteField').hidden = !inviteRequired || mode === 'login';
    document.getElementById('password').autocomplete = mode === 'login' ? 'current-password' : 'new-password';
    document.getElementById('authSubmit').textContent = mode === 'login' ? 'Entrar' : 'Empezar a crear';
  }));
  document.getElementById('authForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = document.getElementById('authErr');
    err.textContent = '';
    try {
      await api(`/api/auth/${mode}`, { method: 'POST', body: { name: document.getElementById('name').value, email: document.getElementById('email').value, password: document.getElementById('password').value, invite: document.getElementById('invite').value } });
      state.me = null; location.hash = '#/'; route();
    } catch (x) { err.textContent = x.message; }
  });
}

// ---------- inicio: crear ----------
const EXAMPLES = [
  'Una app para mi peluquería donde los clientes vean los servicios, los precios y pidan cita eligiendo día y hora.',
  'Una app para apuntar mis gastos del mes por categorías y ver cuánto me queda del presupuesto.',
  'Un recetario familiar con fotos, ingredientes, pasos y una lista de la compra que se marque al comprar.',
  'Una app para el equipo de fútbol de mi hijo con los partidos, resultados y la convocatoria de cada semana.',
];

async function renderHome() {
  const aiOff = state.me && !state.me.ai;
  $app.innerHTML = `
  <section class="create fade-in">
    <h1>¿Qué aplicación quieres crear hoy?</h1>
    <p class="lead">Explícalo como se lo contarías a un amigo. Nosotros nos encargamos del resto.</p>
    ${aiOff ? `<div class="notice" style="max-width:900px;margin:0 auto 18px;text-align:left"><b>Modo plantilla.</b> La inteligencia artificial aún no está configurada en este servidor, así que crearemos una app base funcional con tu nombre, colores y logotipo. Para apps a medida hay que añadir la clave de IA (ver LEEME).</div>` : ''}
    <form id="createForm" class="card composer" novalidate>
      <textarea class="idea" id="idea" placeholder="Por ejemplo: quiero una app para mi tienda de plantas donde mis clientes vean el catálogo con fotos, guarden sus favoritas y me puedan pedir por WhatsApp…" maxlength="20000"></textarea>
      <div id="extraBox" hidden><label for="extra">Instrucciones adicionales</label><textarea id="extra" rows="3" placeholder="Colores, pantallas que quieres sí o sí, cosas que NO quieres…"></textarea></div>
      <div class="chips" id="pendingChips"></div>
      <div class="composer-tools">
        <button class="btn ghost small" type="button" id="addPhotos">${ICON.photo} Fotos o logotipo</button>
        <button class="btn ghost small" type="button" id="addDocs">${ICON.doc} Documentos</button>
        <button class="btn ghost small" type="button" id="toggleExtra">${ICON.plus} Instrucciones</button>
        <input type="file" id="photoInput" accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml" multiple hidden>
        <input type="file" id="docInput" accept=".pdf,.txt,.md,.csv,.json" multiple hidden>
        <span class="spacer"></span>
        <button class="btn primary huge" id="createBtn" type="submit">${ICON.spark} CREAR MI APLICACIÓN</button>
      </div>
      <div class="form-error" id="createErr"></div>
    </form>
    <div class="examples">${EXAMPLES.map((e, i) => `<button type="button" data-ex="${i}">${esc(e.slice(0, 48))}…</button>`).join('')}</div>
  </section>
  <div id="recent"></div>`;

  const idea = document.getElementById('idea');
  $app.querySelectorAll('[data-ex]').forEach((b) => b.addEventListener('click', () => { idea.value = EXAMPLES[b.dataset.ex]; idea.focus(); }));
  document.getElementById('toggleExtra').addEventListener('click', () => { const b = document.getElementById('extraBox'); b.hidden = !b.hidden; if (!b.hidden) document.getElementById('extra').focus(); });
  document.getElementById('addPhotos').addEventListener('click', () => document.getElementById('photoInput').click());
  document.getElementById('addDocs').addEventListener('click', () => document.getElementById('docInput').click());
  document.getElementById('photoInput').addEventListener('change', (e) => { state.pending.images.push(...e.target.files); e.target.value = ''; drawPending(); });
  document.getElementById('docInput').addEventListener('change', (e) => { state.pending.documents.push(...e.target.files); e.target.value = ''; drawPending(); });
  drawPending();

  document.getElementById('createForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = document.getElementById('createErr');
    err.textContent = '';
    if (idea.value.trim().length < 10) { err.textContent = 'Cuéntanos un poco más sobre tu aplicación.'; idea.focus(); return; }
    const fd = new FormData();
    fd.append('description', idea.value);
    fd.append('instructions', document.getElementById('extra').value);
    state.pending.images.forEach((f) => fd.append('images', f));
    state.pending.documents.forEach((f) => fd.append('documents', f));
    const btn = document.getElementById('createBtn');
    btn.disabled = true; btn.textContent = 'Enviando…';
    try {
      const { id } = await api('/api/projects', { method: 'POST', form: fd });
      state.pending = { images: [], documents: [] };
      location.hash = `#/proyecto/${id}`;
    } catch (x) { err.textContent = x.message; btn.disabled = false; btn.innerHTML = `${ICON.spark} CREAR MI APLICACIÓN`; }
  });
  renderProjects(false, document.getElementById('recent'));
}

function drawPending() {
  const box = document.getElementById('pendingChips');
  if (!box) return;
  const items = [
    ...state.pending.images.map((f, i) => ({ f, i, kind: 'images' })),
    ...state.pending.documents.map((f, i) => ({ f, i, kind: 'documents' })),
  ];
  box.innerHTML = items.map(({ f, i, kind }) => `<span class="chip">${kind === 'images' ? `<img src="${URL.createObjectURL(f)}" alt="">` : '📄'} ${esc(f.name.slice(0, 28))}<button type="button" data-rm="${kind}:${i}" aria-label="Quitar">✕</button></span>`).join('');
  box.querySelectorAll('[data-rm]').forEach((b) => b.addEventListener('click', () => {
    const [kind, i] = b.dataset.rm.split(':');
    state.pending[kind].splice(Number(i), 1); drawPending();
  }));
}

// ---------- mis aplicaciones ----------
async function renderProjects(full, target = $app) {
  const { projects } = await api('/api/projects');
  let filter = 'all';
  const draw = () => {
    const list = projects.filter((p) => filter === 'all' || (filter === 'ready' ? p.status === 'ready' : p.status !== 'ready'));
    target.innerHTML = `
      <div class="section-head"><h2>${full ? 'Mis aplicaciones' : 'Tus aplicaciones recientes'}</h2>
        <div class="filters">
          <button data-f="all" class="${filter === 'all' ? 'active' : ''}">Todas (${projects.length})</button>
          <button data-f="building" class="${filter === 'building' ? 'active' : ''}">En construcción</button>
          <button data-f="ready" class="${filter === 'ready' ? 'active' : ''}">Terminadas</button>
        </div></div>
      ${list.length ? `<div class="grid cols-3">${list.slice(0, full ? 999 : 6).map(projectCard).join('')}</div>`
        : `<div class="card empty">${projects.length ? 'No hay aplicaciones en este grupo.' : 'Todavía no has creado ninguna aplicación. ¡La primera está a un botón de distancia!'}${full && !projects.length ? '<p><a class="btn primary" href="#/">Crear mi primera app</a></p>' : ''}</div>`}`;
    target.querySelectorAll('[data-f]').forEach((b) => b.addEventListener('click', () => { filter = b.dataset.f; draw(); }));
  };
  draw();
}
function projectCard(p) {
  const initial = esc((p.name || '?').trim()[0]?.toUpperCase() || '?');
  return `<a class="card project-card" href="#/proyecto/${p.id}">
    <div class="cover">${p.cover_id ? `<img src="/api/projects/${p.id}/assets/${p.cover_id}" alt="">` : initial}</div>
    <div class="body"><h3>${esc(p.name)}</h3>
      <span class="status ${p.status}">${STATUS[p.status] || p.status}</span>
      <p class="muted" style="margin:10px 0 0;font-size:.85rem">${p.current_version ? `Versión ${p.current_version} · ` : ''}${new Date(p.updated_at + 'Z').toLocaleString()}</p>
    </div></a>`;
}

// ---------- proyecto ----------
const project = { tab: 'chat', device: 'phone', data: null, sel: {} };

async function renderProject(id, keepTab) {
  let data;
  try { data = await api(`/api/projects/${id}`); } catch (e) { $app.innerHTML = `<div class="card empty">${esc(e.message)} <p><a href="#/proyectos">Volver</a></p></div>`; return; }
  const prev = project.data;
  project.data = data;
  const p = data.project;
  const changedVersion = !prev || prev.project.id !== p.id || prev.project.current_version !== p.current_version || prev.project.status !== p.status;
  if (!prev || prev.project.id !== p.id) { project.sel = { answers: {}, accepted: [] }; project.tab = 'chat'; }

  if (changedVersion || !document.getElementById('projectRoot')) {
    $app.innerHTML = `<div id="projectRoot" class="fade-in">
      <div class="project-head"><div><a href="#/proyectos" class="muted" style="text-decoration:none">← Mis aplicaciones</a><h1>${esc(p.name)}</h1></div>
        <span class="status ${p.status}">${STATUS[p.status]}</span></div>
      ${timeline(p)}
      <div id="projectBody"></div></div>`;
    drawProjectBody();
  } else if (project.tab === 'download' && JSON.stringify(prev.builds) !== JSON.stringify(data.builds)) {
    drawTab();
  } else if (p.status === 'building' || p.status === 'analyzing') {
    updateBuilding(p);
    if (p.status === 'building' && p.current_version) drawMessages();
  }
  const buildBusy = (data.builds || []).some((b) => b.status === 'queued');
  if (p.status === 'analyzing' || p.status === 'building' || buildBusy) {
    clearInterval(state.pollTimer);
    state.pollTimer = setInterval(() => { if (location.hash === `#/proyecto/${id}`) renderProject(id); }, buildBusy && p.status === 'ready' ? 6000 : 2000);
  } else {
    clearInterval(state.pollTimer);
    if (prev && prev.project.id === p.id && (prev.project.status === 'building' || prev.project.status === 'analyzing')) {
      api('/api/me').then((me) => { state.me = me; updateUsage(); }).catch(() => {});
    }
  }
}

function timeline(p) {
  const steps = ['Entender tu idea', 'Tu visto bueno', 'Diseñar y programar', 'Comprobar', 'Lista para probar'];
  let current = 0;
  if (p.status === 'needs_input') current = 1;
  if (p.status === 'building') current = p.progress >= 80 ? 3 : 2;
  if (p.status === 'ready') current = 5;
  if (p.status === 'error') current = p.current_version ? 5 : p.analysis ? 2 : 0;
  if (p.current_version && p.status === 'building') current = p.progress >= 80 ? 3 : 2;
  return `<div class="timeline">${steps.map((s, i) => `<div class="step ${i < current ? 'done' : i === current ? 'current' : ''}"><span class="dot">${i < current ? '✓' : i + 1}</span>${s}</div>`).join('')}</div>`;
}

function drawProjectBody() {
  const { project: p } = project.data;
  const body = document.getElementById('projectBody');
  if (p.status === 'error' && !p.current_version) {
    body.innerHTML = `<div class="card"><div class="notice err">${esc(p.error)}</div><button class="btn primary" id="retry">Reintentar</button></div>`;
    document.getElementById('retry').addEventListener('click', retry);
    return;
  }
  if (p.status === 'analyzing' || (p.status === 'building' && !p.current_version)) {
    body.innerHTML = `<div class="card building"><div class="orb"></div><h2 id="stage">${esc(p.stage)}</h2>
      <p class="muted" id="stageHint">${hintFor(p)}</p><div class="progress"><div id="bar" style="width:${p.progress}%"></div></div></div>`;
    return;
  }
  if (p.status === 'needs_input') return drawPlan(body);
  drawWorkspace(body);
}
function hintFor(p) {
  if (p.status === 'analyzing') return 'Estamos leyendo tu idea, tus fotos y tus documentos para preparar un plan.';
  if (p.progress < 60) return 'Estamos creando cada pantalla, los botones y los menús.';
  if (p.progress < 80) return 'Estamos programando las funciones para que todo funcione de verdad.';
  return 'Abrimos tu aplicación en un móvil de pruebas y pulsamos cada botón. Si algo falla, lo corregimos.';
}
function updateBuilding(p) {
  const st = document.getElementById('stage');
  if (st) { st.textContent = p.stage; document.getElementById('bar').style.width = p.progress + '%'; document.getElementById('stageHint').textContent = hintFor(p); }
  const tl = document.querySelector('.timeline');
  if (tl) tl.outerHTML = timeline(p);
  const banner = document.getElementById('workingBanner');
  if (banner) banner.textContent = p.stage + '…';
}

// --- plan y preguntas ---
function drawPlan(body) {
  const { project: p } = project.data;
  const a = p.analysis;
  const sel = project.sel;
  body.innerHTML = `<div class="workspace">
    <div class="card">
      <h2>Así será tu aplicación</h2>
      <p>${esc(a.summary_for_user)}</p>
      <h3 style="margin-top:20px">Pantallas</h3>
      <ul class="plan-list">${(a.screens || []).map((s) => `<li><b>${esc(s.name)}</b><br><span class="muted">${esc(s.purpose)}</span></li>`).join('')}</ul>
      <h3 style="margin-top:20px">Lo que podrá hacer</h3>
      <ul class="plan-list">${(a.features || []).map((f) => `<li>${esc(f)}</li>`).join('')}</ul>
      ${(a.limitations || []).length ? `<div class="notice"><b>A tener en cuenta</b><ul style="margin:6px 0 0;padding-left:18px">${a.limitations.map((l) => `<li>${esc(l)}</li>`).join('')}</ul></div>` : ''}
    </div>
    <div class="card">
      ${(a.questions || []).length ? `<h2>Unas preguntas rápidas</h2><p class="muted">Así acertamos a la primera. Si no lo tienes claro, déjalo en blanco y decidimos nosotros.</p>` : '<h2>¡Todo claro!</h2><p class="muted">Tenemos lo necesario para empezar.</p>'}
      ${(a.questions || []).map((q) => `<div class="question"><label for="q_${esc(q.id)}">${esc(q.question)}</label>
        ${(q.options || []).length ? `<div class="options">${q.options.map((o) => `<button type="button" data-q="${esc(q.id)}" data-o="${esc(o)}" class="${sel.answers[q.id] === o ? 'selected' : ''}">${esc(o)}</button>`).join('')}</div>` : ''}
        <input type="text" id="q_${esc(q.id)}" data-qi="${esc(q.id)}" placeholder="O escríbelo con tus palabras" value="${esc(sel.answers[q.id] && !(q.options || []).includes(sel.answers[q.id]) ? sel.answers[q.id] : '')}"></div>`).join('')}
      ${(a.suggestions || []).length ? `<h3 style="margin-top:22px">Ideas para mejorarla <span class="muted" style="font-weight:400;font-size:.9rem">(solo si tú quieres)</span></h3>
        ${a.suggestions.map((s) => `<label class="suggestion"><input type="checkbox" data-s="${esc(s.id)}" ${sel.accepted.includes(s.id) ? 'checked' : ''}><span>${esc(s.text)}</span></label>`).join('')}` : ''}
      <label for="extraAns">¿Algo más que debamos saber?</label>
      <textarea id="extraAns" rows="2" placeholder="Opcional"></textarea>
      <button class="btn primary huge" id="buildBtn" style="width:100%;margin-top:18px">${ICON.spark} CONSTRUIR MI APLICACIÓN</button>
      <div class="form-error" id="planErr"></div>
    </div></div>`;
  body.querySelectorAll('[data-q]').forEach((b) => b.addEventListener('click', () => {
    sel.answers[b.dataset.q] = b.dataset.o;
    body.querySelectorAll(`[data-q="${CSS.escape(b.dataset.q)}"]`).forEach((x) => x.classList.toggle('selected', x === b));
    const inp = body.querySelector(`[data-qi="${CSS.escape(b.dataset.q)}"]`); if (inp) inp.value = '';
  }));
  body.querySelectorAll('[data-qi]').forEach((inp) => inp.addEventListener('input', () => {
    if (inp.value.trim()) { sel.answers[inp.dataset.qi] = inp.value.trim(); body.querySelectorAll(`[data-q="${CSS.escape(inp.dataset.qi)}"]`).forEach((x) => x.classList.remove('selected')); }
  }));
  body.querySelectorAll('[data-s]').forEach((c) => c.addEventListener('change', () => {
    sel.accepted = c.checked ? [...new Set([...sel.accepted, c.dataset.s])] : sel.accepted.filter((x) => x !== c.dataset.s);
  }));
  document.getElementById('buildBtn').addEventListener('click', async (e) => {
    e.target.disabled = true;
    try {
      await api(`/api/projects/${p.id}/answers`, { method: 'POST', body: { answers: sel.answers, accepted_suggestions: sel.accepted, extra: document.getElementById('extraAns').value } });
      renderProject(p.id);
    } catch (x) { document.getElementById('planErr').textContent = x.message; e.target.disabled = false; }
  });
}

// --- espacio de trabajo: vista previa + paneles ---
function drawWorkspace(body) {
  const { project: p, preview_url } = project.data;
  const working = p.status === 'building';
  body.innerHTML = `<div class="workspace">
    <div class="card">
      ${p.mode === 'template' ? '<div class="notice" style="margin-top:0">Modo plantilla (sin IA): solo se pueden pedir cambios de color, tamaño de botones o nombre.</div>' : ''}
      ${p.status === 'error' ? `<div class="notice err" style="margin-top:0">${esc(p.error)} <button class="btn small ghost" id="retry">Seguir</button></div>` : ''}
      <div class="panel-tabs">
        ${[['chat', 'Pedir cambios'], ['versions', 'Versiones'], ['files', 'Fotos y archivos'], ['download', 'Descargar'], ['publish', 'Google Play']].map(([k, l]) => `<button data-tab="${k}" class="${project.tab === k ? 'active' : ''}">${l}</button>`).join('')}
      </div>
      <div id="tabBody"></div>
    </div>
    <div class="device-wrap">
      <div class="device ${project.device === 'tablet' ? 'tablet' : ''}" id="device">${preview_url ? `<iframe id="preview" src="${esc(preview_url)}" title="Vista previa de tu aplicación"></iframe>` : ''}</div>
      <div class="device-tools">
        <button class="btn small ghost" id="devPhone">📱 Móvil</button>
        <button class="btn small ghost" id="devTablet">📟 Tablet</button>
        <button class="btn small ghost" id="reload">↻ Reiniciar</button>
        <a class="btn small ghost" href="${esc(preview_url || '#')}" target="_blank" rel="noopener">Abrir en otra pestaña</a>
      </div>
      <p class="muted" style="font-size:.85rem;text-align:center;max-width:380px">Esta es tu aplicación de verdad: pulsa, navega y añade datos. ${working ? '<br><b id="workingBanner">' + esc(p.stage) + '…</b>' : ''}</p>
    </div></div>`;
  body.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => { project.tab = b.dataset.tab; body.querySelectorAll('[data-tab]').forEach((x) => x.classList.toggle('active', x === b)); drawTab(); }));
  document.getElementById('devPhone').addEventListener('click', () => { project.device = 'phone'; document.getElementById('device').classList.remove('tablet'); });
  document.getElementById('devTablet').addEventListener('click', () => { project.device = 'tablet'; document.getElementById('device').classList.add('tablet'); });
  document.getElementById('reload').addEventListener('click', () => { const f = document.getElementById('preview'); if (f) f.src = f.src; });
  const r = document.getElementById('retry'); if (r) r.addEventListener('click', retry);
  drawTab();
}

async function retry() {
  try { await api(`/api/projects/${project.data.project.id}/retry`, { method: 'POST' }); renderProject(project.data.project.id); } catch (x) { toast(x.message, true); }
}

function drawTab() {
  const el = document.getElementById('tabBody');
  const { project: p, versions, assets } = project.data;
  if (project.tab === 'chat') {
    el.innerHTML = `<div class="chat"><div class="messages" id="messages"></div>
      <form class="chat-input" id="chatForm"><textarea id="chatMsg" placeholder="Dime qué quieres cambiar…" rows="2"></textarea><button class="btn primary" id="chatSend">Enviar</button></form>
      <div class="quick">${['Pon los botones más grandes', 'Cambia el color principal a verde', 'Añade una pantalla de favoritos', 'Haz el texto más fácil de leer'].map((q) => `<button type="button">${q}</button>`).join('')}</div></div>`;
    drawMessages();
    el.querySelectorAll('.quick button').forEach((b) => b.addEventListener('click', () => { document.getElementById('chatMsg').value = b.textContent; document.getElementById('chatMsg').focus(); }));
    const send = async (e) => {
      e.preventDefault();
      const msg = document.getElementById('chatMsg');
      if (!msg.value.trim()) return;
      try {
        await api(`/api/projects/${p.id}/chat`, { method: 'POST', body: { message: msg.value } });
        msg.value = '';
        renderProject(p.id);
      } catch (x) { toast(x.message, true); }
    };
    document.getElementById('chatForm').addEventListener('submit', send);
    document.getElementById('chatMsg').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) send(e); });
    if (p.status === 'building') document.getElementById('chatSend').disabled = true;
  }
  if (project.tab === 'versions') {
    el.innerHTML = versions.map((v) => {
      const r = v.check_report;
      const check = r ? (r.ok ? `<div class="check ok">✓ Comprobada: ${r.stats?.screens || 0} pantallas y ${r.stats?.clicks || 0} pulsaciones de prueba sin errores${r.fix_attempts ? ` (corregida ${r.fix_attempts} vez/veces automáticamente)` : ''}</div>` : `<div class="check bad">⚠ ${r.errors.length} problema(s) pendientes: ${esc(r.errors[0] || '')}</div>`) : '';
      return `<div class="version ${v.number === p.current_version ? 'current' : ''}"><div class="meta"><b>Versión ${v.number}</b><span class="muted" style="font-size:.85rem">${new Date(v.created_at + 'Z').toLocaleString()}</span></div>
        ${v.request ? `<div class="muted" style="font-size:.9rem">Petición: «${esc(v.request)}»</div>` : ''}
        <div style="font-size:.95rem;margin-top:6px">${esc(v.summary)}</div>${check}
        <div style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap">
          ${v.number !== p.current_version ? `<button class="btn small ghost" data-restore="${v.number}">Volver a esta versión</button>` : '<span class="tag-soon">Versión actual</span>'}
          <a class="btn small ghost" href="/api/projects/${p.id}/download?version=${v.number}">Descargar</a></div></div>`;
    }).join('') || '<p class="muted">Aún no hay versiones.</p>';
    el.querySelectorAll('[data-restore]').forEach((b) => b.addEventListener('click', async () => {
      try { await api(`/api/projects/${p.id}/versions/${b.dataset.restore}/restore`, { method: 'POST' }); toast('Recuperando versión…'); renderProject(p.id); } catch (x) { toast(x.message, true); }
    }));
  }
  if (project.tab === 'files') {
    const imgs = assets.filter((a) => a.kind === 'image');
    const docs = assets.filter((a) => a.kind === 'document');
    el.innerHTML = `<h3>Fotos y logotipos</h3>${imgs.length ? `<div class="files-grid">${imgs.map((a) => `<figure><img src="/api/projects/${p.id}/assets/${a.id}" alt=""><figcaption>${esc(a.original_name)}</figcaption></figure>`).join('')}</div>` : '<p class="muted">No has añadido fotos.</p>'}
      <h3 style="margin-top:20px">Documentos</h3>${docs.length ? `<ul class="plan-list">${docs.map((d) => `<li>📄 ${esc(d.original_name)}</li>`).join('')}</ul>` : '<p class="muted">No has añadido documentos.</p>'}
      <div style="display:flex;gap:8px;margin-top:18px;flex-wrap:wrap">
        <button class="btn ghost small" id="moreImg">${ICON.photo} Añadir fotos</button><button class="btn ghost small" id="moreDoc">${ICON.doc} Añadir documentos</button>
        <input type="file" id="moreImgIn" accept="image/*" multiple hidden><input type="file" id="moreDocIn" accept=".pdf,.txt,.md,.csv,.json" multiple hidden></div>
      <p class="muted" style="font-size:.88rem">Después de añadirlas, pide en «Pedir cambios» dónde quieres usarlas. Ejemplo: «pon la foto de la fachada en la pantalla de inicio».</p>
      <h3 style="margin-top:20px">Copia de seguridad</h3><p class="muted">Cada versión de tu app se guarda automáticamente y puedes volver a cualquiera desde «Versiones».</p>`;
    const up = async (field, files) => {
      const fd = new FormData(); [...files].forEach((f) => fd.append(field, f));
      try { await api(`/api/projects/${p.id}/assets`, { method: 'POST', form: fd }); toast('Archivos añadidos'); project.data = await api(`/api/projects/${p.id}`); drawTab(); } catch (x) { toast(x.message, true); }
    };
    document.getElementById('moreImg').addEventListener('click', () => document.getElementById('moreImgIn').click());
    document.getElementById('moreDoc').addEventListener('click', () => document.getElementById('moreDocIn').click());
    document.getElementById('moreImgIn').addEventListener('change', (e) => up('images', e.target.files));
    document.getElementById('moreDocIn').addEventListener('change', (e) => up('documents', e.target.files));
  }
  if (project.tab === 'download') {
    el.innerHTML = `<h2>Descargar mi aplicación</h2>
      <div class="download-option"><div class="ico">🌐</div><div class="grow"><b>Probar en tu móvil ahora</b><div class="muted" style="font-size:.9rem">Abre este enlace en el navegador de tu móvil (válido 7 días).</div></div>
        <button class="btn small ghost" id="copyLink">Copiar enlace</button></div>
      <div class="download-option"><div class="ico">📦</div><div class="grow"><b>Código completo de la app (ZIP)</b><div class="muted" style="font-size:.9rem">Tu aplicación entera, versión ${p.current_version}. Es tuya.</div></div>
        <a class="btn small primary" href="/api/projects/${p.id}/download">Descargar</a></div>
      ${androidSection()}`;
    const bb = document.getElementById('buildApk');
    if (bb) bb.addEventListener('click', async () => {
      bb.disabled = true;
      try { await api(`/api/projects/${p.id}/builds`, { method: 'POST' }); toast('Fabricando tu app Android…'); renderProject(p.id, true); }
      catch (x) { toast(x.message, true); bb.disabled = false; }
    });
    document.getElementById('copyLink').addEventListener('click', async () => {
      const link = new URL(project.data.preview_url, location.href).href; try { await navigator.clipboard.writeText(link); toast('Enlace copiado'); } catch { prompt('Copia este enlace:', link); }
    });
  }
  if (project.tab === 'publish') {
    el.innerHTML = `<h2>Publicar en Google Play</h2>
      <div class="notice info">El asistente de publicación llega en la Fase 6. Esto es lo que hará contigo, paso a paso, y lo que necesitarás tú:</div>
      <ul class="plan-list">
        <li><b>Lo prepara la plataforma:</b> archivo AAB firmado, textos de la ficha (descripción corta y larga), capturas de pantalla, icono, política de privacidad y cuestionario de clasificación de contenido.</li>
        <li><b>Lo necesitas tú:</b> una cuenta de desarrollador de Google Play (pago único de 25 $ a Google) y verificar tu identidad. Google lo exige y no se puede automatizar.</li>
        <li><b>Con tu permiso:</b> subimos la versión y la ficha a Google Play Console con la API oficial de Google.</li>
        <li><b>Siempre lo decides tú:</b> el botón final de «Enviar a revisión» lo pulsas tú.</li>
      </ul>`;
  }
}

function androidSection() {
  const { project: p, builds = [], builds_enabled } = project.data;
  if (!builds_enabled) {
    return `<div class="notice info"><b>APK y AAB:</b> falta conectar el servidor de compilación (GitHub) en la configuración. Cuando esté, aquí aparecerá el botón para fabricar tu app Android.</div>`;
  }
  const busy = builds.some((b) => b.status === 'queued');
  const row = (b) => {
    if (b.status === 'queued') return `<div class="download-option"><div class="ico">⚙️</div><div class="grow"><b>Fabricando la versión ${esc(b.version_name)}…</b><div class="muted" style="font-size:.9rem">Tarda entre 5 y 10 minutos. Puedes salir de esta pantalla.</div></div><span class="status building">En marcha</span></div>`;
    if (b.status === 'failed') return `<div class="download-option"><div class="ico">⚠️</div><div class="grow"><b>Versión ${esc(b.version_name)}</b><div class="muted" style="font-size:.9rem">${esc(b.error || 'No se pudo fabricar.')}</div></div></div>`;
    return `<div class="download-option"><div class="ico">🤖</div><div class="grow"><b>Versión ${esc(b.version_name)}</b><div class="muted" style="font-size:.9rem">De la versión ${b.version} de tu app · ${new Date((b.finished_at || b.created_at) + 'Z').toLocaleString()}</div></div>
      <div style="display:flex;gap:6px;flex-wrap:wrap">${b.has_apk ? `<a class="btn small primary" href="/api/projects/${p.id}/builds/${b.id}/apk">APK</a><a class="btn small ghost" href="/api/projects/${p.id}/builds/${b.id}/aab">AAB</a>` : '<span class="tag-soon">Ya no disponible</span>'}</div></div>`;
  };
  return `<h3 style="margin-top:22px">App Android</h3>
    <p class="muted" style="font-size:.9rem"><b>APK</b>: para instalar directamente en un móvil Android. <b>AAB</b>: el archivo que pide Google Play. Los dos van firmados con la clave de tu app.</p>
    <button class="btn primary" id="buildApk" ${busy ? 'disabled' : ''} style="width:100%;margin-bottom:12px">🤖 Fabricar APK y AAB de la versión ${p.current_version}</button>
    ${builds.map(row).join('')}
    <details class="muted" style="font-size:.88rem;margin-top:8px"><summary>¿Cómo instalo el APK en mi móvil?</summary>
      <ol><li>Abre esta página en tu móvil Android y pulsa «APK».</li><li>Cuando termine la descarga, ábrela.</li><li>Si el móvil lo pide, permite «Instalar aplicaciones desconocidas» para tu navegador.</li><li>Pulsa «Instalar».</li></ol></details>`;
}

function drawMessages() {
  const box = document.getElementById('messages');
  if (!box) return;
  const { messages, project: p } = project.data;
  box.innerHTML = messages.map((m) => `<div class="msg ${m.role}">${esc(m.content)}</div>`).join('') +
    (p.status === 'building' ? `<div class="msg assistant thinking">${esc(p.stage)}…</div>` : '');
  box.scrollTop = box.scrollHeight;
}

// ---------- barra superior ----------
document.getElementById('logoutBtn').addEventListener('click', async () => {
  await api('/api/auth/logout', { method: 'POST' }).catch(() => {});
  state.me = null; location.hash = '#/'; route();
});
document.getElementById('helpBtn').addEventListener('click', () => document.getElementById('help').showModal());

route();
