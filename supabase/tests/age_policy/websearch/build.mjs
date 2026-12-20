// Bundles the API files for the tests. Run by run.sh. Output goes to a temp folder, never into the project.
import { build } from "esbuild";
import { mkdirSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../..");
const out = process.argv[2];
if (!out) throw new Error("usage: node build.mjs <outdir>");
mkdirSync(out, { recursive: true });
const entries = {
  websearch: "api/_lib/websearch.ts",
  prompt: "api/_lib/prompt.ts",
  handler: "api/conversation-reply.ts",
  clientsources: "src/lib/webSearchMode.ts",
};
for (const [name, file] of Object.entries(entries)) {
  await build({
    entryPoints: [resolve(root, file)],
    outfile: resolve(out, `${name}.mjs`),
    bundle: true,
    platform: "node",
    format: "esm",
    logLevel: "error",
    banner: { js: "" },
  });
}
console.log("built", Object.keys(entries).join(", "));
