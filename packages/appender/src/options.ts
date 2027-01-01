import type { NoteSigner, NoteVerifier, Policy, PolicyWitness } from "@tessellog/core";
import { quorumWitnesses } from "@tessellog/core/internal";
import { z } from "zod";
import type { AntispamStore } from "./antispam-store.js";
import type { LogDriver } from "./log-driver.js";
import { tlogTilesLayout, type EntryLayout } from "./layout.js";

const DRIVER_METHODS = [
  "sequence",
  "readSequenced",
  "readTreeState",
  "readTile",
  "readEntryBundle",
  "writeIntegration",
  "readCheckpoint",
  "writeCheckpoint",
  "collectGarbage",
] as const;

const SINGLE_LINE_WITHOUT_CONTROL_CHARACTERS = /^[^\x00-\x1f]+$/;

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null;

const driverSchema = z.custom<LogDriver>(
  (value) =>
    isRecord(value) && DRIVER_METHODS.every((method) => typeof value[method] === "function"),
  { message: "driver must implement every LogDriver method" },
);

const noteKeySchema = <T extends NoteSigner | NoteVerifier>(method: "sign" | "verify", message: string) =>
  z.custom<T>(
    (value) =>
      isRecord(value) && typeof value["name"] === "string" && typeof value["keyId"] === "number" && typeof value[method] === "function",
    { message },
  );

const signerSchema = noteKeySchema<NoteSigner>("sign", "signer must be a NoteSigner");

const verifierSchema = noteKeySchema<NoteVerifier>("verify", "logVerifier must be a NoteVerifier");

const keyLabel = ({ name, keyId }: { readonly name: string; readonly keyId: number }): string =>
  `${name}+${keyId.toString(16).padStart(8, "0")}`;

const errorHandlerSchema = z.custom<(error: unknown) => void>(
  (value) => typeof value === "function",
  { message: "onError must be a function" },
);

const antispamStoreSchema = z.custom<AntispamStore>(
  (value) =>
    isRecord(value) &&
    ["lookup", "followedSize", "record"].every((method) => typeof value[method] === "function"),
  { message: "antispam store must implement lookup, followedSize and record" },
);

const LAYOUT_FUNCTIONS = ["entriesPath", "leafHash", "encodeEntry", "decodeBundle", "identity", "validateEntry"] as const;

const layoutSchema = z.custom<EntryLayout>(
  (value) =>
    isRecord(value) &&
    typeof value["maxEntryBytes"] === "number" &&
    LAYOUT_FUNCTIONS.every((name) => typeof value[name] === "function"),
  { message: "layout must be an EntryLayout" },
);

const positiveInteger = z.number().int().positive();

const policySchema = z.custom<Policy>(
  (value) => isRecord(value) && Array.isArray(value["witnesses"]) && isRecord(value["quorum"]),
  { message: "witnessing policy must come from parsePolicy" },
);

const fetchSchema = z.custom<typeof fetch>((value) => typeof value === "function", {
  message: "fetch must be a function",
});

const DEFAULT_WITNESS_TIMEOUT_MS = 1000;
const DEFAULT_GARBAGE_COLLECTION_INTERVAL_MS = 60_000;

const hasUrl = (witness: PolicyWitness): witness is PolicyWitness & { readonly url: string } =>
  witness.url !== undefined;

const witnessingSchema = z
  .object({
    policy: policySchema,
    timeout: positiveInteger.default(DEFAULT_WITNESS_TIMEOUT_MS),
    failOpen: z.boolean().default(false),
    fetch: fetchSchema.optional(),
  })
  .transform((witnessing, context) => {
    const unreachable = witnessing.policy.witnesses.find((witness) => !hasUrl(witness));
    if (unreachable !== undefined) {
      context.addIssue({
        code: "custom",
        message: `witness ${unreachable.name} has no URL to submit checkpoints to`,
      });
      return z.NEVER;
    }
    return {
      ...witnessing,
      witnesses: quorumWitnesses(witnessing.policy).filter(hasUrl).map(({ url, verifier }) => ({ url, verifier })),
    };
  });

const mirroringSchema = z.object({
  mirrors: z.array(z.object({ url: z.string().min(1), verifier: verifierSchema })).min(1),
  fetch: fetchSchema.optional(),
});

