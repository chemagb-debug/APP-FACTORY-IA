#!/usr/bin/env bash
# Compila una app de APP FACTORY AI como APK y AAB firmados.
# Variables de entrada (las pone el workflow):
#   SOURCE_URL   enlace firmado al ZIP de la versión (vacío = app de ejemplo de sample-www)
#   KEY_URL      enlace firmado, de un solo uso, a la clave de firma (vacío = clave temporal de prueba)
#   APP_ID       identificador Android, p. ej. app.factory.p12
#   APP_NAME     nombre visible
#   VERSION_CODE número entero creciente
#   VERSION_NAME texto, p. ej. 1.0.3
set -euo pipefail
cd "$(dirname "$0")"
WORK="$PWD/work"
OUT="$PWD/out"
rm -rf "$WORK" "$OUT"
mkdir -p "$WORK" "$OUT"

echo "::group::1. Descargar la aplicación"
if [ -n "${SOURCE_URL:-}" ]; then
  curl -fsSL "$SOURCE_URL" -o "$WORK/app.zip"
  mkdir -p "$WORK/unzip"
  unzip -q "$WORK/app.zip" -d "$WORK/unzip"
  WWW_SRC="$(dirname "$(find "$WORK/unzip" -name index.html -path '*/www/*' | head -1)")"
else
  WWW_SRC="$PWD/sample-www"
fi
cp -r "$WWW_SRC" "$WORK/www"
ls -la "$WORK/www"
echo "::endgroup::"

echo "::group::2. Clave de firma"
KS="$WORK/upload.keystore"
if [ -n "${KEY_URL:-}" ]; then
  curl -fsSL "$KEY_URL" -o "$WORK/key.json"
  KS_PASS="$(jq -r .password "$WORK/key.json")"
  echo "::add-mask::$KS_PASS"
  KS_ALIAS="$(jq -r .alias "$WORK/key.json")"
  if [ "$(jq -r .exists "$WORK/key.json")" = "true" ]; then
    jq -r .keystore_b64 "$WORK/key.json" | base64 -d > "$KS"
    NEW_KEY=0
  else
    NEW_KEY=1
  fi
  rm -f "$WORK/key.json"
else
  KS_PASS="prueba-$(openssl rand -hex 8)"; KS_ALIAS="upload"; NEW_KEY=1
fi
if [ "$NEW_KEY" = "1" ]; then
  keytool -genkeypair -v -keystore "$KS" -storetype PKCS12 -alias "$KS_ALIAS" -keyalg RSA -keysize 4096 -validity 10000 \
    -storepass "$KS_PASS" -keypass "$KS_PASS" -dname "CN=${APP_NAME:-App}, O=APP FACTORY AI" >/dev/null
  cp "$KS" "$OUT/upload.keystore"
fi
echo "::endgroup::"

echo "::group::3. Proyecto Android (Capacitor)"
mkdir -p "$WORK/project"
cp package.json "$WORK/project/"
[ -f package-lock.json ] && cp package-lock.json "$WORK/project/"
cd "$WORK/project"
npm install --no-audit --no-fund
mv "$WORK/www" ./www
jq -n --arg id "${APP_ID:-app.factory.demo}" --arg name "${APP_NAME:-App de prueba}" \
  '{appId:$id, appName:$name, webDir:"www", android:{allowMixedContent:false}}' > capacitor.config.json
npx cap add android
npx cap sync android
echo "::endgroup::"

echo "::group::4. Icono y pantalla de presentación"
ICON_SRC="$(jq -r '.icons[0].src // empty' www/manifest.json 2>/dev/null || true)"
mkdir -p assets
if [ -n "$ICON_SRC" ] && [ -f "www/$ICON_SRC" ]; then
  # Convierte el icono (PNG, JPG o SVG) a 1024x1024 sobre fondo del color del tema.
  BG="$(jq -r '.background_color // "#111827"' www/manifest.json)"
  convert -background "$BG" -density 300 "www/$ICON_SRC" -resize 1024x1024 -gravity center -extent 1024x1024 assets/icon-only.png || true
  convert -size 2732x2732 "xc:$BG" assets/splash.png
  cp assets/splash.png assets/splash-dark.png
  if [ -f assets/icon-only.png ]; then
    npx @capacitor/assets generate --android --iconBackgroundColor "$BG" --splashBackgroundColor "$BG" || echo "Aviso: no se pudieron generar los iconos; se usa el icono por defecto."
  fi
fi
echo "::endgroup::"

echo "::group::5. Compilar APK y AAB firmados"
cd android
chmod +x gradlew
SIGN=(-Pandroid.injected.signing.store.file="$KS" -Pandroid.injected.signing.store.password="$KS_PASS"
      -Pandroid.injected.signing.key.alias="$KS_ALIAS" -Pandroid.injected.signing.key.password="$KS_PASS")
VER=(-PversionCode="${VERSION_CODE:-1}" -PversionName="${VERSION_NAME:-1.0.0}")
# Fija versión en build.gradle de la app.
sed -i -E "s/versionCode [0-9]+/versionCode ${VERSION_CODE:-1}/; s/versionName \"[^\"]*\"/versionName \"${VERSION_NAME:-1.0.0}\"/" app/build.gradle
./gradlew --no-daemon assembleRelease bundleRelease "${SIGN[@]}" "${VER[@]}"
cp app/build/outputs/apk/release/*.apk "$OUT/app.apk"
cp app/build/outputs/bundle/release/*.aab "$OUT/app.aab"
echo "::endgroup::"
ls -la "$OUT"
