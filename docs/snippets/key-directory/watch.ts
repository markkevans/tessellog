import { readFile } from "node:fs/promises";
import { createHttpFetcher, createLogClient, createMonitor } from "@tessellog/client";
import { createFileCheckpointStore } from "@tessellog/client/node";
import { verifierFromKey } from "@tessellog/core";

type Binding = { readonly user: string; readonly key: string };

const jsonIn = (entry: Uint8Array): unknown => {
  try {
    return JSON.parse(new TextDecoder().decode(entry));
  } catch {
    return undefined;
  }
};

const bindingIn = (entry: Uint8Array): Binding | undefined => {
  const value = jsonIn(entry);
  if (typeof value !== "object" || value === null || !("user" in value) || !("key" in value)) {
    return undefined;
  }
  const { user, key } = value;
  return typeof user === "string" && typeof key === "string" ? { user, key } : undefined;
};

const directory = process.env["DIRECTORY_URL"] ?? "http://127.0.0.1:2024/";
const [user = "", ...myKeyFiles] = process.argv.slice(2);
const myKeys = new Set(await Promise.all(myKeyFiles.map(async (file) => (await readFile(file, "utf8")).trim())));

let alerts: readonly string[] = [];
const monitor = createMonitor({
  client: createLogClient({
    fetcher: createHttpFetcher({ baseUrl: directory }),
    logVerifier: verifierFromKey(await readFile("directory.pub", "utf8")),
  }),
  trustStore: createFileCheckpointStore({ path: `${user}.state` }),
  onEntry: async ({ index, entry }) => {
    const binding = bindingIn(entry);
    if (binding !== undefined && binding.user === user && !myKeys.has(binding.key)) {
      alerts = [...alerts, `ALERT: entry ${index} publishes a key for ${user} that isn't yours: ${binding.key}`];
    }
  },
});

const polled = await monitor.poll();
if (!polled.ok) {
  console.error(`ALARM: ${polled.error}`);
  process.exit(1);
}
alerts.forEach((alert) => console.error(alert));
console.log(`checked ${polled.value.newEntries} new entries, up to size ${polled.value.checkpoint.size}`);
process.exitCode = alerts.length === 0 ? 0 : 1;
