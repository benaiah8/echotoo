/**
 * Turn catalog exports into a schema-only lab script.
 * The exports contain definitions, not rows.
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";

function catalogRows(path) {
  const raw = readFileSync(path, "utf8");
  let text = raw;
  if (raw.trimStart().startsWith("{")) {
    const outer = JSON.parse(raw);
    if (typeof outer.result === "string") text = outer.result;
  }
  const start = text.indexOf("[{");
  const end = text.lastIndexOf("}]");
  if (start < 0 || end < start) throw new Error(`No catalog rows in ${path}`);
  return JSON.parse(text.slice(start, end + 2));
}

const root = dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const outDir = join(root, "..", "supabase", "fixtures", "schema-snapshot");
mkdirSync(outDir, { recursive: true });

const tables = catalogRows(process.argv[2]);
const indexes = catalogRows(process.argv[3]);
const functions = process.argv.slice(4).flatMap(catalogRows);

const header = `-- Schema-only lab snapshot assembled from production catalog definitions.
-- No rows, credentials, or secrets. Generated for the disposable integration database.
`;

const sequences = `CREATE SEQUENCE IF NOT EXISTS public.interest_tags_id_seq;
CREATE SEQUENCE IF NOT EXISTS public.referral_sources_id_seq;
CREATE SEQUENCE IF NOT EXISTS public.profile_member_no_seq;
`;

const tableSql = tables
  .map((row) => `CREATE TABLE public.${row.relname} (\n  ${row.cols}\n);`)
  .join("\n\n");

const skipped = [];
const functionSql = functions
  .map((row) => row.def.trim().replace(/;\s*$/, "") + ";")
  .filter((def) => {
    const lower = def.toLowerCase();
    if (
      lower.includes("cron.") ||
      lower.includes("net.http") ||
      lower.includes("vault.") ||
      lower.includes("language c")
    ) {
      skipped.push(def.slice(0, 80));
      return false;
    }
    return true;
  })
  .join("\n\n");

writeFileSync(
  join(outDir, "01_tables.sql"),
  `${header}\nCREATE EXTENSION IF NOT EXISTS postgis;\nCREATE EXTENSION IF NOT EXISTS pgcrypto;\nCREATE EXTENSION IF NOT EXISTS pg_trgm;\nCREATE EXTENSION IF NOT EXISTS "uuid-ossp";\n\nDO $roles$\nBEGIN\n  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon NOLOGIN; END IF;\n  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;\n  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN CREATE ROLE service_role NOLOGIN; END IF;\nEND\n$roles$;\n\nCREATE SCHEMA IF NOT EXISTS auth;\nCREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT NULL::uuid $$;\n\nDO $enum$\nBEGIN\n  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'post_type') THEN\n    CREATE TYPE public.post_type AS ENUM ('rendezvous', 'playbook', 'experience', 'hangout');\n  END IF;\nEND\n$enum$;\n\n${sequences}\n${tableSql}\n`
);

writeFileSync(
  join(outDir, "02_functions.sql"),
  `${header}\nSET check_function_bodies = off;\n\n${functionSql}\n\nSET check_function_bodies = on;\n`
);

writeFileSync(
  join(outDir, "03_indexes.sql"),
  `${header}\n${indexes.map((row) => row.def.replace(/;\s*$/, "") + ";").join("\n")}\n`
);

console.log(
  JSON.stringify({
    tables: tables.length,
    functions: functions.length,
    skipped: skipped.length,
    indexes: indexes.length,
  })
);
