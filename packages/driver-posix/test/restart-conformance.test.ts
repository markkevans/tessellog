import { hostname } from "node:os";
import { describeLogDriverRestarts } from "@tessellog/driver-conformance";
import { openPosixDriver } from "../src/index.js";
import { makeTempDir, removeDir } from "./fixtures/temp-dir.js";

describeLogDriverRestarts("the POSIX driver", async () => {
  const root = await makeTempDir();
  return {
    open: () => openPosixDriver({ root }),
    secondWriterError: `cannot lock log directory ${root}: process ${process.pid} on ${hostname()} is using it`,
    cleanup: () => removeDir(root),
  };
});
