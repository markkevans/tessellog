import { timingSafeEqual } from "node:crypto";
import type { LogHandler } from "@tessellog/http";

const sameToken = (given: string, expected: string): boolean => {
  const a = new TextEncoder().encode(given);
  const b = new TextEncoder().encode(expected);
  return a.length === b.length && timingSafeEqual(a, b);
};

export const requireToken =
  (handler: LogHandler, token: string): LogHandler =>
  async (request) => {
    const adding = new URL(request.url).pathname === "/add";
    const given = request.headers.get("authorization") ?? "";
    if (adding && !sameToken(given, `Bearer ${token}`)) {
      return new Response("unauthorised\n", { status: 401, headers: { "www-authenticate": "Bearer" } });
    }
    return handler(request);
  };
