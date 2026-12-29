import { decodeTileLeaves } from "@tessellog/static-ct";

export const fuzz = (data: Buffer): void => {
  decodeTileLeaves(Uint8Array.from(data));
};
