import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { parseArgs, run } from "../src/cli.ts";

function fixture(): string {
  const root = mkdtempSync(join(tmpdir(), "pbundle-"));
  mkdirSync(join(root, "dns"), { recursive: true });
  writeFileSync(join(root, "main.md"), "zone {{> dns/zone.md}}");
  writeFileSync(join(root, "dns", "zone.md"), "example.org {{> dns/records.md}}");
  writeFileSync(join(root, "dns", "records.md"), "42 records");
  writeFileSync(join(root, "dns", "_footer.md"), "footer");
  return root;
}

function capture(argv: string[]): { code: number; out: string; err: string } {
  const chunks: string[] = [];
  const errors: string[] = [];
  const code = run(argv, (text) => chunks.push(text), (text) => errors.push(text));
  return { code, out: chunks.join(""), err: errors.join("") };
}

test("bundles a template to stdout", (t) => {
  const root = fixture();
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const result = capture(["main.md", "--partials", root]);
  assert.equal(result.code, 0);
  assert.equal(result.out, "zone example.org 42 records");
});

test("emits one jsonl row", (t) => {
  const root = fixture();
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const result = capture(["main.md", "--partials", root, "--jsonl"]);
  assert.equal(result.code, 0);
  const row = JSON.parse(result.out.trim()) as { name: string; includes: string[] };
  assert.equal(row.name, "main.md");
  assert.deepEqual(row.includes, ["dns/zone.md", "dns/records.md"]);
});

test("lists bundleable templates", (t) => {
  const root = fixture();
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const result = capture(["--list", "--partials", root]);
  assert.equal(result.code, 0);
  assert.deepEqual(result.out.trim().split("\n"), ["dns/records.md", "dns/zone.md", "main.md"]);
});

test("missing partials exit with code 1", (t) => {
  const root = fixture();
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const result = capture(["nope.md", "--partials", root]);
  assert.equal(result.code, 1);
  assert.match(result.err, /missing_partial/);
});

test("depth limit failures exit with code 1", (t) => {
  const root = fixture();
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const result = capture(["main.md", "--partials", root, "--max-depth", "1"]);
  assert.equal(result.code, 1);
  assert.match(result.err, /max_depth/);
});

test("unknown flags exit with code 2", () => {
  const result = capture(["--nope"]);
  assert.equal(result.code, 2);
  assert.match(result.err, /unknown option/);
});

test("parseArgs reads the depth limit", () => {
  const options = parseArgs(["--max-depth", "3", "main.md"]);
  assert.equal(options.maxDepth, 3);
  assert.deepEqual(options.templates, ["main.md"]);
  assert.throws(() => parseArgs(["--max-depth", "0"]), /positive integer/);
});
