#!/usr/bin/env bash
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
repo="$(cd "$here/.." && pwd)"
work="$(mktemp -d)"
cleanup() {
  pkill -f "witness-server.ts --instance $work" 2>/dev/null || true
  pkill -f "sign-subtree --mode serve" 2>/dev/null || true
  rm -rf "$work"
}
trap cleanup EXIT

skey='PRIVATE+KEY+PeterNeumann+c74f20a3+AYEKFALVFGyNhPJEMzD1QIDr+Y7hfZx09iUvxdXHKDFz'
vkey='PeterNeumann+c74f20a3+ARpc2QcUPDhMQegwxbzhKqiBfsVkmqq/LDE4izWy10TW'
origin='PeterNeumann'
witness_skey='PRIVATE+KEY+WitnessOne+73f152b1+AaA1V+rFd0kL2T2VE6eN8l3w436FpdT7Gv8oGE1lCS4H'
witness_vkey='WitnessOne+3f2acfb9+BG/0vdadeZvB98cEdVaMBfkts+OT6iw8cVehe9i4nUTx'

printf '%s\n' "$skey" > "$work/log.key"
printf '%s\n' "$witness_skey" > "$work/witness.key"
mkdir -p "$work/first" "$work/second"
for i in $(seq -w 0 149); do printf 'interop entry %s\n' "$i" > "$work/first/entry-$i"; done
for i in $(seq -w 150 299); do printf 'interop entry %s\n' "$i" > "$work/second/entry-$i"; done

tessellog_cli() {
  (cd "$repo/packages/cli" && pnpm exec tsx bin/tessellog.ts "$@")
}

tessellog_oneshot() {
  local log="$1"
  shift
  tessellog_cli append --storage-dir "$log" --private-key "$work/log.key" "$@" > /dev/null
}

tessera_oneshot() {
  local log="$1" entries="$2"
  shift 2
  (cd "$here/go" &&
    go run github.com/transparency-dev/tessera/cmd/examples/posix-oneshot \
      --storage_dir "$log" --private_key "$work/log.key" --entries "$entries" "$@")
}

start_witness() {
  local name="$1" cosigner_key="${2:-$work/witness.key}" cosigner_vkey="${3:-$witness_vkey}"
  (cd "$here" && pnpm exec tsx witness-server.ts --instance "$work/$name" \
    --log-vkey "$vkey" --cosigner-key "$cosigner_key") > "$work/$name.out" 2>&1 &
  for _ in $(seq 1 100); do
    grep -q '^listening ' "$work/$name.out" 2>/dev/null && break
    sleep 0.1
  done
  url="$(sed -n 's/^listening //p' "$work/$name.out")"
  if [ -z "$url" ]; then
    cat "$work/$name.out" >&2
    return 1
  fi
  printf 'witness W1 %s %s\nquorum W1\n' "$cosigner_vkey" "$url" > "$work/$name.policy"
}

stop_witness() {
  pkill -f "witness-server.ts --instance $work/$1" 2>/dev/null || true
}

echo "== tessellog writes a log, Tessera's Go client verifies it"
tessellog_oneshot "$work/tessellog-log" "$work"/first/entry-*
cp "$work/tessellog-log/checkpoint" "$work/tessellog-previous"
tessellog_oneshot "$work/tessellog-log" "$work"/second/entry-*
(cd "$here/go" && go run ./cmd/verify-log \
  --storage_dir "$work/tessellog-log" --vkey "$vkey" --origin "$origin" \
  --previous_checkpoint "$work/tessellog-previous" --entries "$work/*/entry-*")

echo "== Tessera writes a log, tessellog's client verifies it"
tessera_oneshot "$work/tessera-log" "$work/first/entry-*"
cp "$work/tessera-log/checkpoint" "$work/tessera-previous"
tessera_oneshot "$work/tessera-log" "$work/second/entry-*"
(cd "$here" && pnpm exec tsx verify-log.ts \
  --storage-dir "$work/tessera-log" --vkey "$vkey" --origin "$origin" \
  --previous-checkpoint "$work/tessera-previous" "$work"/first/entry-* "$work"/second/entry-*)

echo "== tessellog migrates in Tessera's log, appends to it, and Tessera's Go client verifies the result"
printf 'interop entry after migration\n' > "$work/after-migration"
(cd "$here" && pnpm exec tsx migrate-log.ts \
  --source-dir "$work/tessera-log" --target-dir "$work/migrated-log" \
  --vkey "$vkey" --origin "$origin" --private-key "$work/log.key" "$work/after-migration")
