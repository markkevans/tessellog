import { readFileSync } from "node:fs";
import { posix } from "node:path";
import { defineConfig, type DefaultTheme } from "vitepress";
import { withMermaid } from "vitepress-plugin-mermaid";

const REPOSITORY = "https://github.com/markkevans/tessellog";
const SCHEME_OR_ANCHOR_OR_ROOT = /^([a-z][a-z0-9+.-]*:|#|\/)/i;
const HAS_EXTENSION = /\.[a-z0-9]+$/i;

const apiSidebar: DefaultTheme.SidebarItem[] = JSON.parse(
  readFileSync(new URL("../api/typedoc-sidebar.json", import.meta.url), "utf8"),
);

const outsideTheSite = (page: string, href: string): string | undefined => {
  if (SCHEME_OR_ANCHOR_OR_ROOT.test(href)) {
    return undefined;
  }
  const [path = "", fragment] = href.split("#");
  const resolved = posix.normalize(posix.join("docs", posix.dirname(page), path));
  if (resolved.startsWith("docs/") && !resolved.startsWith("docs/snippets")) {
    return undefined;
  }
  const kind = HAS_EXTENSION.test(resolved) ? "blob" : "tree";
  return `${REPOSITORY}/${kind}/main/${resolved}${fragment === undefined ? "" : `#${fragment}`}`;
};

const guides: DefaultTheme.SidebarItem[] = [
  {
    text: "Introduction",
    items: [
      { text: "Overview", link: "/guides/concepts" },
      { text: "Getting started", link: "/guides/getting-started" },
      { text: "The tessellog command", link: "/guides/cli" },
      { text: "Getting help and contributing", link: "/guides/help-and-contributing" },
    ],
  },
  {
    text: "Understanding transparency logs",
    items: [
      { text: "1. What a transparency log is for", link: "/guides/transparency-logs" },
      { text: "2. Merkle trees and proofs", link: "/guides/merkle-trees-and-proofs" },
      { text: "3. Checkpoints, notes and keys", link: "/guides/checkpoints-and-keys" },
      { text: "4. Witnesses and split views", link: "/guides/witnesses-and-split-views" },
      { text: "5. Tiles: logs as static files", link: "/guides/tiles" },
      { text: "6. The life of an entry", link: "/guides/life-of-an-entry" },
      { text: "7. The trust model", link: "/guides/trust-model" },
      { text: "Glossary", link: "/guides/glossary" },
    ],
  },
  {
    text: "Building a log",
    items: [
      { text: "Keys and signing", link: "/guides/keys-and-signing" },
      { text: "Choosing a storage driver", link: "/guides/drivers" },
      { text: "Writing a personality", link: "/guides/personalities" },
      { text: "Antispam and deduplication", link: "/guides/antispam" },
      { text: "Logging sensitive data", link: "/guides/sensitive-data" },
      { text: "The audit-trail evidence format", link: "/guides/audit-evidence" },
      { text: "Static CT", link: "/guides/static-ct" },
    ],
  },
  {
    text: "Tutorials",
    items: [
      { text: "Release transparency", link: "/guides/release-transparency" },
      { text: "An audit trail for an AI agent", link: "/guides/agent-audit" },
      { text: "An audit log for a web app on AWS", link: "/guides/web-app-audit" },
      { text: "A public key directory", link: "/guides/key-directory" },
      { text: "Checking records in the browser", link: "/guides/browser" },
    ],
  },
  {
    text: "Trust and operations",
    items: [
      { text: "Verifying and monitoring", link: "/guides/verifying" },
      { text: "Verify a proof in your browser", link: "/verify" },
      { text: "Witnessing", link: "/guides/witnessing" },
      { text: "Operating a log", link: "/guides/operations" },
      { text: "Versioning and stability", link: "/guides/stability" },
      { text: "When things go wrong", link: "/guides/troubleshooting" },
      { text: "Performance", link: "/guides/performance" },
      { text: "Tessera and Go", link: "/guides/tessera" },
    ],
  },
];

const decisions: DefaultTheme.SidebarItem[] = [
  {
    text: "Architecture decisions",
    items: [
      ["0001-stricter-than-go-where-c2sp-is-stricter", "1. Stricter than Go where C2SP is"],
      ["0002-result-at-trust-boundaries-rangeerror-for-programmer-errors", "2. Results and RangeErrors"],
      ["0003-pure-integration-in-core-thin-drivers", "3. Pure integration, thin drivers"],
      ["0004-stateful-runtime-reassigns-never-mutates", "4. Reassign, never mutate"],
      ["0005-log-driver-contract", "5. The LogDriver contract"],
      ["0006-layered-best-effort-antispam", "6. Layered antispam"],
      ["0007-witnessing", "7. Witnessing"],
      ["0008-cloud-drivers", "8. Cloud drivers"],
      ["0009-garbage-collection-and-migration", "9. Garbage collection and migration"],
      ["0010-static-ct", "10. Static CT"],
      ["0011-integration-surface-and-packaging", "11. Integration surface and packaging"],
      ["0012-refuse-small-order-ed25519-keys", "12. Refuse small-order Ed25519 keys"],
      ["0013-offline-proofs-with-tlog-proof", "13. Offline proofs with tlog-proof"],
      ["0014-ml-dsa-44-cosignatures", "14. ML-DSA-44 cosignatures"],
      ["0015-the-write-path-refuses-what-it-cannot-verify", "15. The write path refuses what it can't verify"],
      ["0016-subtree-cosignatures-and-sign-subtree", "16. Subtree cosignatures and sign-subtree"],
      ["0017-tlog-mirror", "17. A tlog-mirror in the witness package"],
      ["0018-the-public-api-and-its-subpaths", "18. The public API and its subpaths"],
      ["0019-versioned-stored-formats", "19. Versioned stored formats"],
    ].map(([file, text]) => ({ text, link: `/adr/${file}` })),
  },
];

export default withMermaid(defineConfig({
  title: "tessellog",
  description: "Tamper-evident, append-only transparency logs in TypeScript. A port of Tessera.",
  base: "/tessellog/",
  cleanUrls: true,
  lastUpdated: true,
  srcExclude: ["README.md", "snippets/**", "test/**", "verifier/**"],
  head: [
    ["meta", { name: "theme-color", content: "#3c6e71" }],
    ["link", { rel: "icon", type: "image/svg+xml", href: "/tessellog/favicon.svg" }],
  ],
  markdown: {
    config: (md) => {
      const render = md.renderer.rules.link_open ?? ((tokens, idx, options, _env, self) => self.renderToken(tokens, idx, options));
      md.renderer.rules.link_open = (tokens, idx, options, env, self) => {
        const token = tokens[idx];
        const href = token?.attrGet("href");
        const external = href === null || href === undefined ? undefined : outsideTheSite(env.relativePath, href);
        if (token !== undefined && external !== undefined) {
          token.attrSet("href", external);
        }
        return render(tokens, idx, options, env, self);
      };
    },
  },
  themeConfig: {
    logo: { light: "/logo.svg", dark: "/logo-dark.svg", alt: "" },
    nav: [
      { text: "Guide", link: "/guides/getting-started", activeMatch: "/guides/" },
      { text: "API", link: "/api/", activeMatch: "/api/" },
      { text: "Verify a proof", link: "/verify" },
      { text: "Examples", link: `${REPOSITORY}/tree/main/examples` },
      { text: "Decisions", link: "/adr/0001-stricter-than-go-where-c2sp-is-stricter", activeMatch: "/adr/" },
      { text: "npm", link: "https://www.npmjs.com/org/tessellog" },
    ],
    sidebar: {
      "/guides/": guides,
      "/adr/": decisions,
      "/api/": [{ text: "API reference", link: "/api/", items: apiSidebar }],
    },
    socialLinks: [{ icon: "github", link: REPOSITORY }],
    search: { provider: "local" },
    outline: { level: [2, 3] },
    editLink: { pattern: `${REPOSITORY}/edit/main/docs/:path`, text: "Edit this page on GitHub" },
    footer: {
      message: `<a href="${REPOSITORY}/issues/new/choose">Report a bug or suggest a feature</a> · <a href="${REPOSITORY}/blob/main/CONTRIBUTING.md">Contribute</a><br>Apache-2.0. A TypeScript port of Tessera; not affiliated with the transparency-dev project.`,
      copyright: "Copyright 2026 Mark Evans",
    },
  },
}));
