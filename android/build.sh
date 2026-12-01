#!/usr/bin/env bash
# Constrói o APK do SIGEIA Avaliações sem Gradle: aapt2 + javac + d8 + zipalign + apksigner.
# Uso: bash android/build.sh
set -euo pipefail

RAIZ="$(cd "$(dirname "$0")/.." && pwd)"
ANDROID="$RAIZ/android"
SAIDA="$RAIZ/SIGEIA-Avaliacoes-v2.5.apk"

SDK="${LOCALAPPDATA:-$HOME/AppData/Local}/Android/Sdk"
SDK="$(cygpath -u "$SDK" 2>/dev/null || echo "$SDK")"
BT="$SDK/build-tools/35.0.0"
PLATAFORMA="$SDK/platforms/android-34/android.jar"
JBR="/c/Program Files/Android/Android Studio/jbr/bin"

[ -x "$BT/aapt2.exe" ] || { echo "aapt2 não encontrado em $BT"; exit 1; }
[ -f "$PLATAFORMA" ] || { echo "android.jar não encontrado em $PLATAFORMA"; exit 1; }
[ -f "$JBR/javac.exe" ] || { echo "javac não encontrado em $JBR"; exit 1; }

# d8 e apksigner são ferramentas Java: precisam do JDK, não do JRE antigo do sistema.
export JAVA_HOME="$(cygpath -m "$JBR/..")"
export PATH="$JBR:$PATH"

CONSTRUIR="$ANDROID/build"
rm -rf "$CONSTRUIR"
mkdir -p "$CONSTRUIR/gen" "$CONSTRUIR/classes" "$CONSTRUIR/dex"

echo "== 1/7 copiando o app web para assets/www"
rm -rf "$ANDROID/assets/www"
mkdir -p "$ANDROID/assets/www"
for item in index.html manifest.webmanifest sw.js icon.png assets css js; do
  cp -R "$RAIZ/$item" "$ANDROID/assets/www/"
done

echo "== 2/7 recursos dos ícones (arredondado + adaptive)"
rm -rf "$ANDROID/res/mipmap-"* "$ANDROID/res/mipmap-anydpi-v26"
rm -f "$ANDROID/res/values/colors.xml"
python "$ANDROID/gerar_icones.py"

echo "== 3/7 aapt2 compile"
"$BT/aapt2.exe" compile --dir "$ANDROID/res" -o "$CONSTRUIR/res.zip"

echo "== 4/7 aapt2 link"
"$BT/aapt2.exe" link \
  -o "$CONSTRUIR/base.apk" \
  -I "$PLATAFORMA" \
  --manifest "$ANDROID/AndroidManifest.xml" \
  -A "$ANDROID/assets" \
  --java "$CONSTRUIR/gen" \
  --min-sdk-version 24 \
  --target-sdk-version 34 \
  --version-code 16 \
  --version-name 2.5 \
  "$CONSTRUIR/res.zip"

echo "== 5/7 javac + d8"
"$JBR/javac.exe" -nowarn -source 11 -target 11 \
  -classpath "$PLATAFORMA" \
  -d "$CONSTRUIR/classes" \
  "$ANDROID/java/com/sigeia/avaliacoes/MainActivity.java" \
  "$CONSTRUIR/gen/com/sigeia/avaliacoes/R.java"

D8="$BT/d8"
[ -f "$D8" ] || D8="$BT/d8.bat"
"$D8" --release --min-api 24 --lib "$PLATAFORMA" \
  --output "$CONSTRUIR/dex" \
  $(find "$CONSTRUIR/classes" -name '*.class')

echo "== 6/7 empacotando classes.dex"
python - "$CONSTRUIR/base.apk" "$CONSTRUIR/dex/classes.dex" <<'PY'
import sys, zipfile
apk, dex = sys.argv[1], sys.argv[2]
with zipfile.ZipFile(apk, "a", zipfile.ZIP_DEFLATED) as z:
    z.write(dex, "classes.dex")
PY

"$BT/zipalign.exe" -f -p 4 "$CONSTRUIR/base.apk" "$CONSTRUIR/aligned.apk"

echo "== 7/7 assinando"
CHAVE="$ANDROID/sigeia_avaliacoes.jks"
if [ ! -f "$CHAVE" ]; then
  "$JBR/keytool.exe" -genkeypair -v -keystore "$CHAVE" -storetype PKCS12 \
    -alias sigeiavaliacoes -keyalg RSA -keysize 2048 -validity 10950 \
    -storepass 'Hjn905025*' -keypass 'Hjn905025*' \
    -dname "CN=Henrique, OU=Finalizado, O=SIGEIA, L=Belo Horizonte, ST=MG, C=BR"
fi

"$BT/apksigner.bat" sign \
  --ks "$CHAVE" --ks-key-alias sigeiavaliacoes \
  --ks-pass "pass:Hjn905025*" --key-pass "pass:Hjn905025*" \
  --min-sdk-version 24 \
  --out "$SAIDA" "$CONSTRUIR/aligned.apk"

"$BT/apksigner.bat" verify --min-sdk-version 24 "$SAIDA"
ls -lh "$SAIDA"
echo "APK pronto: $SAIDA"