mkdir -p "$work/migrated/expected" && cp "$work"/first/entry-* "$work"/second/entry-* "$work/after-migration" "$work/migrated/expected/"
(cd "$here/go" && go run ./cmd/verify-log \
  --storage_dir "$work/migrated-log" --vkey "$vkey" --origin "$origin" \
  --previous_checkpoint "$work/tessera-log/checkpoint" --entries "$work/migrated/expected/*")

echo "== Tessera writes a witnessed log, tessellog's witness cosigns it and tessellog's client checks the quorum"
start_witness tessera-witness
tessera_oneshot "$work/tessera-witnessed" "$work/first/entry-*" --witness_policy_file "$work/tessera-witness.policy"
cp "$work/tessera-witnessed/checkpoint" "$work/tessera-witnessed-previous"
tessera_oneshot "$work/tessera-witnessed" "$work/second/entry-*" --witness_policy_file "$work/tessera-witness.policy"
(cd "$here" && pnpm exec tsx verify-log.ts \
  --storage-dir "$work/tessera-witnessed" --vkey "$vkey" --origin "$origin" \
  --previous-checkpoint "$work/tessera-witnessed-previous" --witness-policy "$work/tessera-witness.policy" \
  "$work"/first/entry-* "$work"/second/entry-*)
stop_witness tessera-witness

echo "== tessellog writes a witnessed log, Go's formats/note verifies the cosignature"
start_witness tessellog-witness
tessellog_oneshot "$work/tessellog-witnessed" --witness-policy "$work/tessellog-witness.policy" "$work"/first/entry-*
cp "$work/tessellog-witnessed/checkpoint" "$work/tessellog-witnessed-previous"
tessellog_oneshot "$work/tessellog-witnessed" --witness-policy "$work/tessellog-witness.policy" "$work"/second/entry-*
(cd "$here/go" && go run ./cmd/verify-log \
  --storage_dir "$work/tessellog-witnessed" --vkey "$vkey" --origin "$origin" \
  --previous_checkpoint "$work/tessellog-witnessed-previous" --entries "$work/*/entry-*" \
  --witness_vkey "$witness_vkey")
stop_witness tessellog-witness

echo "== tessellog writes a static-CT log, Tessera's ctonly and Go client verify it"
ct_key_hex='0707070707070707070707070707070707070707070707070707070707070707'
ct_vkey="$(cd "$here" && pnpm exec tsx write-static-ct.ts \
  --storage-dir "$work/tessellog-ct" --name ct.example/interop --p256-key-hex "$ct_key_hex" --count 300)"
(cd "$here/go" && go run ./cmd/verify-static-ct \
  --storage_dir "$work/tessellog-ct" --vkey "$ct_vkey" --origin ct.example/interop --count 300)

echo "== Tessera writes a static-CT log, tessellog's client verifies it"
(cd "$here/go" && go run ./cmd/write-static-ct \
  --storage_dir "$work/tessera-ct" --private_key "$work/log.key" --count 300)
(cd "$here" && pnpm exec tsx verify-static-ct.ts \
  --storage-dir "$work/tessera-ct" --vkey "$vkey" --origin "$origin" --count 300)

echo "== Tessera's posix-oneshot signs with a key from tessellog's keygen, tessellog's client verifies it"
tessellog_cli keygen --name example.com/keygen --out "$work/keygen" > /dev/null
keygen_oneshot() {
  (cd "$here/go" && go run github.com/transparency-dev/tessera/cmd/examples/posix-oneshot \
    --storage_dir "$work/keygen-log" --private_key "$work/keygen.key" --entries "$1")
}
keygen_oneshot "$work/first/entry-*"
cp "$work/keygen-log/checkpoint" "$work/keygen-previous"
keygen_oneshot "$work/second/entry-*"
(cd "$here" && pnpm exec tsx verify-log.ts \
  --storage-dir "$work/keygen-log" --vkey "$(cat "$work/keygen.pub")" --origin example.com/keygen \
  --previous-checkpoint "$work/keygen-previous" "$work"/first/entry-* "$work"/second/entry-*)

echo "== tessellog makes a tlog proof for its witnessed log, Go's formats/proof and torchwood verify it"
tlog_proof() {
  tessellog_cli proof "$@"
}
tlog_proof make --dir "$work/tessellog-witnessed" --log-key "$vkey" --origin "$origin" \
  --policy "$work/tessellog-witness.policy" --index 200 --out "$work/tessellog.tlog-proof"
