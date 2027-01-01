import { z } from "zod";

type Problem = { readonly path: readonly string[]; readonly message: string };

const within = (key: string, problem: Problem | undefined): Problem | undefined =>
  problem === undefined ? undefined : { ...problem, path: [key, ...problem.path] };

const problemIn = (value: unknown, ancestors: ReadonlySet<object>): Problem | undefined => {
  if (value === null || typeof value !== "object") {
    return undefined;
  }
  if (ancestors.has(value)) {
    return { path: [], message: "a value can't contain itself" };
  }
  const inside = new Set([...ancestors, value]);
  return Object.entries(value).reduce<Problem | undefined>(
    (found, [key, member]) =>
      found ?? (key === "__proto__" ? { path: [key], message: "a key named __proto__ can't be kept" } : within(key, problemIn(member, inside))),
    undefined,
  );
};

export const JsonValueSchema = z
  .unknown()
  .superRefine((value, context) => {
    const problem = problemIn(value, new Set());
    if (problem !== undefined) {
      context.addIssue({ code: "custom", path: [...problem.path], message: problem.message });
    }
  })
  .pipe(z.json());

export type JsonValue = z.infer<ReturnType<typeof z.json>>;

export const canonicalJson = (value: JsonValue): string => {
  if (Array.isArray(value)) {
    return `[${value.map(canonicalJson).join(",")}]`;
  }
  if (value !== null && typeof value === "object") {
    const members = Object.entries(value)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([key, member]) => `${JSON.stringify(key)}:${canonicalJson(member)}`);
    return `{${members.join(",")}}`;
  }
  return JSON.stringify(value);
};
