import { failure, success, type Result } from "./result.js";

const BASE64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

export const encodeBase64 = (bytes: Uint8Array): string =>
  btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join(""));

export const decodeBase64 = (text: string): Result<Uint8Array> => {
  if (!BASE64.test(text)) {
    return failure("not canonical base64");
  }
  const bytes = Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
  return encodeBase64(bytes) === text ? success(bytes) : failure("not canonical base64");
};
