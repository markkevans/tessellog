import { main } from "./main.js";

await main(process.env["INIT_CWD"] ?? process.cwd());
