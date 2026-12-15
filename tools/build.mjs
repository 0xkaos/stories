import { fileURLToPath } from "node:url";
import { build } from "esbuild";

process.chdir(fileURLToPath(new URL("..", import.meta.url)));
await build({
  entryPoints: ["src/cloud.mjs", "src/upload.mjs", "src/reader-font.mjs"],
  outdir: "assets", loader: {".tsv": "text"},
  bundle: true, format: "iife", minify: true, target: "es2020", legalComments: "eof"
});
