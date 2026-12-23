#!/usr/bin/env bash
set -euo pipefail

tessellog=./node_modules/.bin/tessellog
"$tessellog" keygen --name example.com/cli-smoke --out cli >/dev/null
printf 'first\n' > first.txt
printf 'second\n' > second.txt
"$tessellog" append --storage-dir cli-log --private-key cli.key first.txt second.txt >/dev/null
"$tessellog" verify --dir cli-log --log-key cli.pub --index 1 second.txt
"$tessellog" monitor --dir cli-log --log-key cli.pub --once >/dev/null
if "$tessellog" verify --dir cli-log --log-key cli.pub --index 0 second.txt 2>/dev/null; then
  echo "verify accepted the wrong entry" >&2
  exit 1
fi
set +e
"$tessellog" frobnicate 2>/dev/null
code=$?
set -e
test "$code" -eq 3
echo "cli smoke test passed"
