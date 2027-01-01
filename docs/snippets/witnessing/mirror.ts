import { parseCosignerKey, parseVerifierKey } from "@tessellog/core";
import { openPosixMirrorStore } from "@tessellog/driver-posix/experimental";
import { serveNode } from "@tessellog/http/node";
import { createMirror } from "@tessellog/witness/experimental";

const cosigner = parseCosignerKey(process.env["MIRROR_PRIVATE_KEY"] ?? "");
const log = parseVerifierKey("example.com/my-log+afda4ace+AcOem5yfbPSq9fNpNGwfDJ+fU8XvGDaJweXRm65tp4RB");
if (!cosigner.ok || !log.ok) throw new Error("bad mirror configuration");

const mirror = createMirror({
  cosigners: [cosigner.value],
  logs: [{ origin: log.value.name, verifiers: [log.value] }],
  store: await openPosixMirrorStore({ root: "./mirror-state" }),
  onError: console.error,
});

await serveNode({ handler: mirror.handle, port: 2026, host: "0.0.0.0", onError: console.error });
