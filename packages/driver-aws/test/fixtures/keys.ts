import { parseSignerKey, type NoteSigner } from "@tessellog/core";

const LOG_SKEY = "PRIVATE+KEY+PeterNeumann+c74f20a3+AYEKFALVFGyNhPJEMzD1QIDr+Y7hfZx09iUvxdXHKDFz";

export const logSigner = (): NoteSigner => {
  const parsed = parseSignerKey(LOG_SKEY);
  if (!parsed.ok) {
    throw new Error(parsed.error);
  }
  return parsed.value;
};
