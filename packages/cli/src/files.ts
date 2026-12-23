import { readFile } from "node:fs/promises";
import {
  parseCosignerKey,
  parsePolicy,
  parseSignerKey,
  parseVerifierKey,
  type NoteSigner,
  type NoteVerifier,
  type Policy,
  type Result,
} from "@tessellog/core";
import type { Context } from "./context.js";

const required = <T>(parsed: Result<T>, describe: (error: string) => string): T => {
  if (!parsed.ok) {
    throw new Error(describe(parsed.error));
  }
  return parsed.value;
};

export const readSigner = async (file: string, context: Context): Promise<NoteSigner> => {
  const path = context.path(file);
  return required(parseSignerKey((await readFile(path, "utf8")).trim()), (error) => `invalid signer key in ${path}: ${error}`);
};

export const readCosigner = async (file: string, context: Context): Promise<NoteSigner> => {
  const path = context.path(file);
  return required(parseCosignerKey((await readFile(path, "utf8")).trim()), (error) => `invalid witness key in ${path}: ${error}`);
};

export const readPolicy = async (file: string, context: Context): Promise<Policy> => {
  const path = context.path(file);
  return required(parsePolicy(await readFile(path, "utf8")), (error) => `invalid witness policy in ${path}: ${error}`);
};

export const readOptionalPolicy = (file: string | undefined, context: Context): Promise<Policy | undefined> =>
  file === undefined ? Promise.resolve(undefined) : readPolicy(file, context);

export const readVerifier = async (keyOrFile: string, context: Context): Promise<NoteVerifier> => {
  const direct = parseVerifierKey(keyOrFile);
  if (direct.ok) {
    return direct.value;
  }
  const path = context.path(keyOrFile);
  const text = await readFile(path, "utf8").catch(() => {
    throw new Error(`${keyOrFile} is neither a verifier key nor a file holding one`);
  });
  return required(parseVerifierKey(text.trim()), (error) => `invalid verifier key in ${path}: ${error}`);
};

export const readBytes = async (file: string, context: Context): Promise<Uint8Array> =>
  new Uint8Array(await readFile(context.path(file)));
