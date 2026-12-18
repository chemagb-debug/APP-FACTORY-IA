# APP FACTORY AI: arquitectura y plan por fases

Versión del documento: 0.1 (17 de diciembre de 2026)

## 1. Qué es

Una plataforma web donde una persona sin conocimientos técnicos describe una aplicación con sus palabras,
adjunta fotos y documentos, pulsa **CREAR MI APLICACIÓN** y recibe una aplicación real que puede probar,
modificar hablando y descargar. La salida final es un APK (instalación directa) y un AAB (Google Play).

## 2. Decisión técnica clave: qué tipo de app se genera

Las apps generadas son **aplicaciones web de una sola página (HTML + CSS + JavaScript, sin dependencias de internet)**
que después se empaquetan como app Android nativa con **Capacitor**.

Por qué:

- Un único código sirve para la vista previa en el navegador, la app web y el APK/AAB. Lo que el usuario prueba es exactamente lo que se instala.
- La IA genera HTML/CSS/JS con mucha más fiabilidad que proyectos Kotlin/Gradle completos, y cada cambio pedido por chat se aplica en segundos.
- Capacitor da acceso a funciones nativas (notificaciones locales, cámara, archivos, compartir) mediante plugins oficiales cuando hagan falta.
- Compilar un APK desde este código es un proceso estándar y automatizable (Gradle en un contenedor), sin Android Studio.

Limitación honesta: juegos 3D exigentes o apps que necesiten componentes nativos muy específicos no encajan bien en este enfoque.

## 3. Componentes

```
 Navegador del usuario
   │  interfaz (public/)                     vista previa (otro origen, enlace firmado)
   ▼                                           ▲
 ┌──────────────────────── Servidor de la plataforma (server/) ───────────────────────┐
 │ API REST + sesiones │ Cadena de trabajo (pipeline.js) │ Comprobador (checker.js)   │
 │ auth.js  db.js      │  analizar → preguntar → construir│ revisión estática + prueba │
 │ storage.js          │  → comprobar → corregir → versión│ en navegador simulado      │
 │                     │  cambios por chat, restaurar      │ (jsdom), pulsa cada botón  │
 └──────────┬──────────┴───────────────┬───────────────────┴───────────────────────────┘
            │                          │
     SQLite (→ PostgreSQL)      Capa de IA (server/ai/client.js)
     disco (→ S3/GCS)           Claude por API · control de costes · varios modelos
            │
            ▼ (Fase 5)
     Cola de compilación ──► Trabajadores Android (Docker: JDK + Android SDK + Capacitor)
                               └─► APK / AAB firmados ──► almacenamiento ──► descarga
            ▼ (Fase 6)
     Google Play Developer API (OAuth / cuenta de servicio del usuario)
```

### 3.1 Servidor de la plataforma (hecho)
- **Node.js 22 + Express**. Sin compilación de interfaz: la web es HTML/CSS/JS ligero.
- **Usuarios**: registro e inicio de sesión, contraseñas con scrypt, sesión en cookie httpOnly, límite de intentos.
- **Protección**: cabecera anti-CSRF obligatoria en la API; cada usuario solo ve sus proyectos.
- **Vista previa aislada**: las apps generadas se sirven desde otro puerto/origen con un enlace firmado (HMAC, caduca en 7 días)
  y una política de seguridad de contenido que bloquea conexiones externas. El código generado no puede leer la sesión del usuario.

### 3.2 Inteligencia artificial (hecho)
- `server/ai/client.js` es el único punto que habla con la IA. Cambiar o añadir proveedores no afecta al resto.
- Modelos configurables por tarea: `AI_MODEL_ANALYSIS` (entender la idea) y `AI_MODEL_CODE` (programar). Por defecto Claude Opus 5.5.
- Respuesta en streaming (evita cortes en apps grandes), pensamiento adaptativo, nivel de esfuerzo por tarea.
- Red de seguridad: si un modelo rechaza una petición, el servicio de IA la reintenta con otro modelo (`AI_FALLBACKS`).
- Fotos y PDF se envían a la IA para que los entienda; los logotipos se copian a la app (`assets/`).
- "Equipo" de IA definido en `server/ai/prompts.js`: analista, constructor, editor y corrector, con un contrato estricto de cómo debe ser la app.

