export type PackageChangelog = { readonly name: string; readonly markdown: string };

type Bump = "major" | "minor" | "patch";

type Change = { readonly hash: string; readonly bump: Bump; readonly lines: readonly string[] };

type Version = { readonly version: string; readonly changes: readonly Change[] };

type Reading = {
  readonly bump: Bump | undefined;
  readonly done: readonly Change[];
  readonly current: Change | undefined;
};

type Merged = {
  readonly key: string;
  readonly lines: readonly string[];
  readonly bumps: readonly Bump[];
  readonly packages: readonly string[];
};

const BUMPS: readonly Bump[] = ["major", "minor", "patch"];

const BUMP_HEADINGS = new Map<string, Bump>([
  ["### Major Changes", "major"],
  ["### Minor Changes", "minor"],
  ["### Patch Changes", "patch"],
]);

const SECTION_TITLES: Readonly<Record<Bump, string>> = {
  major: "### Major changes",
  minor: "### Minor changes",
  patch: "### Patch changes",
};

const CHANGE = /^- ([0-9a-f]{7,40}): (.*)$/;
const DEPENDENCIES = /^- (Updated dependencies |@[^\s@]+\/[^\s@]+@\d)/;
const NO_CHANGES = "No changes in this release.\n";

const INTRODUCTION = `# Changelog

Every tessellog package shares one version number. This file lists each release's changes once, with the packages they touched. Each package's own \`CHANGELOG.md\` lists only the changes to that package.
`;

const withoutTrailingBlanks = (lines: readonly string[]): readonly string[] =>
  lines.at(-1) === "" ? withoutTrailingBlanks(lines.slice(0, -1)) : lines;

const flushed = ({ done, current }: Reading): readonly Change[] =>
  current === undefined ? done : [...done, { ...current, lines: withoutTrailingBlanks(current.lines) }];

const readLine =
  (name: string) =>
  (reading: Reading, line: string): Reading => {
    const bump = BUMP_HEADINGS.get(line.trim());
    if (bump !== undefined) {
      return { bump, done: flushed(reading), current: undefined };
    }
    if (line.startsWith("- ")) {
      return readBullet(name, reading, line);
    }
    if (reading.current !== undefined && (line.startsWith("  ") || line.trim() === "")) {
      return { ...reading, current: { ...reading.current, lines: [...reading.current.lines, line.slice(2).trimEnd()] } };
    }
    return { ...reading, done: flushed(reading), current: undefined };
  };

const readBullet = (name: string, reading: Reading, line: string): Reading => {
  if (DEPENDENCIES.test(line)) {
    return { ...reading, done: flushed(reading), current: undefined };
  }
  const match = CHANGE.exec(line);
  if (match === null) {
    throw new RangeError(`${name}: cannot read the change "${line}"`);
  }
  if (reading.bump === undefined) {
    throw new RangeError(`${name}: the change "${line}" is under no bump heading`);
  }
  const [, hash = "", text = ""] = match;
  return { ...reading, done: flushed(reading), current: { hash, bump: reading.bump, lines: [text] } };
};

const readVersion = (name: string, block: string): Version => {
  const [version = "", ...lines] = block.split("\n");
  const read = lines.reduce(readLine(name), { bump: undefined, done: [], current: undefined });
  return { version: version.trim(), changes: flushed(read) };
};

const versionsOf = ({ name, markdown }: PackageChangelog): readonly Version[] =>
  markdown
    .split(/^## /m)
    .slice(1)
    .map((block) => readVersion(name, block));

const merge = (found: readonly { readonly name: string; readonly changes: readonly Change[] }[]): readonly Merged[] =>
  found.reduce<readonly Merged[]>(
    (merged, { name, changes }) =>
      changes.reduce<readonly Merged[]>((all, { hash, bump, lines }) => {
        const key = [hash, ...lines].join("\n");
        const known = all.find((entry) => entry.key === key);
        return known === undefined
          ? [...all, { key, lines, bumps: [bump], packages: [name] }]
          : all.map((entry) => (entry === known ? { ...entry, bumps: [...entry.bumps, bump], packages: [...entry.packages, name] } : entry));
      }, merged),
    [],
  );

const highestBump = ({ bumps }: Merged): Bump =>
  bumps.reduce((highest, bump) => (BUMPS.indexOf(bump) < BUMPS.indexOf(highest) ? bump : highest));

const formatEntry =
  (everyPackage: number) =>
  ({ lines, packages }: Merged): string => {
    const [first = "", ...rest] = lines;
    const body = [`- ${first}`, ...rest.map((line) => (line === "" ? "" : `  ${line}`))].join("\n");
    const touched = packages.length === everyPackage ? "all" : packages.map((name) => `\`${name}\``).join(", ");
    return `${body}\n\n  Packages: ${touched}.\n`;
  };

const UPGRADE_HEADING = /^## (\S+)$/;

const upgradeNoteFor = (upgrading: string, version: string): string | undefined => {
  const lines = upgrading.split("\n");
  const start = lines.findIndex((line) => UPGRADE_HEADING.exec(line)?.[1] === version);
  if (start === -1) {
    return undefined;
  }
  const after = lines.slice(start + 1);
  const end = after.findIndex((line) => UPGRADE_HEADING.test(line));
  return (end === -1 ? after : after.slice(0, end)).join("\n").trim();
};

const sortKey = (version: string): string =>
  version
    .split(".")
    .map((part) => part.padStart(10, "0"))
    .join(".");

const byNewest = (a: string, b: string): number => sortKey(b).localeCompare(sortKey(a));

const allVersions = (changelogs: readonly PackageChangelog[]): readonly string[] =>
  [...new Set(changelogs.flatMap((changelog) => versionsOf(changelog).map(({ version }) => version)))].sort(byNewest);

const upgradeSection = (changelogs: readonly PackageChangelog[], version: string, upgrading: string): readonly string[] => {
  const note = upgradeNoteFor(upgrading, version);
  if (note === undefined) {
    return [];
  }
  const versions = allVersions(changelogs);
  const previous = versions[versions.indexOf(version) + 1];
  return [`${previous === undefined ? "### Upgrading" : `### Upgrading from ${previous}`}\n\n${note}\n`];
};

export const releaseNotes = (changelogs: readonly PackageChangelog[], version: string, upgrading = ""): string => {
  const found = changelogs.flatMap((changelog) =>
    versionsOf(changelog)
      .filter((entry) => entry.version === version)
      .map(({ changes }) => ({ name: changelog.name, changes })),
  );
  if (found.length === 0) {
    throw new RangeError(`no package changelog has version ${version}`);
  }
  const merged = merge(found);
  const sections = BUMPS.flatMap((bump) => {
    const entries = merged.filter((entry) => highestBump(entry) === bump);
    return entries.length === 0 ? [] : [`${SECTION_TITLES[bump]}\n\n${entries.map(formatEntry(found.length)).join("\n")}`];
  });
  return [...upgradeSection(changelogs, version, upgrading), sections.length === 0 ? NO_CHANGES : sections.join("\n")].join("\n");
};

export const mergeChangelogs = (changelogs: readonly PackageChangelog[], upgrading = ""): string =>
  [INTRODUCTION, ...allVersions(changelogs).map((version) => `## ${version}\n\n${releaseNotes(changelogs, version, upgrading)}`)].join("\n");
