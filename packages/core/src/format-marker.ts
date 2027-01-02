const MARKER = /^tessellog ([a-z]+) format ([1-9]\d*)\n$/;

export type FormatMarker = {
  readonly kind: string;
  readonly reads: number;
  readonly where: string;
  readonly path: string;
  readonly read: () => Promise<string | undefined>;
  readonly write: (marker: string) => Promise<void>;
};

const formatMarker = (kind: string, version: number): string => `tessellog ${kind} format ${version}\n`;

const markedVersion = (kind: string, text: string): number | undefined => {
  const [, markedKind, version] = MARKER.exec(text) ?? [];
  return markedKind === kind && version !== undefined ? Number(version) : undefined;
};

export const requireFormat = async ({ kind, reads, where, path, read, write }: FormatMarker): Promise<void> => {
  const text = await read();
  if (text === undefined) {
    await write(formatMarker(kind, reads));
    return;
  }
  const version = markedVersion(kind, text);
  if (version === undefined) {
    throw new Error(`${where} has a format marker that isn't a tessellog ${kind} store's: ${path}`);
  }
  if (version > reads) {
    throw new Error(`${where} is in tessellog ${kind} format ${version}, written by a newer tessellog: this release reads format ${reads}`);
  }
};
