#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")"
seconds="${FUZZ_SECONDS:-60}"
only="${1:-}"
synchronous=" checkpoint bundle tlog-proof base64 policy keys tile-leaves "

rm -rf build
mkdir -p build findings
node_modules/.bin/tsx seed.ts

failed=0
for source in targets/*.fuzz.ts; do
  target="$(basename "$source" .fuzz.ts)"
  if [ -n "$only" ] && [ "$only" != "$target" ]; then
    continue
  fi
  node_modules/.bin/esbuild "$source" --bundle --platform=node --format=cjs --log-level=warning --outfile="build/$target.cjs"
  mode=()
  if [[ "$synchronous" == *" $target "* ]]; then
    mode=(--sync)
  fi
  mkdir -p "findings/$target" "corpus/$target"
  echo "fuzzing $target for ${seconds}s"
  if ! node_modules/.bin/jazzer "build/$target.cjs" "corpus/$target" ${mode[@]+"${mode[@]}"} -- \
    -max_total_time="$seconds" -artifact_prefix="findings/$target/" -print_final_stats=1 >"build/$target.log" 2>&1; then
    echo "FAILED: $target (input in findings/$target/, log in build/$target.log)"
    tail -40 "build/$target.log"
    failed=1
  fi
done
exit "$failed"
