/**
 * Node entry bundled by scripts/geo-reference-import.mjs.
 * Defaults to a dry run. --execute is the only path that can open psql.
 * A local PostGIS container is used with --docker-container. Host psql is
 * used only for a loopback DATABASE_URL, or a target explicitly authorized.
 */
import { createHash } from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  PRODUCTION_PROJECT_REF,
  SUPABASE_ROOT_CA_SHA256,
  assertImportMayWrite,
  assertProductionImportSources,
  buildGeoImportSql,
  classifyGeoImportRejections,
  databasePassword,
  describeProductionDatabaseUrl,
  isLoopbackDatabaseUrl,
  productionImagePsqlArgs,
  withProductionPsqlEnvironment,
  isSupabaseDatabaseHost,
  parseImportArgs,
  prepareGeoImport,
  reviewedSourceIntegrity,
  summarizeGeoImport,
} from "../src/lib/geoReferenceImport.ts";

const PRODUCTION_PSQL_IMAGE = "postgis/postgis:17-3.4";

export async function runGeoImportCli(
  argv: readonly string[],
  env: NodeJS.ProcessEnv = process.env
) {
  const args = parseImportArgs(argv);
  if (!args.cities || !args.admin1 || !args.boundaries || !args.sourceRevision) {
    throw new Error(
      "Required: --cities --admin1 --boundaries --source-revision. Default mode is dry-run."
    );
  }
  const citiesBytes = readFileSync(args.cities);
  const admin1Bytes = readFileSync(args.admin1);
  const boundaryBytes = readFileSync(args.boundaries);
  const sourceFiles = {
    cities: { sha256: createHash("sha256").update(citiesBytes).digest("hex") },
    admin1: { sha256: createHash("sha256").update(admin1Bytes).digest("hex") },
    boundaries: { sha256: createHash("sha256").update(boundaryBytes).digest("hex") },
  };
  const sourceIntegrity = reviewedSourceIntegrity({
    sourceRevision: args.sourceRevision,
    citiesSha256: sourceFiles.cities.sha256,
    admin1Sha256: sourceFiles.admin1.sha256,
    boundariesSha256: sourceFiles.boundaries.sha256,
  });
  const prepared = prepareGeoImport({
    citiesText: citiesBytes.toString("utf8"),
    admin1Text: admin1Bytes.toString("utf8"),
    boundariesText: boundaryBytes.toString("utf8"),
    sourceRevision: args.sourceRevision,
  });
  const { unexpectedRejections } = classifyGeoImportRejections(prepared);
  const statements =
    unexpectedRejections.length === 0 ? buildGeoImportSql(prepared, args.batchSize) : null;
  const report = {
    ...summarizeGeoImport(prepared, statements),
    sourceFiles,
    sourceIntegrity,
  };
  if (args.reportOut) {
    writeFileSync(
      args.reportOut,
      JSON.stringify(
        {
          ...report,
          rejections: prepared.rejections,
          duplicateCityIds: prepared.duplicateCityIds,
          duplicateNames: prepared.duplicateNames,
        },
        null,
        2
      )
    );
  }
  if (!args.execute) {
    console.log(JSON.stringify(report, null, 2));
    return report;
  }
  const databaseUrl = args.dockerContainer ? null : (args.databaseUrl ?? env.DATABASE_URL);
  assertImportMayWrite({
    execute: true,
    databaseUrl,
    dockerContainer: args.dockerContainer,
    confirmProject: args.confirmProject,
    authorizeProductionImport: args.authorizeProductionImport,
    authorizeNonlocalImport: args.authorizeNonlocalImport,
    allowRejections: args.allowRejections,
  });
  assertProductionImportSources({
    execute: true,
    databaseUrl,
    authorizeProductionImport: args.authorizeProductionImport,
    sourceRevision: prepared.sourceRevision,
    citiesSha256: sourceFiles.cities.sha256,
    admin1Sha256: sourceFiles.admin1.sha256,
    boundariesSha256: sourceFiles.boundaries.sha256,
  });
  if (!statements) {
    throw new Error("unexpected rejections block import");
  }
  if (args.dockerContainer) {
    assertLocalPostgisContainer(args.dockerContainer);
    await writeWithDockerPsql(statements.join("\n"), args.dockerContainer);
  } else {
    const targetUrl = args.databaseUrl ?? env.DATABASE_URL ?? "";
    let host = "";
    try {
      host = new URL(targetUrl).hostname.toLowerCase();
    } catch {
      host = "";
    }
    if (isSupabaseDatabaseHost(host) && !isLoopbackDatabaseUrl(targetUrl)) {
      const production = describeProductionDatabaseUrl(targetUrl);
      const password = databasePassword(targetUrl);
      await writeWithImagePsql(statements.join("\n"), { ...production, password });
    } else {
      await writeWithPsql(statements.join("\n"), targetUrl);
    }
  }
  console.log(JSON.stringify({ ...report, writes: true }, null, 2));
  return { ...report, writes: true };
}

