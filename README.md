# pbundle-cli

Bundle prompt templates and their partials into one resolved file, or stream
every bundle as JSONL when you want to feed the output elsewhere.

```sh
node --experimental-strip-types src/cli.ts main.md --partials partials/
```

Given `partials/main.md`:

```md
Review the zone {{> dns/zone.md}}

{{> dns/record-checks.md}}
```

and `partials/dns/record-checks.md`:

```md
- confirm every A record points at a live address
- confirm every MX target resolves
```

the command prints the merged prompt:

```text
Review the zone example.org (42 records)

- confirm every A record points at a live address
- confirm every MX target resolves
```

## How it works

`pbundle` reads the template, finds every `{{> name }}` marker, and swaps it
for the contents of `partials/name`. Included partials may include other
partials; the resolver walks them depth first and records every name it visits.

Names must stay inside the partials directory. A name with `..`, a leading
slash, or characters outside `A-Za-z0-9._/-` is rejected before any file opens.

## Options

| Flag | Default | What it does |
| --- | --- | --- |
| `--partials <dir>` | `partials` | Directory holding the partial files |
| `--jsonl` | off | Print one JSON object per bundle |
| `--out <file>` | stdout | Write the result to a file |
| `--max-depth <n>` | `8` | Stop after this many nested includes |
| `--keep-missing` | off | Leave unresolved markers in the output |
| `--list` | off | List bundleable templates and exit |
| `--help` | off | Print usage |

Exit codes: `0` on success, `1` when a partial is missing, a cycle is detected,
or the depth limit is hit, and `2` for bad arguments.

## JSONL output

With `--jsonl` every bundle becomes one line:

```json
{"name":"main.md","bytes":118,"sha256":"4f1c...","includes":["dns/zone.md"],"text":"Review the zone ..."}
```

## Project layout

```text
src/bundle.ts   include parsing, resolution, hashing, JSONL encoding
src/cli.ts      argument parsing, directory reader, exit codes
tests/          node:test suites for the resolver and the CLI
```

## Development

```sh
npm test
npm run check
```

Tests use `node:test` and `node:assert`; there is no build step and no
dependency to install. Node 22 or newer is required because the sources run
through `--experimental-strip-types`.

## Troubleshooting

`missing_partial` means the include name does not resolve inside `--partials`.
`cycle` prints the include chain that loops back on itself. `max_depth` names
the partial that sat past `--max-depth`. All three exit with code `1`.

## Limitations

Partials are plain text, so there is no variable substitution. Cycles are
rejected rather than expanded, and the depth limit defaults to eight.

Source: https://github.com/wtqe1466/pbundle-cli
