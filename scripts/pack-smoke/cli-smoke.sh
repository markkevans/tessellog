#!/usr/bin/env bash
set -euo pipefail

tessellog=./node_modules/.bin/tessellog
"$tessellog" keygen --name example.com/cli-smoke --out cli >/dev/null
printf 'first\n' > first.txt
printf 'second\n' > second.txt
"$tessellog" append --storage-dir cli-log --private-key cli.key first.txt second.txt >/dev/null
"$tessellog" verify --dir cli-log --log-key cli.pub --index 1 second.txt
"$tessellog" monitor --dir cli-log --log-key cli.pub --once >/dev/null
"$tessellog" fsck --dir cli-log --log-key cli.pub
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
serve_to_mirror() {
  "$tessellog" keygen --name example.com/cli-smoke-mirror --out mirror >mirror-keygen.out
  local mirror_key
  mirror_key=$(sed -n 's/^as a witness: *//p' mirror-keygen.out)
  printf 'witness mirror %s\nquorum mirror\n' "$mirror_key" > mirror.policy
  printf 'third\n' > third.txt
  "$tessellog" mirror --storage-dir mirror-state --cosigner-key mirror.key --log cli.pub --port 2098 >mirror.out 2>&1 &
  local mirror_pid=$!
  "$tessellog" serve --storage-dir cli-log --private-key cli.key --port 2099 --mirror "$mirror_key http://127.0.0.1:2098/" >serve-mirror.out 2>&1 &
  local serve_pid=$!
  trap 'kill "$serve_pid" "$mirror_pid" 2>/dev/null || true' EXIT
  local copy
  copy="http://127.0.0.1:2098/$(node -e 'process.stdout.write(require("node:crypto").createHash("sha256").update(process.argv[1]).digest("hex"))' example.com/cli-smoke)/"
  for _ in $(seq 1 120); do
    curl -sf -o /dev/null --data-binary @third.txt http://127.0.0.1:2099/add && break
    sleep 0.25
  done
  for _ in $(seq 1 120); do
    "$tessellog" verify --url "$copy" --log-key cli.pub --policy mirror.policy --index 2 third.txt >/dev/null 2>&1 && break
    sleep 0.25
  done
  "$tessellog" verify --url "$copy" --log-key cli.pub --policy mirror.policy --index 2 third.txt
  kill -INT "$serve_pid" "$mirror_pid"
  wait "$serve_pid"
  wait "$mirror_pid"
  trap - EXIT
}
serve_to_mirror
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
