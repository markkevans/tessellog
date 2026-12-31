#!/usr/bin/env bash
set -euo pipefail

if [ "$#" -ne 2 ]; then
  echo "usage: release-assets.sh VERSION OUT_DIR" >&2
  exit 2
fi

version=$1
out=$2
attempts=${RELEASE_ASSETS_ATTEMPTS:-1}
root=$(cd "$(dirname "$0")/.." && pwd)
packages=()
for manifest in "$root"/packages/*/package.json; do
  if [ "$(jq -r '.private // false' "$manifest")" = "false" ]; then
    packages+=("$(jq -r .name "$manifest")")
  fi
done

mkdir -p "$out"

provenance() {
  local name=$1
  curl -fsS "https://registry.npmjs.org/-/npm/v1/attestations/${name/\//%2f}@${version}" |
    jq -ce '.attestations[] | select(.predicateType == "https://slsa.dev/provenance/v1") | .bundle'
}

for name in "${packages[@]}"; do
  base="${name#@}"
  base="${base/\//-}-${version}.tgz"
  bundle=""
  for attempt in $(seq 1 "$attempts"); do
    if bundle=$(provenance "$name"); then
      break
    fi
    if [ "$attempt" -eq "$attempts" ]; then
      echo "no provenance on npm for ${name}@${version}" >&2
      exit 1
    fi
    sleep 60
  done
  (cd "$out" && npm pack --silent "${name}@${version}" >/dev/null)
  digest=$(openssl dgst -sha512 -r "$out/$base" | cut -d' ' -f1)
  subject=$(jq -r '.dsseEnvelope.payload' <<<"$bundle" | base64 --decode | jq -r '.subject[0].digest.sha512')
  if [ "$digest" != "$subject" ]; then
    echo "the provenance for ${name}@${version} does not match the tarball npm serves" >&2
    exit 1
  fi
  printf '%s\n' "$bundle" >"$out/$base.sigstore.json"
  jq -c '.dsseEnvelope' <<<"$bundle" >"$out/$base.intoto.jsonl"
  echo "$base"
done
