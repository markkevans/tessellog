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
serve_until_ctrl_c() {
  perl -e 'use POSIX; setpgid(0, 0); exec @ARGV' npx tessellog serve --storage-dir cli-log --private-key cli.key --port 2099 >serve.out 2>&1 &
  local leader=$!
  for _ in $(seq 1 120); do
    curl -s -o /dev/null http://127.0.0.1:2099/checkpoint && break
    sleep 0.25
  done
  curl -s -o /dev/null http://127.0.0.1:2099/checkpoint
  kill -INT -- "-$leader"
  wait "$leader" || true
}
serve_until_ctrl_c
serve_until_ctrl_c
if [ -e cli-log/.state/lock ]; then
  echo "Ctrl-C left the log locked" >&2
  exit 1
fi
set +e
"$tessellog" frobnicate 2>/dev/null
code=$?
set -e
test "$code" -eq 3
echo "cli smoke test passed"
