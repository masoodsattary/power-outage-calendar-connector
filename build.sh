#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
sdk="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}"
: "${sdk:?Set ANDROID_HOME to the Android SDK path}"
tools="$sdk/build-tools/35.0.1"
platform="$sdk/platforms/android-35/android.jar"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
mkdir -p build "$work/classes" "$work/dex"
"$tools/aapt2" compile --dir app/res -o "$work/resources.zip"
"$tools/aapt2" link -I "$platform" --manifest app/AndroidManifest.xml -A app/assets \
    -o "$work/unsigned.apk" "$work/resources.zip"
mapfile -d '' sources < <(find app/src -name '*.java' -print0)
javac -encoding UTF-8 --release 8 -classpath "$platform" -d "$work/classes" "${sources[@]}"
mapfile -d '' classes < <(find "$work/classes" -name '*.class' -print0)
"$tools/d8" --min-api 26 --lib "$platform" --output "$work/dex" "${classes[@]}"
zip -q -j "$work/unsigned.apk" "$work/dex/classes.dex"
"$tools/zipalign" -f -p 4 "$work/unsigned.apk" build/PowerOutageCalendar-unsigned.apk
if [[ -n "${APK_KEYSTORE:-}" ]]; then
    : "${APK_KEY_ALIAS:?Set APK_KEY_ALIAS}"
    : "${APK_KEYSTORE_PASSWORD_FILE:?Set APK_KEYSTORE_PASSWORD_FILE}"
    "$tools/apksigner" sign --ks "$APK_KEYSTORE" --ks-key-alias "$APK_KEY_ALIAS" \
        --ks-pass "file:$APK_KEYSTORE_PASSWORD_FILE" --out build/PowerOutageCalendar-Android.apk \
        build/PowerOutageCalendar-unsigned.apk
    "$tools/apksigner" verify build/PowerOutageCalendar-Android.apk
fi
