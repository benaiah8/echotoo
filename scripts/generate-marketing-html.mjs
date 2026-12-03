/**
 * Phase 2D.1 — optional CLI wrapper. Prefer Vite closeBundle generation.
 * Bundles scripts/writeMarketingHtmlEntry.ts with esbuild and runs it.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import * as esbuild from "esbuild";

const DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(DIR, "..");

export async function writeMarketingLandingHtml(
  outDir = path.join(ROOT, "dist")
) {
  const tmp = path.join(outDir, `_echotoo_write_marketing_${Date.now()}.mjs`);
  await esbuild.build({
    entryPoints: [path.join(DIR, "writeMarketingHtmlEntry.ts")],
    bundle: true,
    platform: "node",
    format: "esm",
    outfile: tmp,
    jsx: "automatic",
    logLevel: "silent",
    packages: "external",
    define: {
      __ECHOTOO_IOS_BUILD__: "false",
      __ECHOTOO_INTERNAL_TOOLS__: "false",
      "import.meta.env": JSON.stringify({
        DEV: false,
        PROD: true,
        MODE: "production",
        SSR: true,
      }),
    },
  });
  process.env.ECHOTOO_OUT_DIR = outDir;
  try {
    await import(pathToFileURL(tmp).href);
  } finally {
    fs.rmSync(tmp, { force: true });
  }
  return path.join(outDir, "landing.html");
}

const isDirectRun =
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  writeMarketingLandingHtml()
    .then((out) => {
      console.log(`[echotoo] wrote ${out}`);
    })
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}