const usesTlogTilesEntries = (layout: EntryLayout): boolean =>
  layout.entriesPath === tlogTilesLayout.entriesPath &&
  layout.leafHash === tlogTilesLayout.leafHash &&
  layout.decodeBundle === tlogTilesLayout.decodeBundle;

const DEFAULT_ANTISPAM_IN_MEMORY_ENTRIES = 256 << 10;
const DEFAULT_ANTISPAM_PUSHBACK_THRESHOLD = 2048;

const logToConsole = (error: unknown): void => {
  console.error("tessellog background task failed", error);
};

export const AppenderOptionsSchema = z
  .object({
    driver: driverSchema,
    signer: signerSchema,
    logVerifier: verifierSchema.optional(),
    additionalSigners: z.array(signerSchema).default([]),
    origin: z.string().regex(SINGLE_LINE_WITHOUT_CONTROL_CHARACTERS).optional(),
    checkpointInterval: positiveInteger.default(10_000),
    checkpointRepublishInterval: positiveInteger.default(600_000),
    batching: z
      .object({
        writeAtSize: positiveInteger.default(256),
        writeAtAge: z.number().int().nonnegative().default(250),
      })
      .strict()
      .prefault({}),
    pushback: z.object({ maxOutstanding: positiveInteger.default(4096) }).prefault({}),
    witnessing: witnessingSchema.optional(),
    mirroring: mirroringSchema.optional(),
    layout: layoutSchema.default(() => tlogTilesLayout),
    garbageCollection: z
      .object({ interval: z.number().int().nonnegative().default(DEFAULT_GARBAGE_COLLECTION_INTERVAL_MS) })
      .prefault({}),
    antispam: z
      .object({
        inMemoryEntries: positiveInteger.default(DEFAULT_ANTISPAM_IN_MEMORY_ENTRIES),
        store: antispamStoreSchema.optional(),
        pushbackThreshold: positiveInteger.default(DEFAULT_ANTISPAM_PUSHBACK_THRESHOLD),
      })
      .optional(),
    onError: errorHandlerSchema.default(() => logToConsole),
    errorRepeatInterval: positiveInteger.default(300_000),
    firstPublication: z.boolean().default(false),
  })
  .superRefine((options, context) => {
    if (options.mirroring !== undefined && !usesTlogTilesEntries(options.layout)) {
      context.addIssue({
        code: "custom",
        path: ["mirroring"],
        message: "mirroring needs the tlog-tiles entry layout: a tlog-mirror stores tlog-tiles entries",
      });
    }
    if (options.checkpointRepublishInterval < options.checkpointInterval) {
      context.addIssue({
        code: "custom",
        path: ["checkpointRepublishInterval"],
        message: "republish interval must be at least the checkpoint interval",
      });
    }
    options.additionalSigners
      .filter(({ name }) => name !== options.signer.name)
      .forEach(({ name }) => {
        context.addIssue({
          code: "custom",
          path: ["additionalSigners"],
          message: `additional signer ${name} must be named ${options.signer.name}`,
        });
      });
  })
  .transform((options, context) => {
    const logVerifier = options.logVerifier ?? options.signer.verifier;
    if (logVerifier === undefined) {
      context.addIssue({ code: "custom", path: ["logVerifier"], message: "the signer can't check its own checkpoints, so pass logVerifier" });
      return z.NEVER;
    }
    if (logVerifier.name !== options.signer.name || logVerifier.keyId !== options.signer.keyId) {
      context.addIssue({ code: "custom", path: ["logVerifier"], message: `logVerifier must be for the signer's key, ${keyLabel(options.signer)}` });
      return z.NEVER;
    }
    return { ...options, logVerifier };
  });

export type AppenderOptions = z.input<typeof AppenderOptionsSchema>;

export type ResolvedAppenderOptions = z.output<typeof AppenderOptionsSchema>;

export const resolveAppenderOptions = (options: AppenderOptions): ResolvedAppenderOptions => {
  const parsed = AppenderOptionsSchema.safeParse(options);
  if (!parsed.success) {
    const issues = parsed.error.issues.map(
      ({ path, message }) => `${path.join(".")}: ${message}`,
    );
    throw new Error(`invalid appender options: ${issues.join("; ")}`);
  }
  return parsed.data;
};
