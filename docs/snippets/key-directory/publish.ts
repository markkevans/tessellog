import { readFile, writeFile } from "node:fs/promises";

const directory = process.env["DIRECTORY_URL"] ?? "http://127.0.0.1:2024/";
const [user = "", keyFile = ""] = process.argv.slice(2);
const key = (await readFile(keyFile, "utf8")).trim();
const entry = JSON.stringify({ key, published: new Date().toISOString(), user });

const response = await fetch(new URL("add", directory), { method: "POST", body: entry });
if (!response.ok) throw new Error(`the directory refused the entry: ${response.status}`);
const index = (await response.text()).trim();

await writeFile(`${user}-${index}.json`, entry);
console.log(`published ${user}'s key at index ${index}, saved as ${user}-${index}.json`);
