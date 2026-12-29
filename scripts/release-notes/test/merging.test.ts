import { describe, expect, it } from "vitest";
import { mergeChangelogs, releaseNotes, type PackageChangelog } from "../src/merge.js";

const changelog = (name: string, ...sections: readonly string[]): PackageChangelog => ({
  name,
  markdown: `# ${name}\n\n${sections.join("\n")}`,
});

const CORE = changelog(
  "@tessellog/core",
  `## 0.2.0

### Minor Changes

- aaaaaaa: Shared change.

  It has a second paragraph.
  - and a list
- bbbbbbb: Core only.
`,
  `## 0.1.0

### Patch Changes

- ccccccc: First release.
`,
);

const CLIENT = changelog(
  "@tessellog/client",
  `## 0.2.0

### Patch Changes

- aaaaaaa: Shared change.

  It has a second paragraph.
  - and a list
- Updated dependencies [aaaaaaa]
- Updated dependencies [bbbbbbb]
  - @tessellog/core@0.2.0
`,
  `## 0.1.0

### Patch Changes

- ccccccc: First release.
`,
);

const HTTP = changelog(
  "@tessellog/http",
  `## 0.2.0

### Patch Changes

- Updated dependencies [aaaaaaa]
  - @tessellog/core@0.2.0
`,
  `## 0.1.0

### Patch Changes

- ccccccc: First release.
`,
);

describe("merging package changelogs", () => {
  it("lists each change once per version, under its highest bump, with the packages it touched", () => {
    expect(releaseNotes([CORE, CLIENT, HTTP], "0.2.0")).toBe(`### Minor changes

- Shared change.

  It has a second paragraph.
  - and a list

  Packages: \`@tessellog/core\`, \`@tessellog/client\`.

- Core only.

  Packages: \`@tessellog/core\`.
`);
  });

  it("uses the highest bump even when a package with a lower one comes first", () => {
    expect(releaseNotes([CLIENT, CORE, HTTP], "0.2.0")).toContain(
      "### Minor changes\n\n- Shared change.\n\n  It has a second paragraph.\n  - and a list\n\n  Packages: `@tessellog/client`, `@tessellog/core`.\n",
    );
  });

  it("keeps two changes committed together as two changes", () => {
    const together = changelog("a", "## 0.6.0\n\n### Minor Changes\n\n- 1111111: One.\n\n### Patch Changes\n\n- 1111111: Two.\n");
    expect(releaseNotes([together, changelog("b", "## 0.6.0\n")], "0.6.0")).toBe(
      "### Minor changes\n\n- One.\n\n  Packages: `a`.\n\n### Patch changes\n\n- Two.\n\n  Packages: `a`.\n",
    );
  });

  it("says when a change touched every package that has the version", () => {
    expect(releaseNotes([CORE, CLIENT, HTTP], "0.1.0")).toBe(`### Patch changes

- First release.

  Packages: all.
`);
  });

  it("orders sections major, minor, then patch", () => {
    const notes = releaseNotes(
      [changelog("a", "## 1.0.0\n\n### Patch Changes\n\n- 1111111: Fix.\n\n### Major Changes\n\n- 2222222: Break.\n\n### Minor Changes\n\n- 3333333: Add.\n")],
      "1.0.0",
    );
    expect(notes.indexOf("### Major changes")).toBeLessThan(notes.indexOf("### Minor changes"));
    expect(notes.indexOf("### Minor changes")).toBeLessThan(notes.indexOf("### Patch changes"));
  });

  it("drops bullets that only bump dependencies", () => {
    const onlyDependencies = changelog("a", "## 0.3.0\n\n### Patch Changes\n\n- @tessellog/core@0.3.0\n  - @tessellog/client@0.3.0\n");
    expect(releaseNotes([onlyDependencies], "0.3.0")).toBe("No changes in this release.\n");
  });

  it("says when a version has no changes", () => {
    expect(releaseNotes([changelog("a", "## 0.4.0\n\nNo changes in this release.\n")], "0.4.0")).toBe("No changes in this release.\n");
  });

  it("refuses a version no package has", () => {
    expect(() => releaseNotes([CORE], "9.9.9")).toThrow(new RangeError("no package changelog has version 9.9.9"));
  });

  it("refuses a bullet it can't read", () => {
    const odd = changelog("a", "## 0.5.0\n\n### Patch Changes\n\n- something unexpected\n");
    expect(() => releaseNotes([odd], "0.5.0")).toThrow(new RangeError('a: cannot read the change "- something unexpected"'));
  });

  it("refuses a change outside a bump heading", () => {
    const odd = changelog("a", "## 0.5.0\n\n- 1111111: Fix.\n");
    expect(() => releaseNotes([odd], "0.5.0")).toThrow(new RangeError('a: the change "- 1111111: Fix." is under no bump heading'));
  });
});

const UPGRADING = "# Upgrading\n\n## 0.2.0\n\nRename `maxSize` to `writeAtSize`.\n\nThen restart.\n\n## 0.1.0\n\nNothing to do.\n";

describe("adding upgrade notes", () => {
  it("puts the version's upgrade note first, headed with the version before it", () => {
    expect(releaseNotes([CORE, CLIENT, HTTP], "0.2.0", UPGRADING)).toMatch(
      /^### Upgrading from 0\.1\.0\n\nRename `maxSize` to `writeAtSize`\.\n\nThen restart\.\n\n### Minor changes\n/,
    );
  });

  it("heads the note for the first version without a version before it", () => {
    expect(releaseNotes([CORE, CLIENT, HTTP], "0.1.0", UPGRADING)).toMatch(/^### Upgrading\n\nNothing to do\.\n\n### Patch changes\n/);
  });

  it("adds nothing for a version without a note", () => {
    expect(releaseNotes([CORE, CLIENT, HTTP], "0.2.0", "# Upgrading\n\n## 0.1.0\n\nNothing to do.\n")).toBe(releaseNotes([CORE, CLIENT, HTTP], "0.2.0"));
  });

  it("adds each version's note to the whole changelog", () => {
    expect(mergeChangelogs([CORE, CLIENT, HTTP], UPGRADING)).toContain("## 0.2.0\n\n### Upgrading from 0.1.0\n\nRename `maxSize`");
  });
});

describe("writing the whole changelog", () => {
  it("has a title, then every version, newest first by number", () => {
    const ten = changelog("a", "## 0.10.0\n\n### Patch Changes\n\n- 1111111: Ten.\n", "## 0.9.0\n\n### Patch Changes\n\n- 2222222: Nine.\n");
    const merged = mergeChangelogs([ten]);
    expect(merged.startsWith("# Changelog\n\n")).toBe(true);
    expect(merged.indexOf("## 0.10.0\n\n### Patch changes\n\n- Ten.")).toBeLessThan(merged.indexOf("## 0.9.0\n\n### Patch changes\n\n- Nine."));
    expect(merged.endsWith("Packages: all.\n")).toBe(true);
  });
});
