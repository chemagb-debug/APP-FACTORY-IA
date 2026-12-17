// Cadena de trabajo de cada proyecto: entender la idea -> preguntar -> diseñar y programar
// -> comprobar y corregir -> versión lista. También aplica cambios pedidos por conversación.
import fs from 'node:fs';
import path from 'node:path';
import { db, touchProject, addMessage } from './db.js';
import { config, aiEnabled } from './config.js';
import { callModel, parseJsonLoose, BudgetError, AiRefusalError } from './ai/client.js';
import { ANALYST_SYSTEM, BUILDER_SYSTEM, EDITOR_SYSTEM, FIXER_SYSTEM, parseFileBlocks } from './ai/prompts.js';
import { templateAnalysis, templateFiles, templateEdit } from './ai/template.js';
import { uploadsDir, listImageAssets, readAppFiles, writeVersion, versionDir, isSafeRelPath } from './storage.js';
import { checkApp } from './checker.js';

const running = new Set();
const IMAGE_MIME = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);
const TEXT_DOC = /\.(txt|md|csv|json|html?)$/i;

function getProject(id) {
  return db.prepare('SELECT * FROM projects WHERE id = ?').get(id);
}

function friendlyError(e) {
  if (e instanceof BudgetError || e instanceof AiRefusalError) return e.message;
  if (e?.status === 401) return 'La clave de IA del servidor no es válida. Revisa la configuración.';
  if (e?.status === 429) return 'La IA está muy ocupada ahora mismo. Espera un minuto y pulsa "Reintentar".';
  if (e?.status >= 500) return 'El servicio de IA no responde. Pulsa "Reintentar" en unos minutos.';
  return `Algo no ha salido bien: ${e?.message || e}`;
}

// Ejecuta un trabajo en segundo plano, uno por proyecto.
function runJob(projectId, fn) {
  if (running.has(projectId)) return false;
  running.add(projectId);
  Promise.resolve()
    .then(fn)
    .catch((e) => {
      console.error(`[proyecto ${projectId}]`, e);
      touchProject(projectId, { status: 'error', error: friendlyError(e), stage: '', progress: 0 });
    })
    .finally(() => running.delete(projectId));
  return true;
}
export const isRunning = (id) => running.has(id);

// Bloques de contenido con las fotos y documentos del usuario.
function attachmentBlocks(projectId, { includeImages = true } = {}) {
  const blocks = [];
  const notes = [];
  const rows = db.prepare('SELECT * FROM assets WHERE project_id = ? ORDER BY id').all(projectId);
  const images = listImageAssets(projectId);
  let imgCount = 0;
  for (const img of images) {
    notes.push(`- Imagen "${img.original_name}" disponible en la app como "${img.appPath}"`);
    if (includeImages && IMAGE_MIME.has(img.mime) && img.size < 5 * 1024 * 1024 && imgCount < 6) {
      const data = fs.readFileSync(path.join(uploadsDir(projectId), img.stored_name)).toString('base64');
      blocks.push({ type: 'text', text: `Imagen del cliente: ${img.original_name} (ruta en la app: ${img.appPath})` });
      blocks.push({ type: 'image', source: { type: 'base64', media_type: img.mime, data } });
      imgCount++;
    }
  }
  for (const doc of rows.filter((r) => r.kind === 'document')) {
    const file = path.join(uploadsDir(projectId), doc.stored_name);
    if (doc.mime === 'application/pdf' && doc.size < 20 * 1024 * 1024) {
      blocks.push({ type: 'text', text: `Documento del cliente: ${doc.original_name}` });
      blocks.push({ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: fs.readFileSync(file).toString('base64') } });
    } else if (TEXT_DOC.test(doc.original_name)) {
      const text = fs.readFileSync(file, 'utf8').slice(0, 150000);
      blocks.push({ type: 'text', text: `Documento del cliente "${doc.original_name}":\n${text}` });
    } else {
      notes.push(`- Documento "${doc.original_name}" (formato no legible automáticamente)`);
    }
  }
  return { blocks, notes: notes.join('\n') };
}

function logoPathFor(projectId) {
  const imgs = listImageAssets(projectId);
  const logo = imgs.find((i) => /logo|icono|icon|marca/i.test(i.original_name)) || imgs[0];
  return logo?.appPath;
}

// ---------- 1. Entender la idea ----------
export function startAnalysis(projectId) {
  return runJob(projectId, async () => {
    const p = getProject(projectId);
    touchProject(projectId, { status: 'analyzing', stage: 'Estamos entendiendo tu idea', progress: 10, error: null });
    let plan;
    if (p.mode === 'template') {
      plan = templateAnalysis(`${p.description}\n${p.instructions}`);
    } else {
      const { blocks } = attachmentBlocks(projectId);
      const content = [
        ...blocks,
        { type: 'text', text: `IDEA DEL CLIENTE:\n${p.description}\n\nINSTRUCCIONES ADICIONALES:\n${p.instructions || '(ninguna)'}` },
      ];
      const { text } = await callModel({
        userId: p.user_id, projectId, purpose: 'análisis', model: config.models.analysis,
        system: ANALYST_SYSTEM, content, effort: 'medium', maxTokens: 16000,
      });
      plan = parseJsonLoose(text);
    }
    plan.questions = (plan.questions || []).slice(0, 4);
    touchProject(projectId, { analysis: JSON.stringify(plan), name: plan.app_name || p.name, status: 'needs_input', stage: 'Revisa el plan de tu aplicación', progress: 25 });
    addMessage(projectId, 'assistant', plan.summary_for_user || 'He preparado el plan de tu aplicación.');
  });
}

