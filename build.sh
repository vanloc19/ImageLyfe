#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")"

echo "==> Architecture check"
npm run check

echo "==> Tests"
npm test

echo "==> Build"
npm run build
