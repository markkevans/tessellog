export interface R2ObjectBodyLike {
  readonly etag: string;
  arrayBuffer(): Promise<ArrayBuffer>;
}

export type R2PutOptionsLike = {
  readonly onlyIf: { readonly etagMatches: string } | { readonly etagDoesNotMatch: string };
};

export type R2ObjectsLike = { readonly objects: readonly { readonly key: string }[] } & (
  | { readonly truncated: true; readonly cursor: string }
  | { readonly truncated: false }
);

export interface R2BucketLike {
  get(key: string): Promise<R2ObjectBodyLike | null>;
  put(key: string, value: Uint8Array, options?: R2PutOptionsLike): Promise<unknown>;
  delete(keys: string | string[]): Promise<void>;
  list(options: { readonly prefix: string; readonly cursor?: string }): Promise<R2ObjectsLike>;
}

export interface D1PreparedStatementLike {
  bind(...values: unknown[]): D1PreparedStatementLike;
  first(): Promise<unknown>;
  run(): Promise<{ readonly meta: { readonly changes: number } }>;
  all(): Promise<{ readonly results: readonly unknown[] }>;
}

export interface D1DatabaseLike {
  prepare(sql: string): D1PreparedStatementLike;
  batch(statements: D1PreparedStatementLike[]): Promise<readonly unknown[]>;
}
