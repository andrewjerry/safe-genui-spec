import fs from "node:fs";
import path from "node:path";

const FORBIDDEN_PATTERNS = [
  { name: "dangerouslySetInnerHTML", regex: /\bdangerouslySetInnerHTML\b/ },
  { name: "innerHTML assignment", regex: /\.innerHTML\s*=/ },
  { name: "outerHTML assignment", regex: /\.outerHTML\s*=/ },
  { name: "eval()", regex: /\beval\s*\(/ },
  { name: "new Function()", regex: /\bnew\s+Function\s*\(/ },
];

function walk(dir) {
  const files = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...walk(full));
    else if (/\.(ts|tsx|js|mjs)$/.test(entry.name)) files.push(full);
  }
  return files;
}

const srcFiles = walk(path.resolve("src"));
const violations = [];

for (const file of srcFiles) {
  // security.ts intentionally names forbidden prop keys in its denylist Set.
  if (path.basename(file) === "security.ts") continue;
  const content = fs.readFileSync(file, "utf8");
  for (const pattern of FORBIDDEN_PATTERNS) {
    if (pattern.regex.test(content)) {
      violations.push(`${path.relative(process.cwd(), file)}: forbidden ${pattern.name}`);
    }
  }
}

if (violations.length > 0) {
  console.error("Hygiene check failed:\n" + violations.join("\n"));
  process.exit(1);
}

console.log(`Hygiene check passed (${srcFiles.length} source files scanned).`);
