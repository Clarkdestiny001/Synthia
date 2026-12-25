// Bundles the API files for the provider tests. Run by run.sh. Output goes to a temp folder, never into the project.
import { build } from "esbuild";
import { mkdirSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const out = process.argv[2];
if (!out) throw new Error("usage: node build.mjs <outdir>");
mkdirSync(out, { recursive: true });
await build({
  entryPoints: [resolve(here, "entry.ts")],
  outfile: resolve(out, "all.mjs"),
  bundle: true,
  platform: "node",
  format: "esm",
  logLevel: "error",
});
console.log("built all.mjs");
