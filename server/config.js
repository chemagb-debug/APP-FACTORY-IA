// Configuración central. Todo se lee de variables de entorno (ver .env.example).
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const config = {
  root,
  port: Number(process.env.PORT || 3000),
  dataDir: path.resolve(process.env.DATA_DIR || path.join(root, 'data')),
  publicDir: path.join(root, 'public'),
  secureCookies: process.env.SECURE_COOKIES === 'true',
  // IA
  anthropicKey: process.env.ANTHROPIC_API_KEY || '',
  models: {
    // Modelo para entender la idea y hacer preguntas.
    analysis: process.env.AI_MODEL_ANALYSIS || 'claude-opus-5-5',
    // Modelo para programar y modificar la aplicación.
    code: process.env.AI_MODEL_CODE || 'claude-opus-5-5',
  },
  // Red de seguridad del servidor de IA: si un modelo rechaza la petición, otro la continúa.
  aiFallbacks: process.env.AI_FALLBACKS !== 'off',
  // Control de costes
  monthlyBudgetUsd: Number(process.env.AI_MONTHLY_BUDGET_USD || 20),
  maxFixAttempts: Number(process.env.AI_MAX_FIX_ATTEMPTS || 2),
  maxUploadMb: Number(process.env.MAX_UPLOAD_MB || 15),
  // Fase 5: compilación Android con GitHub Actions
  githubBuildToken: process.env.GITHUB_BUILD_TOKEN || '',
  githubBuildRepo: process.env.GITHUB_BUILD_REPO || '',
  // Dirección pública de la plataforma (Render la define sola en RENDER_EXTERNAL_URL).
  publicUrl: (process.env.PUBLIC_URL || process.env.RENDER_EXTERNAL_URL || '').replace(/\/$/, ''),
};

// Precios por millón de tokens (USD). Actualizar si cambian.
export const PRICES = {
  'claude-fable-5-2': { in: 8, out: 40 },
  'claude-opus-5-5': { in: 4, out: 20 },
  'claude-sonnet-5-5': { in: 2, out: 10 },
  'claude-haiku-5-5': { in: 0.1, out: 0.5 },
};

export function aiEnabled() {
  return Boolean(config.anthropicKey);
}

export function buildsEnabled() {
  return Boolean(config.githubBuildToken && config.githubBuildRepo && config.publicUrl);
}
