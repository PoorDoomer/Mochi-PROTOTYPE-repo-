#!/usr/bin/env bash
# Build distributable test packages. Source and license notices travel with FFmpeg.
set -euo pipefail
platform="${1:?linux, mac or win}"
case "$platform" in
  win) export MOCHI_STREAM_OS=windows; target=win32; arch=x64 ;;
  linux) target=linux; arch=$(node -p process.arch) ;;
  mac) target=darwin; arch=$(node -p process.arch) ;;
  *) exit 2 ;;
esac
native="desktop/native/$platform/$arch"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
mkdir -p "$native/ffmpeg"
archive="$native/ffmpeg/FFmpeg-7e93014c5b.tar.gz"
curl -fsSL --retry 3 -o "$archive" https://codeload.github.com/FFmpeg/FFmpeg/tar.gz/7e93014c5b
echo "065b6c8a9661c62ee6695349ffd2e6ec993c9eebca2e655d5192aa7f125ab177  $archive" | shasum -a 256 -c -
tar xf "$archive" --strip-components=1 -C "$work"
npm run media:build -- "$work" "$target"
cp scripts/build-desktop-media.mjs docs/desktop.md "$native/ffmpeg/"
cp native/stream/{THIRD-PARTY-LICENSE.txt,UPSTREAM.md} "$native/"
npm run stream:build
node scripts/prepare-native.mjs
npm --prefix desktop ci --omit=dev --ignore-scripts
node --no-experimental-strip-types -e 'Promise.all([import("./desktop/server/local/index.mjs"), import("./desktop/server/local/backup.mjs")])'
if [[ "$platform" == win ]]; then
  # electron-builder must fetch the verified Windows runtime on a cross build.
  node -e "let p=require('./desktop/package.json');delete p.build.electronDist;require('fs').writeFileSync('desktop/package.json',JSON.stringify(p))"
else
  node scripts/check-desktop-media.mjs
fi
npx --no-install electron-builder --projectDir desktop "--$platform" --publish never
