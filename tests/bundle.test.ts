import assert from "node:assert/strict";
import test from "node:test";

import { BundleError, normalizeName, resolveTemplate, selectTargets, toJsonl, type PartialReader } from "../src/bundle.ts";

function memoryReader(files: Record<string, string>): PartialReader {
  return {
    read: (name) => (Object.hasOwn(files, name) ? files[name] : null),
    list: () => Object.keys(files).sort(),
  };
}

test("resolves nested partials depth first", () => {
  const reader = memoryReader({
    "main.md": "zone {{> dns/zone.md}} end",
    "dns/zone.md": "example.org ({{> dns/records.md}})",
    "dns/records.md": "42 records",
  });
  const bundle = resolveTemplate("main.md", reader);
  assert.equal(bundle.text, "zone example.org (42 records) end");
  assert.deepEqual(bundle.includes, ["dns/zone.md", "dns/records.md"]);
  assert.equal(bundle.bytes, Buffer.byteLength(bundle.text, "utf8"));
  assert.equal(bundle.sha256.length, 64);
});

test("reports circular includes", () => {
  const reader = memoryReader({ "a.md": "{{> b.md}}", "b.md": "{{> a.md}}" });
  assert.throws(
    () => resolveTemplate("a.md", reader),
    (error: unknown) => error instanceof BundleError && error.code === "cycle",
  );
});

test("stops at the depth limit", () => {
  const reader = memoryReader({ "a.md": "{{> b.md}}", "b.md": "{{> c.md}}", "c.md": "leaf" });
  assert.throws(() => resolveTemplate("a.md", reader, { maxDepth: 1 }), /include depth above 1/);
  assert.equal(resolveTemplate("a.md", reader, { maxDepth: 2 }).text, "leaf");
});

test("keeps missing markers when asked", () => {
  const reader = memoryReader({ "main.md": "before {{> nope.md}} after" });
  assert.equal(resolveTemplate("main.md", reader, { missing: "keep" }).text, "before {{> nope.md }} after");
  assert.throws(() => resolveTemplate("main.md", reader), /partial not found/);
});

test("rejects names that leave the partials directory", () => {
  assert.throws(() => normalizeName("../secrets.md"), /escapes the partials directory/);
  assert.throws(() => normalizeName("dns/zone.md;rm"), /unsupported characters/);
});

test("selects templates but skips underscore partials", () => {
  const reader = memoryReader({ "main.md": "", "_shared.md": "", "dns/audit.md": "" });
  assert.deepEqual(selectTargets(reader, []), ["dns/audit.md", "main.md"]);
  assert.deepEqual(selectTargets(reader, ["main.md"]), ["main.md"]);
});

test("jsonl output has one line per bundle", () => {
  const reader = memoryReader({ "main.md": "{{> _head.md}}", "_head.md": "hello" });
  const stream = toJsonl([resolveTemplate("main.md", reader), resolveTemplate("main.md", reader)]);
  const lines = stream.trimEnd().split("\n");
  assert.equal(lines.length, 2);
  const row = JSON.parse(lines[0]) as Record<string, unknown>;
  assert.equal(row.text, "hello");
  assert.equal(row.name, "main.md");
});
