import { updateChangelog } from "../src/update.js";

const [version, path] = process.argv.slice(2);
await updateChangelog({ root: process.cwd(), ...(version !== undefined && path !== undefined ? { notes: { version, path } } : {}) });
