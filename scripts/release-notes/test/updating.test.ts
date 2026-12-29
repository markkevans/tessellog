import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { mergeChangelogs } from "../src/merge.js";
import { readPackageChangelogs, readUpgrading, updateChangelog } from "../src/update.js";

const REPO_ROOT = fileURLToPath(new URL("../../..", import.meta.url));

const withRepo = async (packages: Readonly<Record<string, string | undefined>>, work: (root: string) => Promise<void>): Promise<void> => {
  const root = await mkdtemp(join(tmpdir(), "release-notes-"));
  try {
    await Promise.all(
      Object.entries(packages).map(async ([directory, changelog]) => {
        await mkdir(join(root, "packages", directory), { recursive: true });
        if (changelog !== undefined) {
          await writeFile(join(root, "packages", directory, "CHANGELOG.md"), changelog);
        }
      }),
    );
    await work(root);
  } finally {
    await rm(root, { recursive: true, force: true, maxRetries: 3 });
  }
};

const CORE = "# @tessellog/core\n\n## 0.2.0\n\n### Minor Changes\n\n- aaaaaaa: Core change.\n\n## 0.1.0\n\n### Patch Changes\n\n- bbbbbbb: First release.\n";
const CLIENT = "# @tessellog/client\n\n## 0.1.0\n\n### Patch Changes\n\n- bbbbbbb: First release.\n";

describe("updating the root changelog", () => {
  it("writes CHANGELOG.md from every package's changelog, skipping packages not yet released", () =>
    withRepo({ core: CORE, client: CLIENT, "signer-new": undefined }, async (root) => {
      await updateChangelog({ root });
      const written = await readFile(join(root, "CHANGELOG.md"), "utf8");
      expect(written).toBe(
        mergeChangelogs([
          { name: "@tessellog/client", markdown: CLIENT },
          { name: "@tessellog/core", markdown: CORE },
        ]),
      );
      expect(written).toContain("- First release.\n\n  Packages: all.\n");
    }));

  it("also writes one version's notes for a release", () =>
    withRepo({ core: CORE, client: CLIENT }, async (root) => {
      const path = join(root, "notes.md");
      await updateChangelog({ root, notes: { version: "0.2.0", path } });
      expect(await readFile(path, "utf8")).toBe("### Minor changes\n\n- Core change.\n\n  Packages: all.\n");
    }));

  it("adds the upgrade notes in UPGRADING.md to the changelog and the release's notes", () =>
    withRepo({ core: CORE, client: CLIENT }, async (root) => {
      await writeFile(join(root, "UPGRADING.md"), "# Upgrading\n\n## 0.2.0\n\nRestart once.\n");
      const path = join(root, "notes.md");
      await updateChangelog({ root, notes: { version: "0.2.0", path } });
      expect(await readFile(path, "utf8")).toBe("### Upgrading from 0.1.0\n\nRestart once.\n\n### Minor changes\n\n- Core change.\n\n  Packages: all.\n");
      expect(await readFile(join(root, "CHANGELOG.md"), "utf8")).toContain("## 0.2.0\n\n### Upgrading from 0.1.0\n\nRestart once.\n");
    }));

  it("refuses a package changelog it can't read, rather than skipping the package", () =>
    withRepo({ core: undefined }, async (root) => {
      await mkdir(join(root, "packages", "core", "CHANGELOG.md"));
      await expect(readPackageChangelogs(root)).rejects.toMatchObject({ code: "EISDIR" });
    }));

  it("refuses a package changelog without a title", () =>
    withRepo({ core: "## 0.1.0\n" }, async (root) => {
      await expect(readPackageChangelogs(root)).rejects.toThrow(new Error(`${join(root, "packages", "core", "CHANGELOG.md")} has no "# package" title`));
    }));
});

describe("the committed changelog", () => {
  it("matches what the packages' changelogs give", async () => {
    const changelogs = await readPackageChangelogs(REPO_ROOT);
    expect(await readFile(join(REPO_ROOT, "CHANGELOG.md"), "utf8")).toBe(mergeChangelogs(changelogs, await readUpgrading(REPO_ROOT)));
  });
});
