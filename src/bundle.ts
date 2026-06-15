import { createHash } from "node:crypto";

export const INCLUDE_PATTERN = /\{\{>\s*([A-Za-z0-9._/-]+)\s*\}\}/g;
export const DEFAULT_MAX_DEPTH = 8;

export class BundleError extends Error {
  readonly code: string;
  readonly trail: string[];

  constructor(code: string, message: string, trail: string[] = []) {
    super(message);
    this.name = "BundleError";
    this.code = code;
    this.trail = trail;
  }
}

export interface PartialReader {
  read(name: string): string | null;
  list(): string[];
}

export interface BundleOptions {
  maxDepth?: number;
  missing?: "error" | "keep";
}

export interface ResolvedBundle {
  name: string;
  text: string;
  includes: string[];
  sha256: string;
  bytes: number;
}

export function normalizeName(raw: string): string {
  const trimmed = raw.trim().replace(/^\.?\//, "");
  if (trimmed.length === 0) {
    throw new BundleError("empty_name", "partial name is empty");
  }
  if (trimmed.includes("..")) {
    throw new BundleError("unsafe_name", `partial name escapes the partials directory: ${raw}`);
  }
  if (!/^[A-Za-z0-9._/-]+$/.test(trimmed)) {
    throw new BundleError("invalid_name", `partial name has unsupported characters: ${raw}`);
  }
  return trimmed;
}

export function hashText(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

export function resolveTemplate(name: string, reader: PartialReader, options: BundleOptions = {}): ResolvedBundle {
  const maxDepth = options.maxDepth ?? DEFAULT_MAX_DEPTH;
  const missing = options.missing ?? "error";
  const includes: string[] = [];
  const trail: string[] = [];

  const walk = (current: string, depth: number): string => {
    const key = normalizeName(current);
    if (depth > maxDepth) {
      throw new BundleError("max_depth", `include depth above ${maxDepth} at ${key}`, [...trail, key]);
    }
    if (trail.includes(key)) {
      throw new BundleError("cycle", `circular include ${[...trail, key].join(" -> ")}`, [...trail, key]);
    }
    const body = reader.read(key);
    if (body === null) {
      if (missing === "keep") return `{{> ${key} }}`;
      throw new BundleError("missing_partial", `partial not found: ${key}`, [...trail, key]);
    }
    trail.push(key);
    const rendered = body.replace(INCLUDE_PATTERN, (_match: string, child: string) => {
      const childKey = normalizeName(child);
      includes.push(childKey);
      return walk(childKey, depth + 1);
    });
    trail.pop();
    return rendered;
  };

  const text = walk(name, 0);
  return { name: normalizeName(name), text, includes, sha256: hashText(text), bytes: Buffer.byteLength(text, "utf8") };
}

export function selectTargets(reader: PartialReader, requested: string[]): string[] {
  if (requested.length > 0) return requested.map(normalizeName);
  return reader
    .list()
    .map(normalizeName)
    .filter((name) => !(name.split("/").pop() ?? name).startsWith("_"))
    .sort();
}

export function toJsonl(bundles: ResolvedBundle[]): string {
  if (bundles.length === 0) return "";
  const rows = bundles.map((bundle) =>
    JSON.stringify({
      name: bundle.name,
      bytes: bundle.bytes,
      sha256: bundle.sha256,
      includes: bundle.includes,
      text: bundle.text,
    }),
  );
  return `${rows.join("\n")}\n`;
}