// ---------- 2. Construir ----------
export function startBuild(projectId) {
  return runJob(projectId, async () => {
    const p = getProject(projectId);
    const plan = JSON.parse(p.analysis);
    const answers = p.answers ? JSON.parse(p.answers) : {};
    touchProject(projectId, { status: 'building', stage: 'Estamos diseñando tus pantallas', progress: 35, error: null });
    let files;
    let summary;
    if (p.mode === 'template') {
      files = templateFiles(plan, { logoPath: logoPathFor(projectId) });
      summary = '¡Tu aplicación está lista! Pruébala en el móvil de la derecha: añade datos, márcalos como favoritos y navega por las pantallas.';
      touchProject(projectId, { stage: 'Estamos programando las funciones', progress: 60 });
    } else {
      const { blocks, notes } = attachmentBlocks(projectId);
      const accepted = (plan.suggestions || []).filter((s) => answers.accepted_suggestions?.includes(s.id));
      const qa = (plan.questions || []).map((q) => `- ${q.question}\n  Respuesta: ${answers[q.id] || '(sin respuesta: decide tú con sentido común)'}`).join('\n');
      const content = [
        ...blocks,
        {
          type: 'text',
          text: `IDEA ORIGINAL DEL CLIENTE:\n${p.description}\n\nINSTRUCCIONES ADICIONALES:\n${p.instructions || '(ninguna)'}\n\n` +
            `PLAN APROBADO:\n${JSON.stringify({ ...plan, questions: undefined, suggestions: undefined }, null, 2)}\n\n` +
            `RESPUESTAS DEL CLIENTE:\n${qa || '(no hubo preguntas)'}\n\nMEJORAS QUE EL CLIENTE HA ACEPTADO:\n${accepted.map((s) => '- ' + s.text).join('\n') || '(ninguna)'}\n\n` +
            `COMENTARIO EXTRA DEL CLIENTE:\n${answers.extra || '(ninguno)'}\n\nIMÁGENES DISPONIBLES:\n${notes || '(ninguna: crea tú los iconos en SVG)'}\n\n` +
            'Programa ahora la aplicación completa.',
        },
      ];
      let chars = 0;
      const { text, truncated } = await callModel({
        userId: p.user_id, projectId, purpose: 'construcción', model: config.models.code,
        system: BUILDER_SYSTEM, content, effort: 'high', maxTokens: 64000,
        onText: (d) => {
          chars += d.length;
          const progress = Math.min(75, 40 + Math.floor(chars / 1500));
          if (progress % 5 === 0) touchProject(projectId, { stage: 'Estamos programando las funciones', progress });
        },
      });
      if (truncated) throw new Error('La aplicación es demasiado grande para una sola pasada. Prueba a simplificar la idea o divídela en partes.');
      const parsed = parseFileBlocks(text);
      files = parsed.files;
      summary = parsed.summary || plan.summary_for_user;
      if (!Object.keys(files).length) throw new Error('La IA no devolvió ningún archivo.');
    }
    await saveCheckedVersion(p, files, { summary, request: 'Primera versión', from: null });
  });
}

// Guarda la versión, la prueba y, si hay errores, pide a la IA que los corrija.
async function saveCheckedVersion(p, files, { summary, request, from, deletes = [] }) {
  const projectId = p.id;
  const number = (db.prepare('SELECT MAX(number) AS n FROM versions WHERE project_id = ?').get(projectId).n || 0) + 1;
  // Partimos de la versión anterior y aplicamos los cambios.
  const base = from ? readAppFiles(projectId, from) : {};
  for (const d of deletes) delete base[d];
  for (const k of Object.keys(files)) if (!isSafeRelPath(k)) delete files[k];
  let current = { ...base, ...files };
  writeVersion(projectId, number, current, { binaryFrom: from });

  touchProject(projectId, { stage: 'Estamos comprobando que todo funciona', progress: 80 });
  let report = await checkApp(versionDir(projectId, number));
  let attempts = 0;
  while ((!report.ok || report.warnings.some((w) => w.startsWith('Botones que no hacen nada'))) && p.mode !== 'template' && attempts < config.maxFixAttempts) {
    attempts++;
    touchProject(projectId, { stage: `Estamos corrigiendo detalles (revisión ${attempts})`, progress: 82 + attempts * 4 });
    const problems = [...report.errors, ...report.warnings].map((e) => '- ' + e).join('\n');
    const { text } = await callModel({
      userId: p.user_id, projectId, purpose: 'corrección', model: config.models.code,
      system: FIXER_SYSTEM, effort: 'high', maxTokens: 64000,
      content: [{ type: 'text', text: `ARCHIVOS ACTUALES:\n${serializeFiles(current)}\n\nPROBLEMAS DETECTADOS POR LAS PRUEBAS:\n${problems}` }],
    });
    const fix = parseFileBlocks(text);
    if (!Object.keys(fix.files).length) break;
    for (const k of Object.keys(fix.files)) if (!isSafeRelPath(k)) delete fix.files[k];
    current = { ...current, ...fix.files };
    fs.rmSync(versionDir(projectId, number), { recursive: true, force: true });
    writeVersion(projectId, number, current, { binaryFrom: from });
    report = await checkApp(versionDir(projectId, number));
  }
  report.fix_attempts = attempts;
  db.prepare('INSERT INTO versions (project_id, number, summary, request, check_report) VALUES (?, ?, ?, ?, ?)').run(
    projectId, number, summary, request, JSON.stringify(report),
  );
  touchProject(projectId, { status: 'ready', stage: 'Tu aplicación está lista', progress: 100, current_version: number, error: null });
  let msg = summary;
  if (!report.ok) msg += `\n\nAviso: las pruebas automáticas aún ven ${report.errors.length} problema(s). Puedes pedirme que lo revise.`;
  addMessage(projectId, 'assistant', msg);
  return number;
}

