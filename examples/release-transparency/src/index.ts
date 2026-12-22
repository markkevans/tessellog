export {
  describeArtifact,
  formatManifest,
  MANIFEST_FORMAT,
  parseManifest,
  type ReleaseArtifact,
  type ReleaseManifest,
} from "./manifest.js";
export { publishRelease, type PublishedRelease } from "./publish.js";
export { verifyDownload, type Download, type DownloadCheck, type DownloadVerdict } from "./verify-download.js";
export { createReleaseWatcher, type ReleaseAlert, type ReleaseWatcher, type WatchedPoll } from "./watch.js";
export { EXIT_CODES, publishFiles, runVerifyCommand, type CommandOutcome, type ExitCode, type PublishedFiles, type VerifyCommand } from "./commands.js";
export { runDemo, type DemoInstall, type DemoResult } from "./demo.js";
