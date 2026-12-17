#!/usr/bin/env bash
# Produce a portable, unsigned Windows build from verified upstream archives.
set -euo pipefail
cd "$(dirname "$0")/.."
electron="$(realpath "${1:?Provide the Electron Windows x64 ZIP}")"
ffmpeg="$(realpath "${2:?Provide the FFmpeg 7e93014c5b source tar.gz}")"
version="$(node -p 'require("./package.json").version')"
output="$(realpath -m "${3:-releases/desktop}")"
expected="$(node -p 'const v=require("./node_modules/electron/package.json").version;require("./node_modules/electron/checksums.json")["electron-v"+v+"-win32-x64.zip"]')"
printf '%s  %s\n' "$expected" "$electron" | sha256sum -c -
printf '%s  %s\n' 065b6c8a9661c62ee6695349ffd2e6ec993c9eebca2e655d5192aa7f125ab177 "$ffmpeg" | sha256sum -c -
for bin in mochi-stream.exe ffmpeg/bin/ffprobe.exe ffmpeg/bin/ffmpeg.exe; do
  test -s "desktop/native/win/x64/$bin"
done
node scripts/prepare-native.mjs
npm --prefix desktop ci --omit=dev --ignore-scripts
node -e 'import("./desktop/server/local/index.mjs")'
mkdir -p "$output"
stage="$(mktemp -d "$output/.stage-XXXXXXXX")"
trap 'rm -rf "$stage"' EXIT
unzip -q "$electron" -d "$stage"
mv "$stage/electron.exe" "$stage/Mochi.exe"
rm "$stage/resources/default_app.asar"
app="$stage/resources/app"
native="$stage/resources/native"
mkdir -p "$app"
cp -rL desktop/{package.json,icon.png,main.mjs,preload.cjs,dist,drizzle,server,shared,node_modules,vendor} "$app/"
cp LICENSE THIRD_PARTY_NOTICES.md "$app/"
cp -R desktop/native/win/x64 "$native"
cp "$ffmpeg" "$native/ffmpeg/FFmpeg-7e93014c5b.tar.gz"
cp scripts/build-desktop-media.mjs docs/desktop.md "$native/ffmpeg/"
cp native/stream/{THIRD-PARTY-LICENSE.txt,UPSTREAM.md} "$native/"
cat >"$stage/START HERE.txt" <<'INFO'
Mochi for Windows 10/11 (64-bit) - unsigned test build
Extract ALL files, keep the folder together, then open Mochi.exe.
Use Accounts to export a backup before updating or moving to another PC.
Your library is stored in your Windows user profile.
Open Guide in the app for reading, playback and community help.
FFmpeg is included under LGPL 2.1. See resources/native/ffmpeg for source,
licenses and build instructions. App source is in resources/app/dist/client.
INFO
name="Mochi-$version-Windows-x64.zip"
(cd "$stage" && zip -q -2 -r "$output/.$name" .)
(cd "$output" && unzip -tq ".$name" && mv ".$name" "$name" && sha256sum "$name" >"$name.sha256")
echo "$output/$name"
