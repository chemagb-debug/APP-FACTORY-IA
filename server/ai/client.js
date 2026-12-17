// Capa de acceso a modelos de IA. Todo el sistema llama a la IA a través de
// callModel(), de modo que añadir otro proveedor solo requiere tocar este archivo.
import Anthropic from '@anthropic-ai/sdk';
import { config, PRICES } from '../config.js';
import { db } from '../db.js';

let client = null;
function getClient() {
  if (!client) client = new Anthropic({ apiKey: config.anthropicKey });
  return client;
}

export class BudgetError extends Error {}
export class AiRefusalError extends Error {}

export function monthlySpend(userId) {
  const row = db
    .prepare("SELECT COALESCE(SUM(cost_usd),0) AS total FROM ai_usage WHERE user_id = ? AND created_at >= date('now','start of month')")
    .get(userId);
  return row.total;
}

function recordUsage({ userId, projectId, purpose, model, usage }) {
  const price = PRICES[model] || PRICES['claude-opus-5-5'];
  const input = (usage.input_tokens || 0) + (usage.cache_creation_input_tokens || 0) + (usage.cache_read_input_tokens || 0);
  const output = usage.output_tokens || 0;
  const cost = (input * price.in + output * price.out) / 1e6;
  db.prepare(
    'INSERT INTO ai_usage (user_id, project_id, purpose, model, input_tokens, output_tokens, cost_usd) VALUES (?, ?, ?, ?, ?, ?, ?)',
  ).run(userId, projectId ?? null, purpose, model, input, output, cost);
  return cost;
}

/**
 * Llama al modelo con streaming (evita cortes en respuestas largas) y devuelve el texto final.
 * content: array de bloques (texto, imagen, documento) del mensaje del usuario.
 */
export async function callModel({ userId, projectId, purpose, model, system, content, effort = 'high', maxTokens = 64000, onText }) {
  if (monthlySpend(userId) >= config.monthlyBudgetUsd) {
    throw new BudgetError(
      `Has alcanzado el límite mensual de uso de IA (${config.monthlyBudgetUsd} USD). Puedes ampliarlo en la configuración del servidor.`,
    );
  }
  const params = {
    model,
    max_tokens: maxTokens,
    system,
    thinking: { type: 'adaptive' },
    output_config: { effort },
    messages: [{ role: 'user', content }],
  };
  let stream;
  if (config.aiFallbacks) {
    // Si el modelo principal rechaza la petición, el servidor de IA la reintenta con otro modelo.
    stream = getClient().beta.messages.stream({ ...params, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' });
  } else {
    stream = getClient().messages.stream(params);
  }
  if (onText) stream.on('text', (delta) => onText(delta));
  const message = await stream.finalMessage();
  recordUsage({ userId, projectId, purpose, model: message.model || model, usage: message.usage });

  if (message.stop_reason === 'refusal') {
    throw new AiRefusalError('La IA no ha podido procesar esta petición. Prueba a describirla de otra forma.');
  }
  const text = message.content
    .filter((b) => b.type === 'text')
    .map((b) => b.text)
    .join('');
  return { text, truncated: message.stop_reason === 'max_tokens' };
}

// Extrae el primer objeto JSON de un texto (por si el modelo añade algo alrededor).
export function parseJsonLoose(text) {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end === -1) throw new Error('La IA no devolvió datos válidos.');
  return JSON.parse(text.slice(start, end + 1));
}
