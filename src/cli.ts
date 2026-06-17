import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";

import { BundleError, resolveTemplate, selectTargets, toJsonl, type PartialReader, type ResolvedBundle } from "./bundle.ts";

export const USAGE = `pbundle [options] [template ...]

  --partials <dir>  directory holding partials (default: partials)
  --jsonl           emit one JSON object per bundle
  --out <file>      write the result to a file instead of stdout
  --max-depth <n>   include depth limit (default: 8)
  --keep-missing    leave unresolved include markers in place
  --list            list bundleable templates and exit
  --help            print this text
`;

export interface CliOptions {
  partialsDir: string;
  templates: string[];
  jsonl: boolean;
  out: string | null;
  maxDepth: number;
  keepMissing: boolean;
  list: boolean;
  help: boolean;
}

function usage(message: string): BundleError {
  return new BundleError("usage", message);
}

function requireValue(argv: string[], index: number, flag: string): string {
  const value = argv[index + 1];
  if (value === undefined || value.startsWith("--")) throw usage(`${flag} needs a value`);
  return value;
}

export function parseArgs(argv: string[]): CliOptions {
  const options: CliOptions = { partialsDir: "partials", templates: [], jsonl: false, out: null, maxDepth: 8, keepMissing: false, list: false, help: false };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--partials") {
      options.partialsDir = requireValue(argv, index, arg);
      index += 1;
    } else if (arg === "--out") {
      options.out = requireValue(argv, index, arg);
      index += 1;
    } else if (arg === "--max-depth") {
      const raw = requireValue(argv, index, arg);
      const depth = Number.parseInt(raw, 10);
      if (!Number.isInteger(depth) || depth < 1) throw usage(`--max-depth expects a positive integer, got ${raw}`);
      options.maxDepth = depth;
      index += 1;
    } else if (arg === "--jsonl") {
      options.jsonl = true;
    } else if (arg === "--keep-missing") {
      options.keepMissing = true;
    } else if (arg === "--list") {
      options.list = true;
    } else if (arg === "--help" || arg === "-h") {
      options.help = true;
    } else if (arg.startsWith("-")) {
      throw usage(`unknown option: ${arg}`);
    } else {
      options.templates.push(arg);
    }
  }
  return options;
}

export function directoryReader(root: string): PartialReader {
  const base = resolve(root);
  const read = (name: string): string | null => {
    const full = resolve(base, name);
    if (full !== base && !full.startsWith(base + sep)) {
      throw new BundleError("unsafe_name", `partial escapes the partials directory: ${name}`);
    }
    try {
      return statSync(full).isFile() ? readFileSync(full, "utf8") : null;
    } catch {
      return null;
    }
  };
  const list = (): string[] => {
    const walk = (dir: string, prefix: string): string[] => {
      const names: string[] = [];
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const next = prefix === "" ? entry.name : `${prefix}/${entry.name}`;
        if (entry.isDirectory()) names.push(...walk(join(dir, entry.name), next));
        else if (entry.isFile()) names.push(next);
      }
      return names;
    };
    try {
      return walk(base, "").sort();
    } catch {
      return [];
    }
  };
  return { read, list };
}

export function run(argv: string[], out: (text: string) => void, err: (text: string) => void): number {
  let options: CliOptions;
  try {
    options = parseArgs(argv);
  } catch (error) {
    if (error instanceof BundleError && error.code === "usage") {
      err(`${error.message}\n`);
      return 2;
    }
    throw error;
  }
  if (options.help) {
    out(USAGE);
    return 0;
  }
  const reader = directoryReader(options.partialsDir);
  if (options.list) {
    const names = selectTargets(reader, []);
    out(names.length > 0 ? `${names.join("\n")}\n` : "");
    return 0;
  }
  const targets = selectTargets(reader, options.templates);
  if (targets.length === 0) {
    err("no templates to bundle\n");
    return 2;
  }
  const bundles: ResolvedBundle[] = [];
  try {
    for (const target of targets) {
      bundles.push(resolveTemplate(target, reader, { maxDepth: options.maxDepth, missing: options.keepMissing ? "keep" : "error" }));
    }
  } catch (error) {
    if (error instanceof BundleError) {
      err(`${error.code}: ${error.message}\n`);
      return 1;
    }
    throw error;
  }
  let payload = toJsonl(bundles);
  if (!options.jsonl) {
    payload = bundles.length === 1 ? bundles[0].text : bundles.map((bundle) => `# ${bundle.name}\n\n${bundle.text}\n`).join("\n");
  }
  if (options.out !== null) {
    writeFileSync(options.out, payload, "utf8");
    return 0;
  }
  out(payload);
  return 0;
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const code = run(process.argv.slice(2), (text) => process.stdout.write(text), (text) => process.stderr.write(text));
  process.exitCode = code;
}
