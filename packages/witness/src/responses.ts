import { readCapped } from "@tessellog/core/internal";

const DEFAULT_MAX_REQUEST_BYTES = 1024 * 1024;

export const respond = (status: number, body: string, contentType = "text/plain; charset=utf-8"): Response =>
  new Response(body, { status, headers: { "content-type": contentType } });

export const readCappedBody = async (request: Request, limit = DEFAULT_MAX_REQUEST_BYTES): Promise<Uint8Array | Response> =>
  (await readCapped(request.body, limit)) ?? respond(413, `request body is larger than ${limit} bytes`);

export const guarded =
  (route: (request: Request) => Promise<Response>, onError: ((error: unknown) => void) | undefined) =>
  async (request: Request): Promise<Response> => {
    try {
      return await route(request);
    } catch (error) {
      (onError ?? console.error)(error);
      return respond(500, "internal error\n");
    }
  };
