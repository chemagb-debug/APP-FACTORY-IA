// Pruebas de la plataforma en modo plantilla (no necesitan clave de IA).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'afa-test-'));
process.env.DATA_DIR = dataDir;
process.env.ANTHROPIC_API_KEY = '';
process.env.PORT = '0';

const { app } = await import('../server/index.js');
const { parseFileBlocks } = await import('../server/ai/prompts.js');
const { checkApp } = await import('../server/checker.js');
const { isSafeRelPath } = await import('../server/storage.js');

let server, base, cookie = '';
before(async () => {
  server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://localhost:${server.address().port}`;
});
after(() => { server.close(); fs.rmSync(dataDir, { recursive: true, force: true }); });

async function call(p, { method = 'GET', body, form } = {}) {
  const headers = { 'X-AFA': '1', cookie };
  let payload;
  if (form) payload = form;
  else if (body) { payload = JSON.stringify(body); headers['Content-Type'] = 'application/json'; }
  const res = await fetch(base + p, { method, headers, body: payload });
  const set = res.headers.get('set-cookie');
  if (set) cookie = set.split(';')[0];
  return { status: res.status, data: res.headers.get('content-type')?.includes('json') ? await res.json() : null };
}
const waitFor = async (id, status) => {
  for (let i = 0; i < 100; i++) {
    const { data } = await call(`/api/projects/${id}`);
    if (data.project.status === status) return data;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('timeout');
};

test('parseFileBlocks lee archivos, borrados y resumen', () => {
  const r = parseFileBlocks('<<<FILE a.js>>>\nx=1\n<<<END>>>\n<<<DELETE b.css>>>\n<<<SUMMARY>>>\nHecho\n<<<END>>>');
  assert.deepEqual(r.files, { 'a.js': 'x=1' });
  assert.deepEqual(r.deletes, ['b.css']);
  assert.equal(r.summary, 'Hecho');
});

test('rutas peligrosas rechazadas', () => {
  assert.equal(isSafeRelPath('../x.js'), false);
  assert.equal(isSafeRelPath('/etc/passwd'), false);
  assert.equal(isSafeRelPath('assets/logo.png'), true);
});

test('recorrido completo: cuenta → proyecto → plan → app → cambio → versión anterior → descarga', async () => {
  assert.equal((await call('/api/projects')).status, 401);
  assert.equal((await call('/api/auth/register', { method: 'POST', body: { name: 'Ana', email: 'ana@t.com', password: 'secreto123' } })).status, 200);
  const form = new FormData();
  form.append('description', 'Quiero una app llamada "Recetas Ana" para guardar mis recetas');
  const { data: created } = await call('/api/projects', { method: 'POST', form });
  const planned = await waitFor(created.id, 'needs_input');
  assert.equal(planned.project.name, 'Recetas Ana');
  await call(`/api/projects/${created.id}/answers`, { method: 'POST', body: { answers: {} } });
  const ready = await waitFor(created.id, 'ready');
  assert.equal(ready.project.current_version, 1);
  assert.ok(ready.versions[0].check_report.ok, JSON.stringify(ready.versions[0].check_report));
  await call(`/api/projects/${created.id}/chat`, { method: 'POST', body: { message: 'Pon el color verde' } });
  await new Promise((r) => setTimeout(r, 300));
  const edited = await waitFor(created.id, 'ready');
  assert.equal(edited.project.current_version, 2);
  await call(`/api/projects/${created.id}/versions/1/restore`, { method: 'POST' });
  await new Promise((r) => setTimeout(r, 300));
  const restored = await waitFor(created.id, 'ready');
  assert.equal(restored.project.current_version, 3);
  const zip = await fetch(`${base}/api/projects/${created.id}/download`, { headers: { cookie } });
  assert.equal(zip.headers.get('content-type'), 'application/zip');
});

test('sin cabecera anti-CSRF no se aceptan cambios', async () => {
  const res = await fetch(base + '/api/auth/logout', { method: 'POST' });
  assert.equal(res.status, 403);
});

test('el comprobador detecta errores de JavaScript y botones muertos', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'afa-chk-'));
  fs.writeFileSync(path.join(dir, 'index.html'), '<html><body><button id="a">Ok</button><button>Muerto</button><script src="app.js"></script></body></html>');
  fs.writeFileSync(path.join(dir, 'app.js'), "document.getElementById('a').addEventListener('click', () => { noExiste(); });");
  fs.writeFileSync(path.join(dir, 'styles.css'), '');
  fs.writeFileSync(path.join(dir, 'manifest.json'), '{}');
  const r = await checkApp(dir);
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => e.includes('noExiste')));
  assert.ok(r.warnings.some((w) => w.includes('Muerto')));
});
