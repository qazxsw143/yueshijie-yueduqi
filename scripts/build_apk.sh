#!/bin/bash
# 从源码构建 APK。需要 JDK 8+、Android SDK（build-tools 35.0.0 / android-35）、Python 3。
# 用法：ANDROID_HOME=/path/to/Sdk KS_PASS=<密码> bash scripts/build_apk.sh
set -e

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SDK="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-$HOME/AppData/Local/Android/Sdk}}"
BT="$SDK/build-tools/35.0.0"
JAR="$SDK/platforms/android-35/android.jar"
KS_PASS="${KS_PASS:?need KS_PASS}"
KS="${KEYSTORE:-$ROOT/build/release.jks}"
OUT="${OUT_APK:-$ROOT/app/阅视界-电视小说阅读器.apk}"
BUILD="$ROOT/build"

pick() { if [ -f "$BT/$1.exe" ]; then echo "$BT/$1.exe"; elif [ -f "$BT/$1.bat" ]; then echo "$BT/$1.bat"; else echo "$BT/$1"; fi; }
AAPT2="$(pick aapt2)"
D8="$(pick d8)"
ZIPALIGN="$(pick zipalign)"
APKSIGNER="$(pick apksigner)"

for f in "$AAPT2" "$JAR" "$D8" "$ZIPALIGN" "$APKSIGNER"; do
  [ -f "$f" ] || { echo "缺少 Android SDK 组件：$f（请设置 ANDROID_HOME）" >&2; exit 1; }
done
command -v javac >/dev/null || { echo "缺少 javac，请安装 JDK 并加入 PATH" >&2; exit 1; }
command -v keytool >/dev/null || { echo "缺少 keytool，请安装 JDK 并加入 PATH" >&2; exit 1; }

echo "[1/8] 准备构建目录"
mkdir -p "$BUILD/assets" "$BUILD/gen" "$BUILD/classes" "$BUILD/dex" "$BUILD/res" "$BUILD/src"
cp -r "$ROOT/src/android/res/." "$BUILD/res/"
cp -r "$ROOT/src/android/src/." "$BUILD/src/"
cp "$ROOT/src/android/AndroidManifest.xml" "$BUILD/AndroidManifest.xml"
cp "$ROOT/web/阅视界-电视小说阅读器.html" "$BUILD/assets/index.html"

echo "[2/8] 生成签名密钥（若不存在）"
if [ ! -f "$KS" ]; then
  keytool -genkeypair -v -keystore "$KS" -alias tvnovel \
    -keyalg RSA -keysize 2048 -validity 10000 \
    -storepass "$KS_PASS" -keypass "$KS_PASS" \
    -dname "CN=YueShiJie, OU=TVReader, O=YueShiJie, L=China, S=China, C=CN" >/dev/null 2>&1
fi

echo "[3/8] 编译资源"
cd "$BUILD"
rm -f res.zip base.apk aligned.apk reader.apk
"$AAPT2" compile --dir res -o res.zip

echo "[4/8] 链接资源与清单"
"$AAPT2" link -o base.apk -I "$JAR" --manifest AndroidManifest.xml \
  --java gen -R res.zip -A assets --auto-add-overlay \
  --min-sdk-version 21 --target-sdk-version 34

echo "[5/8] 编译 Java"
rm -rf classes/* gen/com/yueshijie/tvreader/R.java
mkdir -p classes
javac --release 8 -encoding UTF-8 -cp "$JAR" -d classes \
  gen/com/yueshijie/tvreader/R.java \
  src/com/yueshijie/tvreader/MainActivity.java

echo "[6/8] 转换为 DEX 并对齐"
mkdir -p dex
"$D8" --lib "$JAR" --output dex $(find classes -name '*.class')
python3 -c "import zipfile; z=zipfile.ZipFile('base.apk','a',zipfile.ZIP_DEFLATED); z.write('dex/classes.dex','classes.dex'); z.close()"
"$ZIPALIGN" -f -p 4 base.apk aligned.apk

echo "[7/8] 签名"
"$APKSIGNER" sign --ks "$KS" --ks-pass pass:"$KS_PASS" --key-pass pass:"$KS_PASS" \
  --out reader.apk aligned.apk
"$APKSIGNER" verify --verbose reader.apk

echo "[8/8] 输出成品"
cp reader.apk "$OUT"
ls -lh "$OUT"
