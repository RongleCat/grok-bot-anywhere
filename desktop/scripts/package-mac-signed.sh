#!/usr/bin/env bash
# 用本机 Developer ID 签名嵌套 native，再打公证 DMG
# 2026-11-01 arch: arm64|x64；依赖 ~/.gba-signing/env
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
NODE="${NODE:-node}"
ARCH="${1:-arm64}"
ENV_FILE="${GBA_SIGNING_ENV:-$HOME/.gba-signing/env}"
[[ -f "$ENV_FILE" ]] || { echo "missing $ENV_FILE" >&2; exit 1; }
set -a
# shellcheck disable=SC1090
source "$ENV_FILE"
set +a
: "${CSC_NAME:?}" "${APPLE_API_ISSUER:?}" "${APPLE_TEAM_ID:?}"
# ~/.gba-signing/env 用 APPLE_API_KEY=KeyID + APPLE_API_KEY_PATH；electron-builder 要 KEY=路径、KEY_ID=ID
if [[ -n "${APPLE_API_KEY_PATH:-}" ]]; then
  export APPLE_API_KEY_ID="${APPLE_API_KEY_ID:-$APPLE_API_KEY}"
  export APPLE_API_KEY="$APPLE_API_KEY_PATH"
fi
: "${APPLE_API_KEY:?}" "${APPLE_API_KEY_ID:?}"
[[ -f "$APPLE_API_KEY" ]] || { echo "missing API key file: $APPLE_API_KEY" >&2; exit 1; }

# codesign 要完整 identity；electron-builder 的 CSC_NAME 不能带 Developer ID Application: 前缀
ID="$CSC_NAME"
export CSC_NAME="${CSC_NAME#Developer ID Application: }"
COMPANION="$ROOT/native/GrokBotCompanion.app"
MENU="$ROOT/native/GrokBotMenuHost.app"
SHARE_ENT="$MENU/Contents/Resources/share.entitlements"
MAIN_ENT="$ROOT/build/entitlements.mac.plist"

codesign --force --options runtime --timestamp --entitlements "$MAIN_ENT" --sign "$ID" "$COMPANION"
for appex in "$MENU"/Contents/PlugIns/*.appex; do
  codesign --force --options runtime --timestamp --entitlements "$SHARE_ENT" --sign "$ID" "$appex"
done
codesign --force --options runtime --timestamp --sign "$ID" "$MENU"
codesign --verify --deep --strict "$COMPANION"
codesign --verify --deep --strict "$MENU"

cd "$ROOT"
"$NODE" scripts/build.mjs
unset CSC_IDENTITY_AUTO_DISCOVERY || true
export CSC_IDENTITY_AUTO_DISCOVERY=true
# Build a zip target first so electron-builder writes app-update.yml before
# signing. The temporary zip is replaced after notarization/stapling below.
# Its built-in staple step is a single CloudKit request and flakes on CI
# networks; notarize and staple the app here with retries before the DMG.
"$NODE" node_modules/electron-builder/cli.js --mac zip --"$ARCH" --config.mac.notarize=false --publish never

VERSION="$("$NODE" -p "require('./package.json').version")"
if [[ "$ARCH" == "arm64" ]]; then
  APP="$ROOT/release/mac-arm64/Grok Bot Anywhere.app"
  DMG="$ROOT/release/Grok Bot Anywhere-$VERSION-arm64.dmg"
else
  APP="$ROOT/release/mac/Grok Bot Anywhere.app"
  DMG="$ROOT/release/Grok Bot Anywhere-$VERSION.dmg"
fi
[[ -d "$APP" ]] || { echo "missing $APP" >&2; exit 1; }
[[ -f "$APP/Contents/Resources/app-update.yml" ]] || { echo "missing app-update.yml in $APP" >&2; exit 1; }
APP_ZIP="$ROOT/release/Grok Bot Anywhere-$VERSION-$ARCH.zip"
ditto -c -k --keepParent "$APP" "$APP_ZIP"
xcrun notarytool submit "$APP_ZIP" --key "$APPLE_API_KEY" --key-id "$APPLE_API_KEY_ID" --issuer "$APPLE_API_ISSUER" --wait
rm -f "$APP_ZIP"
for attempt in 1 2 3 4; do
  if xcrun stapler staple "$APP"; then break; fi
  [[ "$attempt" -lt 4 ]] || { echo "app stapler failed after $attempt attempts" >&2; exit 1; }
  echo "app stapler attempt $attempt failed; retrying..." >&2
  sleep $((attempt * 10))
done
xcrun stapler validate "$APP"
"$NODE" node_modules/electron-builder/cli.js --mac dmg --"$ARCH" --prepackaged "$APP" --config.mac.notarize=false --publish never
[[ -f "$DMG" ]] || { echo "missing $DMG after prepackaged build" >&2; exit 1; }
xcrun notarytool submit "$DMG" --key "$APPLE_API_KEY" --key-id "$APPLE_API_KEY_ID" --issuer "$APPLE_API_ISSUER" --wait
# CloudKit's ticket-delivery endpoint occasionally drops a connection after
# notarization has already been accepted. Retry the staple instead of leaving
# an accepted but unstapled DMG.
for attempt in 1 2 3 4; do
  if xcrun stapler staple "$DMG"; then break; fi
  [[ "$attempt" -lt 4 ]] || { echo "stapler failed after $attempt attempts" >&2; exit 1; }
  echo "stapler attempt $attempt failed; retrying..." >&2
  sleep $((attempt * 10))
done
xcrun stapler validate "$DMG"

# The in-app updater consumes a zip, not the DMG. Build it from the already
# signed/notarized/stapled app so Squirrel.Mac can replace the running bundle.
if [[ "$ARCH" == "arm64" ]]; then
  ZIP="$ROOT/release/Grok Bot Anywhere-$VERSION-arm64-mac.zip"
else
  ZIP="$ROOT/release/Grok Bot Anywhere-$VERSION-mac.zip"
fi
rm -f "$ZIP"
"$NODE" node_modules/electron-builder/cli.js --mac zip --"$ARCH" --prepackaged "$APP" --config.mac.notarize=false --publish never
[[ -f "$ZIP" ]] || { echo "missing $ZIP after zip build" >&2; exit 1; }
unzip -t "$ZIP" >/dev/null
"$NODE" scripts/generate-mac-update-info.mjs --dir release --version "$VERSION"
