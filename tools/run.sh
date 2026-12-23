#!/bin/sh
# Runs a tool written in TypeScript: tools/run.sh tools/plan.ts [args]
set -e
cd "$(dirname "$0")/.."
name=$(basename "$1" .ts)
node_modules/.bin/esbuild "$1" --bundle --platform=node --format=esm --external:pngjs --log-level=warning --outfile=".tools/$name.mjs"
shift
exec node ".tools/$name.mjs" "$@"
