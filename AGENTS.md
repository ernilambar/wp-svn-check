# AGENTS.md

## Overview

Node.js CLI that checks a WordPress.org plugin's SVN repo for common issues (missing readme, bad stable tag, missing main plugin file, missing assets). ESM, Node >=22, no `svn` binary; reads SVN directory listings over WebDAV PROPFIND, files over HTTP GET, and the WordPress.org plugin API 1.0 for Requires Plugins checks.

## Architecture

```
bin/cli.js                       # entry point: parse args, run analyzer, render, set exit code
src/lib/slug.js                  # sanitize/validate plugin slug, build base SVN URL
src/lib/fetcher.js               # fetchRaw/fetchDirectory — GET/PROPFIND HTTP layer, never throws
src/lib/parse-multistatus.js     # parse WebDAV multistatus XML from a PROPFIND listing
src/lib/parse-readme.js          # extract fields from readme.txt/.md
src/lib/parse-plugin-headers.js  # extract fields from the main plugin PHP file's docblock
src/lib/report.js                # fluent report/section/check builder + pass/warn/fail/info summary
src/lib/analyzer.js              # orchestrates fetch+parse into a report
src/lib/exit-code.js             # maps a report to the tiered CI exit code
src/render/terminal.js           # default colored terminal output
src/render/markdown.js           # --format markdown output
test/                            # node:test, mirrors src/ layout; HTTP mocked via undici MockAgent
```

## Setup

```sh
npm install
```

## Commands

```sh
npm run format     # auto-fix neostandard violations
npm run lint       # neostandard linter, zero errors required
npm test           # node --test, HTTP mocked via undici MockAgent
```

## Exit codes

Tiered so CI can distinguish plugin problems from tool problems:
`0` all pass · `1` has warn · `2` has fail · `3` not_found (no SVN repo) ·
`4` tool error (bad usage, invalid slug, or SVN mirror unreachable, including
a mid-run mirror failure).
`not_found` vs `unreachable` is decided by the trunk listing: `404` means
`not_found`; any transport failure or unexpected status at any point in the
run means `unreachable` (exit `4`), never a partial report (see
`src/lib/analyzer.js`).

## Conventions

- **Fetch layer never throws** — transport failures are returned, not thrown, so the analyzer can distinguish a dead network from a real 404.
- **Tiered exit codes** — `0` all pass · `1` has warn · `2` has fail · `3` not_found · `4` tool error. Preserve these; CI relies on them.
- **No network in tests** — HTTP is always mocked with undici `MockAgent`. Never add a test that hits the real SVN mirror.
- **Lint with `neostandard`** — flat config in `eslint.config.mjs`. Run `format` before `lint`.
- **Mirror src layout in tests** — `test/` mirrors `src/` file-for-file.

## Quality gate

All must pass before a task is complete:

- `npm run format` — auto-fix `neostandard` violations (run before lint)
- `npm run lint` — zero errors; fix and re-run until clean
- `npm test` — zero failures

On failure: fix, then re-run from that step.
