export interface R2ObjectBodyLike {
  readonly etag: string;
  arrayBuffer(): Promise<ArrayBuffer>;
}

export type R2PutOptionsLike = {
  readonly onlyIf: { readonly etagMatches: string } | { readonly etagDoesNotMatch: string };
};

export interface R2BucketLike {
  get(key: string): Promise<R2ObjectBodyLike | null>;
  put(key: string, value: Uint8Array, options?: R2PutOptionsLike): Promise<unknown>;
  delete(keys: string | string[]): Promise<void>;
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
