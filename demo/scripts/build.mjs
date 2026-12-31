import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const demoDir = path.resolve(__dirname, "..");
const repoRoot = path.resolve(demoDir, "..");
const distDir = path.join(demoDir, "dist");
const publicDir = path.join(demoDir, "public");

const compiledLib = path.join(repoRoot, "dist", "index.js");
if (!fs.existsSync(compiledLib)) {
  console.error("Missing compiled library at ../dist/index.js. Run `npm run build` in repo root first.");
  process.exit(1);
}

fs.rmSync(distDir, { recursive: true, force: true });
fs.mkdirSync(distDir, { recursive: true });

const sharedOptions = {
  bundle: true,
  format: "esm",
  platform: "browser",
  target: "es2022",
  minify: true,
  absWorkingDir: demoDir,
  nodePaths: [path.join(repoRoot, "node_modules")],
  define: {
    "process.env.NODE_ENV": '"production"',
  },
  logLevel: "info",
};

await Promise.all([
  esbuild.build({
    ...sharedOptions,
    entryPoints: [path.join(demoDir, "src", "app.tsx")],
    outfile: path.join(distDir, "app.js"),
    jsx: "automatic",
  }),
  esbuild.build({
    ...sharedOptions,
    entryPoints: [path.join(demoDir, "src", "worker.ts")],
    outfile: path.join(distDir, "worker.js"),
  }),
]);

for (const asset of ["index.html", "styles.css", "aj.svg", "pipeline.svg", "fonts"]) {
  fs.cpSync(path.join(publicDir, asset), path.join(distDir, asset), { recursive: true });
}

console.log(`Demo built to ${path.relative(repoRoot, distDir)}/`);
