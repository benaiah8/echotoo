/**
 * Phase 2D.1 / 2D.2 — Node entry bundled by Vite closeBundle to write public HTML.
 * Capacitor continues to boot dist/index.html.
 */
import fs from "node:fs";
import path from "node:path";
import { extractSpaAssetsFromIndexHtml } from "../src/lib/buildPublicHtmlDocument";
import { buildAllPublicPrerenderDocuments } from "../src/lib/publicPagePrerender";

const outDir = process.env.ECHOTOO_OUT_DIR;
if (!outDir) {
  throw new Error("ECHOTOO_OUT_DIR is required");
}

const indexPath = path.join(outDir, "index.html");
if (!fs.existsSync(indexPath)) {
  throw new Error(`Missing SPA shell at ${indexPath}`);
}

const indexHtml = fs.readFileSync(indexPath, "utf8");
const { styles, moduleScripts } = extractSpaAssetsFromIndexHtml(indexHtml);
const documents = buildAllPublicPrerenderDocuments({
  styleTags: styles,
  moduleScriptTags: moduleScripts,
});

for (const doc of documents) {
  const outPath = path.join(outDir, doc.outputRelPath);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, doc.html, "utf8");
  console.log(`[echotoo] public HTML → ${outPath}`);
}
