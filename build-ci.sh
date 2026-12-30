#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")" && pwd)"
MOD_DIR="$ROOT_DIR/module"
OUT_DIR="$ROOT_DIR/build"
TOOLS_DIR="$ROOT_DIR/.ci-tools"

ANDROID_SDK="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}"
if [ -z "$ANDROID_SDK" ] || [ ! -d "$ANDROID_SDK" ]; then
    echo "ERROR: ANDROID_HOME / ANDROID_SDK_ROOT is not set." >&2
    exit 1
fi

BUILD_TOOLS_DIR="$(ls -d "$ANDROID_SDK"/build-tools/* 2>/dev/null | sort -V | tail -n 1)"
ANDROID_JAR="$(ls -d "$ANDROID_SDK"/platforms/android-*/android.jar 2>/dev/null | sort -V | tail -n 1)"

if [ -z "$BUILD_TOOLS_DIR" ] || [ ! -f "$ANDROID_JAR" ]; then
    echo "ERROR: Android build-tools or android.jar not found in $ANDROID_SDK" >&2
    exit 1
fi

AAPT2="$BUILD_TOOLS_DIR/aapt2"
AAPT="$BUILD_TOOLS_DIR/aapt"
D8="$BUILD_TOOLS_DIR/d8"
ZIPALIGN="$BUILD_TOOLS_DIR/zipalign"

mkdir -p "$TOOLS_DIR"

XPOSED_API_JAR="$TOOLS_DIR/api-82.jar"
if [ ! -f "$XPOSED_API_JAR" ]; then
    echo "[deps] Downloading Xposed API 82..."
    curl -fsSL "https://maven.aliyun.com/repository/jcenter/de/robv/android/xposed/api/82/api-82.jar" -o "$XPOSED_API_JAR"
fi

UBER_SIGNER_JAR="$TOOLS_DIR/uber-apk-signer-1.3.0.jar"
if [ ! -f "$UBER_SIGNER_JAR" ]; then
    echo "[deps] Downloading uber-apk-signer 1.3.0..."
    curl -fsSL "https://github.com/patrickfav/uber-apk-signer/releases/download/v1.3.0/uber-apk-signer-1.3.0.jar" -o "$UBER_SIGNER_JAR"
fi

VERSION_NAME="${1:-}"
if [ -z "$VERSION_NAME" ]; then
    VERSION_NAME="$(grep -oE 'android:versionName="[^"]+"' "$MOD_DIR/AndroidManifest.xml" | head -n 1 | cut -d'"' -f2)"
fi
VERSION_NAME="${VERSION_NAME#v}"
VERSION_NAME="${VERSION_NAME#V}"
APK_OUT="$ROOT_DIR/DiscordPro-v${VERSION_NAME}.apk"

rm -rf "$OUT_DIR"
mkdir -p "$OUT_DIR/gen" "$OUT_DIR/obj" "$OUT_DIR/dex" "$OUT_DIR/apk/signed"

if [ -x "$AAPT2" ]; then
    echo "[1/5] Packaging resources & assets with aapt2 ($BUILD_TOOLS_DIR)..."
    "$AAPT2" compile --dir "$MOD_DIR/res" -o "$OUT_DIR/res.zip"
    "$AAPT2" link \
        -I "$ANDROID_JAR" \
        --manifest "$MOD_DIR/AndroidManifest.xml" \
        -A "$MOD_DIR/assets" \
        --java "$OUT_DIR/gen" \
        -o "$OUT_DIR/apk/unsigned.apk" \
        "$OUT_DIR/res.zip"
else
    echo "[1/5] Packaging resources & assets with aapt ($BUILD_TOOLS_DIR)..."
    "$AAPT" package -f -m \
        -J "$OUT_DIR/gen" \
        -M "$MOD_DIR/AndroidManifest.xml" \
        -S "$MOD_DIR/res" \
        -A "$MOD_DIR/assets" \
        -I "$ANDROID_JAR" \
        -F "$OUT_DIR/apk/unsigned.apk"
fi

echo "[2/5] Compiling Java sources (target 8)..."
mapfile -t JAVA_FILES < <(find "$MOD_DIR/src" "$OUT_DIR/gen" -name '*.java')
javac --release 8 \
    -cp "$ANDROID_JAR:$XPOSED_API_JAR" \
    -d "$OUT_DIR/obj" \
    "${JAVA_FILES[@]}"

echo "[3/5] Converting .class -> classes.dex with d8..."
mapfile -t CLASS_FILES < <(find "$OUT_DIR/obj" -name '*.class')
"$D8" \
    --min-api 28 \
    --lib "$ANDROID_JAR" \
    --output "$OUT_DIR/dex" \
    "${CLASS_FILES[@]}"

echo "[4/5] Adding classes.dex to APK & zipaligning..."
(cd "$OUT_DIR/dex" && zip -q -j "$OUT_DIR/apk/unsigned.apk" classes.dex)
"$ZIPALIGN" -f 4 "$OUT_DIR/apk/unsigned.apk" "$OUT_DIR/apk/aligned.apk"

echo "[5/5] Signing APK with uber-apk-signer..."
java -jar "$UBER_SIGNER_JAR" \
    --apks "$OUT_DIR/apk/aligned.apk" \
    --out "$OUT_DIR/apk/signed" \
    --skipZipAlign

cp "$OUT_DIR/apk/signed/aligned-debugSigned.apk" "$APK_OUT"
echo "BUILD SUCCESS: $APK_OUT"
ls -lh "$APK_OUT"