### 3.3 Comprobación automática (hecho)
Cada versión pasa por `checker.js` antes de mostrarse:
1. Archivos obligatorios, sintaxis de todo el JavaScript, `manifest.json` válido, iconos existentes, sin recursos de internet.
2. La app se abre en un navegador simulado, se recorren todas las pantallas enlazadas y se pulsan los botones (rellenando formularios).
   Se registran errores de JavaScript y **botones sin ninguna acción asociada**.
3. Si hay problemas, la IA recibe el informe y corrige (hasta `AI_MAX_FIX_ATTEMPTS` veces). El informe se guarda con la versión.

### 3.4 Proyectos y versiones (hecho)
- Cada versión es una carpeta completa con el código fuente. Nunca se sobrescribe: los cambios crean una versión nueva.
- Se puede volver a cualquier versión anterior (crea otra versión nueva, sin perder historial).
- Fotos y documentos originales se conservan por proyecto.

### 3.5 Control de costes (hecho)
- Cada llamada a la IA registra tokens y coste estimado (`ai_usage`). Límite mensual por usuario (`AI_MONTHLY_BUDGET_USD`).
- El usuario ve su gasto del mes en la barra superior.

## 4. Estado por fases

| Fase | Qué incluye | Estado |
|---|---|---|
| 1. Plataforma web y panel | Cuentas, crear proyecto con fotos/documentos/instrucciones, mis aplicaciones, filtros, estados, historial | **Funciona** |
| 2. Asistente que interpreta | Plan en lenguaje sencillo, preguntas solo si faltan datos, mejoras opcionales que el usuario acepta, avisos de limitaciones | **Funciona** (requiere clave de IA) |
| 3. Generación real | App completa con pantallas, navegación, datos guardados, iconos, logotipo, adaptable; pruebas y autocorrección | **Funciona** (requiere clave de IA) |
| 4. Vista previa y cambios por chat | Móvil/tablet en pantalla, enlace para el móvil real, cambios conversacionales, versiones, restaurar | **Funciona** (requiere clave de IA) |
| 5. Compilación APK/AAB | APK y AAB firmados con GitHub Actions + Capacitor, clave por app cifrada, descarga | **Funciona** (necesita GITHUB_BUILD_TOKEN) |
| 6. Asistente Google Play | Ver sección 6 | Diseñada, pendiente |
| 7. Pruebas, seguridad, optimización | Ver sección 7 | Parcial (pruebas básicas hechas) |

**Modo plantilla**: sin clave de IA, la plataforma funciona de punta a punta generando una app base real
(lista con alta/edición/borrado, buscador, favoritos, ajustes) con el nombre, colores y logotipo del usuario.
Sirve para probar la plataforma; no sustituye a la IA y la interfaz lo indica claramente.

## 5. Fase 5: compilación real de APK y AAB

**Implementado (v0.2) con GitHub Actions**: al pulsar «Fabricar APK y AAB», la plataforma (`server/builds.js`) lanza el workflow
`.github/workflows/build-android.yml` con enlaces firmados y de corta duración. El workflow descarga la versión, descarga la clave de firma
(enlace de un solo uso), ejecuta `build-android/build.sh` (Capacitor 9, iconos y splash con `@capacitor/assets`, Gradle `assembleRelease bundleRelease`
firmado) y devuelve APK, AAB y, la primera vez, el almacén de claves, que la plataforma guarda cifrado (AES-256-GCM).
Cada compilación sube `versionCode`. Si el workflow falla, avisa a la plataforma; si no responde en 45 minutos se da por fallida.

Diseño original y evolución prevista:

- **Trabajador de compilación**: imagen Docker con JDK 21, Android SDK (command-line tools, build-tools, platform reciente), Node y Capacitor.
  Proceso: copiar `www/` de la versión → `npx cap add android` con `appId` único por proyecto → generar iconos y splash
  (`@capacitor/assets`) → `./gradlew assembleRelease bundleRelease` → firmar → guardar.