function assertLocalPostgisContainer(name: string) {
  const running = dockerFormat(name, "{{.State.Running}}");
  const image = dockerFormat(name, "{{.Config.Image}}");
  const portsJson = dockerFormat(name, "{{json .HostConfig.PortBindings}}");
  const envJson = dockerFormat(name, "{{json .Config.Env}}");
  if (running !== "true") throw new Error(`container ${name} is not running`);
  if (!image.startsWith("postgis/postgis:")) {
    throw new Error(`container ${name} is not an official postgis/postgis image`);
  }
  const blob = `${portsJson}\n${envJson}`;
  if (blob.includes(PRODUCTION_PROJECT_REF) || /supabase\.(co|com)/i.test(blob)) {
    throw new Error("refusing a container that references a hosted Supabase project");
  }
  const ports = JSON.parse(portsJson || "{}") as Record<
    string,
    { HostIp?: string }[] | null
  >;
  const bindings = Object.values(ports).flatMap((entry) => entry ?? []);
  if (bindings.length === 0) {
    throw new Error("container must publish Postgres on 127.0.0.1");
  }
  for (const binding of bindings) {
    const host = binding.HostIp || "0.0.0.0";
    if (host !== "127.0.0.1" && host !== "::1") {
      throw new Error(`container port is published on ${host}, not loopback`);
    }
  }
}

function dockerFormat(name: string, format: string): string {
  const result = spawnSync("docker", ["inspect", "--format", format, name], {
    encoding: "utf8",
  });
  if (result.status !== 0) {
    throw new Error(result.stderr || `docker inspect failed for ${name}`);
  }
  return result.stdout.trim();
}

function writeWithPsql(sql: string, databaseUrl: string): Promise<void> {
  return runProcess("psql", [databaseUrl, "-v", "ON_ERROR_STOP=1", "-f", "-"], sql, "psql");
}

function supabaseCaPath(): string {
  const path = join(process.cwd(), "scripts", "certs", "supabase-prod-ca-2021.crt");
  const hash = createHash("sha256").update(readFileSync(path)).digest("hex");
  if (hash !== SUPABASE_ROOT_CA_SHA256) {
    throw new Error("Supabase Root 2021 CA fingerprint does not match");
  }
  return path;
}

function writeWithImagePsql(
  sql: string,
  connection: {
    host: string;
    port: number;
    user: string;
    database: string;
    password: string;
    sslmode: string;
  }
): Promise<void> {
  const directory = mkdtempSync(join(tmpdir(), "echotoo-geo-import-"));
  const sqlFile = join(directory, "import.sql");
  writeFileSync(sqlFile, sql);
  const childEnv = withProductionPsqlEnvironment(process.env, connection);
  const certificate = supabaseCaPath();
  return runProcess(
    "docker",
    [
      "run",
      "--rm",
      "--env",
      "PGHOST",
      "--env",
      "PGPORT",
      "--env",
      "PGUSER",
      "--env",
      "PGDATABASE",
      "--env",
      "PGPASSWORD",
      "--env",
      "PGSSLMODE",
      "--env",
      "PGSSLROOTCERT",
      "--env",
      "PGCONNECT_TIMEOUT",
      "-v",
      `${certificate}:/supabase-ca.crt:ro`,
      "-v",
      `${sqlFile}:/import.sql:ro`,
      "--entrypoint",
      "psql",
      PRODUCTION_PSQL_IMAGE,
      ...productionImagePsqlArgs(connection.user),
    ],
    "",
    "docker psql",
    childEnv
  ).finally(() => {
    rmSync(directory, { recursive: true, force: true });
  });
}

function writeWithDockerPsql(sql: string, container: string): Promise<void> {
  return runProcess(
    "docker",
    ["exec", "-i", container, "psql", "-U", "postgres", "-d", "echotoo_geo", "-v", "ON_ERROR_STOP=1", "-f", "-"],
    sql,
    "docker psql"
  );
}

export function runProcess(
  command: string,
  args: string[],
  stdin: string,
  label: string,
  env: NodeJS.ProcessEnv = process.env
): Promise<void> {
  return new Promise((resolve, reject) => {
    const stderr: Buffer[] = [];
    const child = spawn(command, args, {
      stdio: [stdin.length > 0 ? "pipe" : "ignore", "inherit", "pipe"],
      env,
    });
    let settled = false;
    const fail = (error: Error) => {
      if (settled) return;
      settled = true;
      reject(error);
    };
    child.stderr?.on("data", (chunk: Buffer) => {
      stderr.push(chunk);
      process.stderr.write(chunk);
    });
    child.on("error", () => {
      fail(new Error(`${label} is not available; the import was not written`));
    });
    child.on("close", (code) => {
      if (code === 0) {
        if (!settled) {
          settled = true;
          resolve();
        }
        return;
      }
      const text = Buffer.concat(stderr).toString("utf8").trim();
      const relevant = text
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line.length > 0 && !line.startsWith("What's next:"))
        .slice(-4)
        .join("\n");
      fail(
        new Error(
          relevant
            ? `${label} exited ${code}: ${relevant}`
            : `${label} exited ${code}; rerun the same command to retry upserts`
        )
      );
    });
    const input = child.stdin;
    if (!input) return;
    const closedPipe = (error: NodeJS.ErrnoException | null | undefined) =>
      error?.code === "EOF" || error?.code === "EPIPE" || error?.code === "ERR_STREAM_DESTROYED";
    input.on("error", (error: NodeJS.ErrnoException) => {
      if (!closedPipe(error)) fail(error);
    });
    child.on("exit", () => {
      if (!input.destroyed) input.destroy();
    });
    try {
      input.write(stdin, (error) => {
        if (closedPipe(error) || settled || input.destroyed) return;
        try {
          input.end();
        } catch {
          // psql already closed the pipe after an authentication failure.
        }
      });
    } catch {
      // The pipe closed before this process finished queueing SQL.
    }
  });
}
