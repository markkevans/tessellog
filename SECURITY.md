# Security

## Reporting a problem

Report security problems privately. On the repository's **Security** tab, choose **Report a vulnerability**. Please don't open a public issue or pull request for them.

Tell us:
- which package and version is affected;
- how to reproduce it, ideally as a failing test;
- what someone could do with it.

We'll reply on the report, agree a fix with you, and publish a GitHub security advisory once a release contains it. Tell us if you'd like to be credited.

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
