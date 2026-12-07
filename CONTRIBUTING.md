# Contributing

## Requirements

- Node.js 22 or later
- npm

## Setup

```sh
npm install
```

## Scripts

```sh
npm run format   # auto-fix neostandard violations (run before lint)
npm run lint     # neostandard linter, zero errors required
npm test         # node --test, HTTP mocked via undici MockAgent
```

## Tests

- `test/` mirrors the `src/` layout file-for-file.
- Never add a test that hits the real SVN mirror; mock HTTP with undici's `MockAgent`.
- Run the full suite with `npm test` before opening a pull request.

## Manual testing

Verify the key commands against the real CLI:

```sh
node bin/cli.js hello-dolly
node bin/cli.js hello-dolly --format markdown
node bin/cli.js this-slug-does-not-exist
```

## Pull requests

- Keep changes focused and match existing code style.
- Preserve the tiered exit codes (`0` pass, `1` warn, `2` fail, `3` not found, `4` tool error); CI relies on them.
- Add user-visible changes to `CHANGELOG.md`.
- Make sure `npm run format`, `npm run lint`, and `npm test` pass.