(cd "$here/go" && go run ./cmd/tlog-proof --mode verify --proof "$work/tessellog.tlog-proof" \
  --vkey "$vkey" --origin "$origin" --witness_vkey "$witness_vkey" --entry "$work/second/entry-200")

echo "== torchwood makes a tlog proof for Tessera's witnessed log, tessellog verifies it"
(cd "$here/go" && go run ./cmd/tlog-proof --mode make --storage_dir "$work/tessera-witnessed" \
  --vkey "$vkey" --origin "$origin" --index 42 --proof "$work/tessera.tlog-proof")
tlog_proof verify "$work/tessera.tlog-proof" --log-key "$vkey" --origin "$origin" \
  --policy "$work/tessera-witness.policy" --entry "$work/first/entry-042"

echo "== Go makes an ML-DSA-44 witness key, tessellog's witness cosigns with it, Go's formats and torchwood verify"
(cd "$here/go" && go run ./cmd/mldsa-keygen --name pq.witness.example) > "$work/mldsa-witness.keys"
sed -n 1p "$work/mldsa-witness.keys" > "$work/mldsa-witness.key"
mldsa_vkey="$(sed -n 2p "$work/mldsa-witness.keys")"
start_witness mldsa-witness "$work/mldsa-witness.key" "$mldsa_vkey"
tessellog_oneshot "$work/mldsa-witnessed" --witness-policy "$work/mldsa-witness.policy" "$work"/first/entry-*
cp "$work/mldsa-witnessed/checkpoint" "$work/mldsa-witnessed-previous"
tessellog_oneshot "$work/mldsa-witnessed" --witness-policy "$work/mldsa-witness.policy" "$work"/second/entry-*
(cd "$here/go" && go run ./cmd/verify-log \
  --storage_dir "$work/mldsa-witnessed" --vkey "$vkey" --origin "$origin" \
  --previous_checkpoint "$work/mldsa-witnessed-previous" --entries "$work/*/entry-*" \
  --witness_vkey "$mldsa_vkey")
tlog_proof make --dir "$work/mldsa-witnessed" --log-key "$vkey" --origin "$origin" \
  --policy "$work/mldsa-witness.policy" --index 7 --out "$work/mldsa.tlog-proof"
(cd "$here/go" && go run ./cmd/tlog-proof --mode verify --proof "$work/mldsa.tlog-proof" \
  --vkey "$vkey" --origin "$origin" --witness_vkey "$mldsa_vkey" --entry "$work/first/entry-007")

echo "== transparency-dev/witness's client asks tessellog's ML-DSA-44 witness to sign subtrees, formats/note verifies them"
stop_witness mldsa-witness
for range in "8 13 14" "0 14 14" "256 300 300"; do
  set -- $range
  start_witness "subtree-witness-$1-$2" "$work/mldsa-witness.key" "$mldsa_vkey"
  (cd "$here/go" && go run ./cmd/sign-subtree --mode ask --witness_url "$url" --log_skey "$skey" \
    --witness_key "$mldsa_vkey" --start "$1" --end "$2" --size "$3")
  stop_witness "subtree-witness-$1-$2"
done

echo "== tessellog's client asks transparency-dev/witness to sign subtrees with Go's ML-DSA-44 key, and verifies them"
mldsa_skey="$(cat "$work/mldsa-witness.key")"
(cd "$here/go" && go run ./cmd/sign-subtree --mode serve --log_vkey "$vkey" --witness_key "$mldsa_skey") > "$work/go-witness.out" 2>&1 &
go_witness=$!
for _ in $(seq 1 300); do
  grep -q '^listening ' "$work/go-witness.out" 2>/dev/null && break
  sleep 0.1
done
go_url="$(sed -n 's/^listening //p' "$work/go-witness.out")"
if [ -z "$go_url" ]; then
  cat "$work/go-witness.out" >&2
  exit 1
fi
for range in "8 13 14" "0 14 14" "256 300 300"; do
  set -- $range
  (cd "$here" && pnpm exec tsx sign-subtree.ts --witness-url "$go_url" --log-key "$work/log.key" \
    --witness-vkey "$mldsa_vkey" --start "$1" --end "$2" --size "$3")
done
pkill -f "sign-subtree --mode serve" 2>/dev/null || true
wait "$go_witness" 2>/dev/null || true

echo "interop OK"
