# Security

## Reporting a problem

Report security problems privately, through GitHub's private vulnerability reporting: https://github.com/markkevans/tessellog/security/advisories/new (on the repository's **Security** tab, **Report a vulnerability**). Please don't open a public issue or pull request for them.

Tell us:
- which package and version is affected;
- how to reproduce it, ideally as a failing test;
- what someone could do with it.

We'll reply on the report within 7 days and agree a fix and a disclosure date with you, which is at most 90 days after your report. Once a release contains the fix, we publish a GitHub security advisory, with a CVE where one applies. Tell us if you'd like to be credited.

## Supported versions

tessellog is at version 0.x. Fixes go into the next release, and every `@tessellog/*` package shares one version number, so upgrade them all to the newest version to get a fix.

## What counts

A security problem is anything that lets someone get past the checks a transparency log relies on. For example:
- a client accepts an entry, proof or checkpoint that doesn't verify;
- the appender signs a checkpoint that isn't consistent with one it published before;
- a witness cosigns two checkpoints that tell different histories;
- a private key appears in an error message or a log;
- untrusted input, such as a proof, a tile, a policy or an HTTP request, crashes a process or makes it use unbounded memory or time;
- a request path reaches files outside a log's directory.

A writer whose machine or credentials are compromised can sign anything with the log's key. That is what witnesses and monitors are there to catch, so it isn't a bug in tessellog by itself. Problems in your storage provider or cloud account are out of scope too.

## Reviews

tessellog hasn't had an independent security audit.