- **Cola**: Redis + BullMQ (o la cola gestionada del proveedor cloud). Un trabajador por compilación, tiempo máximo, caché de Gradle compartida.
- **Dónde ejecutarlo**: máquinas propias, Cloud Run Jobs/AWS Batch, o GitHub Actions como opción barata al principio.
- **Firma y claves**: una clave de subida por app, generada en el servidor, cifrada con un KMS (Google Cloud KMS / AWS KMS) y nunca mostrada.
  Se recomienda activar *Play App Signing* para que Google custodie la clave final. El usuario puede descargar una copia cifrada de su clave.
- **Versión**: `versionCode` automático e incremental por compilación; `versionName` editable por el usuario en lenguaje sencillo.
- **Coste**: cada compilación tarda unos minutos de CPU; se contabiliza igual que el uso de IA.

Nota: el entorno donde se ha construido esta primera versión no tiene acceso a los servidores de descarga del Android SDK,
por eso la compilación no se ha podido verificar todavía. Es lo primero a montar en la Fase 5.

## 6. Fase 6: asistente de publicación en Google Play (diseño)

Lo que automatiza la plataforma:
- AAB firmado, textos de la ficha (título, descripción corta y larga) generados por IA y editables,
  capturas de pantalla tomadas automáticamente de la vista previa en tamaños de móvil y tablet, icono 512×512, gráfico destacado 1024×500.
- Borrador de política de privacidad según lo que hace la app (y una página pública para alojarla).
- Respuestas sugeridas para el cuestionario de clasificación de contenido y la sección de seguridad de datos.
- Revisión previa: permisos, nivel de API objetivo, tamaños de imágenes, longitud de textos, enlaces obligatorios.
- Con autorización del usuario, subida mediante la **Google Play Developer API (Publishing API)**: crear edición, subir AAB,
  actualizar ficha e imágenes, asignar a una pista de pruebas o producción en estado borrador.

Lo que exige Google y debe hacer el usuario (la plataforma lo explica paso a paso con imágenes):
- Crear su cuenta de desarrollador (pago único) y verificar su identidad.
- Crear la app en Play Console: la API no permite crear apps nuevas, y la primera subida suele hacerse desde la consola.
- Dar acceso a la plataforma (cuenta de servicio o inicio de sesión con Google) con los permisos mínimos.
- Cuentas personales nuevas: Google exige una prueba cerrada con al menos 12 testers durante 14 días antes de poder publicar en producción.
- El envío final a revisión lo confirma siempre el usuario.

## 7. Fase 7: pruebas, seguridad y optimización (plan)
- Pruebas en navegador real (Playwright) además del simulado, capturas automáticas por pantalla, pruebas de accesibilidad y rendimiento.
- Pruebas del APK en emulador Android (Firebase Test Lab o emulador en el trabajador).
- PostgreSQL y almacenamiento de objetos (S3/GCS) con copias de seguridad; secretos en un gestor de secretos.
- Verificación de correo, recuperación de contraseña, 2FA opcional, registros de auditoría.
- Planes de pago (Stripe) ligados a los límites de IA y compilación.
- Caché de instrucciones de la IA para abaratar cambios repetidos; modelo más económico para tareas simples si se decide.

## 8. Servicios externos necesarios

| Servicio | Para qué | ¿De pago? | Estado |
|---|---|---|---|
| API de Claude (Anthropic) | Entender, diseñar, programar, corregir | Sí, por uso | Integrado: falta la clave |
| Servidor/VPS o cloud | Alojar la plataforma | Sí | Pendiente |
| Trabajadores de compilación Android | APK/AAB | Sí (CPU) o gratis limitado con GitHub Actions | Fase 5 |
| KMS / gestor de secretos | Proteger claves de firma | Sí (céntimos) | Fase 5 |
| Cuenta de desarrollador Google Play (del usuario) | Publicar | 25 $ una vez, la paga el usuario | Fase 6 |
| Google Play Developer API | Subir versiones y fichas | Gratis | Fase 6 |
| Stripe | Cobrar a los clientes | Comisión por venta | Fase 7 |
