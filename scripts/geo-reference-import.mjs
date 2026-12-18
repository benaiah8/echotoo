/**
 * Dry-run by default.
 * node scripts/geo-reference-import.mjs --cities cities500.txt --admin1 admin1CodesASCII.txt --boundaries countries.geojson --source-revision geonames-YYYY-MM-DD
 * Writing also requires --execute and DATABASE_URL. A production URL additionally
 * requires --confirm-project otfbgcvxevwtybfltvuf --authorize-production-import.
 * Production writes use psql inside postgis/postgis:17-3.4 with sslmode=verify-full
 * and scripts/certs/supabase-prod-ca-2021.crt. The direct host and the session
 * pooler aws-1-eu-central-1.pooler.supabase.com:5432 are accepted.
 * The pooler username must be postgres.otfbgcvxevwtybfltvuf. Port 6543 is rejected.
 * --allow-rejections does not authorize skipped rows.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import * as esbuild from "esbuild";

const DIR = path.dirname(fileURLToPath(import.meta.url));
const tmp = path.join(os.tmpdir(), `echotoo-geo-import-${process.pid}.mjs`);

await esbuild.build({
  entryPoints: [path.join(DIR, "geoReferenceImportEntry.ts")],
  bundle: true,
  platform: "node",
  format: "esm",
  outfile: tmp,
  logLevel: "silent",
  packages: "external",
});

try {
  const mod = await import(pathToFileURL(tmp).href);
  await mod.runGeoImportCli(process.argv.slice(2));
} finally {
  fs.rmSync(tmp, { force: true });
}
