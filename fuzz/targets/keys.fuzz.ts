import { parseCosignerVerifierKey, parseRFC6962VerifierKey, parseSignerKey, parseVerifierKey } from "@tessellog/core";

export const fuzz = (data: Buffer): void => {
  const text = data.toString("utf8");
  parseVerifierKey(text);
  parseSignerKey(text);
  parseCosignerVerifierKey(text);
  parseRFC6962VerifierKey(text);
};