function serializeFiles(files) {
  return Object.entries(files)
    .map(([k, v]) => `<<<FILE ${k}>>>\n${v}\n<<<END>>>`)
    .join('\n');
}

// ---------- 3. Cambios por conversación ----------
export function startEdit(projectId, message) {
  return runJob(projectId, async () => {
    const p = getProject(projectId);
    addMessage(projectId, 'user', message);
    touchProject(projectId, { status: 'building', stage: 'Estamos aplicando tus cambios', progress: 40, error: null });
    if (p.mode === 'template') {
      const plan = JSON.parse(p.analysis);
      const { plan: next, done } = templateEdit(plan, message);
      if (!done.length) {
        touchProject(projectId, { status: 'ready', stage: 'Tu aplicación está lista', progress: 100 });
        addMessage(projectId, 'assistant',
          'En el modo plantilla (sin IA) solo puedo cambiar el color, el tamaño de los botones o el nombre. Cuando se active la IA podré hacer cualquier cambio que me pidas.');
        return;
      }
      touchProject(projectId, { analysis: JSON.stringify(next), name: next.app_name });
      const files = templateFiles(next, { logoPath: logoPathFor(projectId) });
      await saveCheckedVersion(p, files, { summary: `Hecho: ${done.join(', ')}.`, request: message, from: p.current_version });
      return;
    }
    const current = readAppFiles(projectId, p.current_version);
    const history = db.prepare('SELECT role, content FROM messages WHERE project_id = ? ORDER BY id DESC LIMIT 10').all(projectId).reverse();
    const { notes } = attachmentBlocks(projectId, { includeImages: false });
    const { text, truncated } = await callModel({
      userId: p.user_id, projectId, purpose: 'cambio', model: config.models.code,
      system: EDITOR_SYSTEM, effort: 'high', maxTokens: 64000,
      content: [{
        type: 'text',
        text: `IDEA ORIGINAL:\n${p.description}\n\nCONVERSACIÓN RECIENTE:\n${history.map((m) => `${m.role === 'user' ? 'Cliente' : 'Equipo'}: ${m.content}`).join('\n')}\n\n` +
          `IMÁGENES DISPONIBLES:\n${notes || '(ninguna)'}\n\nARCHIVOS ACTUALES:\n${serializeFiles(current)}\n\nCAMBIO QUE PIDE EL CLIENTE AHORA:\n${message}`,
      }],
    });
    if (truncated) throw new Error('El cambio era demasiado grande para hacerlo de una vez. Pídelo por partes.');
    const parsed = parseFileBlocks(text);
    if (!Object.keys(parsed.files).length && !parsed.deletes.length) {
      touchProject(projectId, { status: 'ready', stage: 'Tu aplicación está lista', progress: 100 });
      addMessage(projectId, 'assistant', parsed.summary || 'No he necesitado cambiar nada. ¿Puedes explicarme el cambio con otras palabras?');
      return;
    }
    await saveCheckedVersion(p, parsed.files, { summary: parsed.summary || 'Cambios aplicados.', request: message, from: p.current_version, deletes: parsed.deletes });
  });
}

// ---------- 4. Volver a una versión anterior ----------
export function restoreVersion(projectId, number) {
  return runJob(projectId, async () => {
    const p = getProject(projectId);
    touchProject(projectId, { status: 'building', stage: `Recuperando la versión ${number}`, progress: 50 });
    const files = readAppFiles(projectId, number);
    await saveCheckedVersion({ ...p, mode: 'template' }, files, { summary: `He recuperado la versión ${number}.`, request: `Volver a la versión ${number}`, from: number });
  });
}

export function aiModeForNewProject() {
  return aiEnabled() ? 'ai' : 'template';
}
