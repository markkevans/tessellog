import { parsePolicy } from "@tessellog/core";

export const fuzz = (data: Buffer): void => {
  parsePolicy(data.toString("utf8"));
};
