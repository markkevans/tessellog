import { z } from "zod";

export const NumberAttribute = z
  .object({ N: z.string().regex(/^(0|[1-9][0-9]*)$/) })
  .transform(({ N }) => BigInt(N));
