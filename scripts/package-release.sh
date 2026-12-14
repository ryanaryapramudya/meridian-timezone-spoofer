#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

VERSION="$(node -p "require('./manifest.json').version")"
OUT_DIR="$ROOT_DIR/dist"
OUT_ZIP="$OUT_DIR/meridian-v${VERSION}.zip"

mkdir -p "$OUT_DIR"
rm -f "$OUT_ZIP"

zip -r "$OUT_ZIP" \
  manifest.json \
  LICENSE \
  README.md \
  icons \
  src \
  -x "*.DS_Store"

echo "Built clean release package: $OUT_ZIP"
ls -lh "$OUT_ZIP"
