# RFC 6962 roots from an independent oracle

`roots.json` holds Merkle tree hashes computed outside tessellog, so tests do not
check the library's `rootHash` against itself.

- `syntheticRoots`: the root of the first `n` synthetic leaves, where leaf `i`
  is the UTF-8 text `leaf ${i}` (as built by `leafHashesFor` in the
  integration and tile-proof tests).
- `syntheticSubtrees`: the hash of the synthetic leaves in `[start, end)`
  (the two full level-1 tile entries of a 600-leaf tree, and the level-2 entry
  of the 70,000-leaf tlog-tiles example).
- `exampleSubtrees`: the hash of every range `[start, end)` of the 8-leaf
  example tree of RFC 6962 and transparency-dev/merkle (`fixtures/rfc6962.ts`).
  Its `0,8` entry is the published root
  `5dc9da79a70659a9ad559cb701ded9a2ab9d823aad2f4960cfe370eff4604328`.

Generated on 2026-12-22 with Python 3.15.2 (`hashlib` only), RFC 6962 §2.1:

```sh
python3 -I mth.py > roots.json
```

`mth.py`:

```python
import hashlib, json, sys

def leaf(data):
    return hashlib.sha256(b"\x00" + data).digest()

def node(left, right):
    return hashlib.sha256(b"\x01" + left + right).digest()

def mth(hashes):
    n = len(hashes)
    if n == 0:
        return hashlib.sha256(b"").digest()
    if n == 1:
        return hashes[0]
    k = 1
    while k * 2 < n:
        k *= 2
    return node(mth(hashes[:k]), mth(hashes[k:]))

synthetic = [leaf(f"leaf {i}".encode()) for i in range(70000)]
example = [leaf(bytes.fromhex(h)) for h in ["", "00", "10", "2021", "3031", "40414243", "5051525354555657", "606162636465666768696a6b6c6d6e6f"]]

sizes = [0, 1, 2, 3, 127, 255, 256, 257, 300, 511, 512, 513, 600, 1000, 70000]
out = {
    "syntheticLeaves": "leaf hash of the UTF-8 text `leaf ${i}` for i = 0, 1, 2, ...",
    "syntheticRoots": {str(n): mth(synthetic[:n]).hex() for n in sizes},
    "syntheticSubtrees": {f"{s},{e}": mth(synthetic[s:e]).hex() for s, e in [(0, 256), (256, 512), (0, 65536)]},
    "exampleSubtrees": {f"{s},{e}": mth(example[s:e]).hex() for s in range(9) for e in range(s, 9)},
}
json.dump(out, sys.stdout, indent=2)
sys.stdout.write("\n")
```
