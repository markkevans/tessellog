export const randomFrom = (seed: number): ((below: number) => number) => {
  let state = seed >>> 0;
  return (below: number): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    const mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    const next = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((next ^ (next >>> 14)) >>> 0) % below;
  };
};

export const RANDOM_SEED = Number(process.env["TESSELLOG_MODEL_SEED"] ?? Math.floor(Math.random() * 1_000_000_000));
