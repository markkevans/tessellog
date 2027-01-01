import { readFile } from "node:fs/promises";
import {
  parseCosignerKey,
  parseCosignerVerifierKey,
  parsePolicy,
  parseSignerKey,
  parseVerifierKey,
  type NoteSigner,
  type NoteVerifier,
  type Policy,
} from "@tessellog/core";
import { parseSubtreeCosignerKey, type SubtreeCosigner } from "@tessellog/core/experimental";
import type { Context } from "./context.js";
import { valueOf } from "./results.js";

export const readSigner = async (file: string, context: Context): Promise<NoteSigner> => {
  const path = context.path(file);
  return valueOf(parseSignerKey((await readFile(path, "utf8")).trim()), (error) => `invalid signer key in ${path}: ${error}`);
};

export const readCosigner = async (file: string, context: Context): Promise<NoteSigner> => {
  const path = context.path(file);
  return valueOf(parseCosignerKey((await readFile(path, "utf8")).trim()), (error) => `invalid witness key in ${path}: ${error}`);
};

export const readSubtreeCosigner = async (file: string, context: Context): Promise<SubtreeCosigner | undefined> => {
  const parsed = parseSubtreeCosignerKey((await readFile(context.path(file), "utf8")).trim());
  return parsed.ok ? parsed.value : undefined;
};

export const readPolicy = async (file: string, context: Context): Promise<Policy> => {
  const path = context.path(file);
  return valueOf(parsePolicy(await readFile(path, "utf8")), (error) => `invalid witness policy in ${path}: ${error}`);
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
  return valueOf(parseVerifierKey(text.trim()), (error) => `invalid verifier key in ${path}: ${error}`);
};

export const readMirror = (option: string): { readonly url: string; readonly verifier: NoteVerifier } => {
  const [key = "", url, ...rest] = option.trim().split(/\s+/);
  if (url === undefined || rest.length > 0) {
    throw new Error(`--mirror needs a mirror's key and its URL, separated by a space: ${JSON.stringify(option)}`);
  }
  return { url, verifier: valueOf(parseCosignerVerifierKey(key), (error) => `invalid mirror key in --mirror: ${error}`) };
};

export const readBytes = async (file: string, context: Context): Promise<Uint8Array> =>
  new Uint8Array(await readFile(context.path(file)));
