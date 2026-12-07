# wp-svn-check

CLI to check a WordPress.org plugin's SVN repo for common issues.

## Usage

```sh
npx wp-svn-check <slug>
npx wp-svn-check <slug> --format markdown
npx wp-svn-check <slug> --format json
```

`<slug>` is the plugin's WordPress.org slug (e.g. `hello-dolly`), taken from
its `https://wordpress.org/plugins/{slug}/` URL.

## Flags

| Flag | Values | Description |
| --- | --- | --- |
| `--format` | `json`, `markdown` | Output format. Omit for the default colored terminal report. |
| `-h`, `--help` | — | Show usage. |
| `-v`, `--version` | — | Show the installed version. |

## Exit codes

| Code | Meaning |
| --- | --- |
| `0` | All checks passed. |
| `1` | At least one `warn`, no `fail`. |
| `2` | At least one `fail`. |
| `3` | Plugin not found — the slug has no SVN repo on WordPress.org. |
| `4` | Tool error — invalid slug, bad CLI usage, or the mirror was unreachable (DNS/timeout/offline). |

Codes `3` and `4` are separate so CI can distinguish a broken plugin from an
incomplete run.

## Requirements

Node.js 22 or later.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE) © [Nilambar Sharma](https://www.nilambar.net)
