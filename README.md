# APP FACTORY AI · Tu fábrica de aplicaciones

Plataforma que convierte una idea explicada con palabras (más fotos y documentos) en una aplicación real,
que el usuario prueba en un móvil en pantalla, modifica hablando y descarga.

Arquitectura completa, estado por fases y servicios necesarios: [docs/ARQUITECTURA.md](docs/ARQUITECTURA.md).

## Qué funciona en esta versión (0.1)

- Cuentas de usuario y espacio privado: mis aplicaciones, en construcción, terminadas.
- Pantalla de creación: idea, fotos/logotipo, documentos (PDF, TXT, MD, CSV, JSON), instrucciones adicionales, botón CREAR.
- La IA entiende la idea, explica el plan sin tecnicismos, pregunta solo lo imprescindible y propone mejoras opcionales.
- La IA programa la app completa, la prueba automáticamente pulsando todos los botones y corrige los errores que encuentre.
- Vista previa interactiva en móvil o tablet y enlace para abrirla en el móvil real.
- Cambios por conversación («botones más grandes», «añade una pantalla de favoritos»), con historial de versiones y vuelta atrás.
- Descarga del código completo de la app (ZIP).
- Control del gasto de IA por usuario y mes.

- Fabricación de APK y AAB firmados con GitHub Actions (Fase 5).

Pendiente (fases 6 y 7): asistente de Google Play, pagos, pruebas en Android real.

## Ponerlo en marcha

Requisitos: Node.js 22.5 o superior.

```bash
npm install
cp .env.example .env        # y pon tu ANTHROPIC_API_KEY
node --env-file=.env --no-warnings server/index.js
```

Abre http://localhost:3000. La vista previa de las apps se sirve en el puerto 3001.

Sin `ANTHROPIC_API_KEY` la plataforma arranca en **modo plantilla**: todo el recorrido funciona,
pero la app generada es una base fija personalizada (nombre, colores, logotipo) en vez de una app a medida.

## Usarla desde el móvil (sin ordenador): Render

1. Entra en https://render.com desde el navegador del móvil y pulsa «Get Started» con tu cuenta de GitHub.
2. Pulsa «New +» → «Blueprint» y elige el repositorio `app-factory-ai` (si no aparece, dale permiso a Render en GitHub).
3. Render pedirá dos valores:
   - `INVITE_CODE`: una palabra secreta que solo tú conozcas. Se pide al crear cuenta en la plataforma y evita que extraños gasten tu IA.
   - `ANTHROPIC_API_KEY`: tu clave de la API de Claude (déjala vacía para usar el modo plantilla).
4. Pulsa «Apply». En unos minutos tendrás una dirección `https://app-factory-ai-xxxx.onrender.com`. Ábrela en el móvil y crea tu cuenta.

Limitaciones del plan gratuito de Render: se duerme tras 15 minutos sin uso (tarda ~1 minuto en despertar) y **el disco no es permanente**:
al reiniciarse se pierden cuentas y proyectos. Para conservarlos, en Render cambia el plan a «Starter» y añade un disco montado en `/var/data`
con la variable `DATA_DIR=/var/data`.

## Producción

- Servir detrás de HTTPS (Caddy/Nginx) con `SECURE_COOKIES=true`.
- Dar a la vista previa su propio subdominio y ponerlo en `PREVIEW_ORIGIN`.
- Hacer copia de seguridad de la carpeta `DATA_DIR` (base de datos y proyectos).

## Estructura

```
server/
  index.js       API, interfaz y servidor de vista previa
  pipeline.js    entender → preguntar → construir → comprobar → corregir → versión; cambios por chat
  checker.js     pruebas automáticas de cada versión (navegador simulado)
  ai/client.js   acceso a la IA, streaming, costes, límites
  ai/prompts.js  instrucciones del "equipo" de IA y contrato de la app generada
  ai/template.js modo plantilla (sin IA)
  auth.js db.js storage.js export.js
public/          interfaz web (HTML/CSS/JS sin dependencias)
test/            pruebas automáticas de la plataforma (npm test)
docs/            arquitectura y plan
```
