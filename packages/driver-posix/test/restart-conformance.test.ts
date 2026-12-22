import { describeLogDriverRestarts } from "@tessellog/driver-conformance";
import { openPosixDriver } from "../src/index.js";
import { makeTempDir, removeDir } from "./fixtures/temp-dir.js";

describeLogDriverRestarts("the POSIX driver", async () => {
  const root = await makeTempDir();
  return {
    open: () => openPosixDriver({ root }),
    secondWriterError: `cannot lock log directory ${root}: remove ${root}/.state/lock if no writer is running`,
    cleanup: () => removeDir(root),
  };
});
