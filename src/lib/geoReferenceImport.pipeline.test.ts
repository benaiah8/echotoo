import { describe, expect, it } from "vitest";
import { runProcess } from "../../scripts/geoReferenceImportEntry";
import {
  GeoImportRowError,
  PRODUCTION_POOLER_USER,
  PRODUCTION_PROJECT_REF,
  PRODUCTION_SESSION_POOLER_HOST,
  REVIEWED_BOUNDARY_EXCLUSION_REASON,
  REVIEWED_BOUNDARY_SOURCE_REVISION,
  REVIEWED_SOURCE_SHA256,
  assertImportMayWrite,
  databasePassword,
  describeProductionDatabaseUrl,
  productionImagePsqlArgs,
  productionPsqlEnvironment,
  withProductionPsqlEnvironment,
  redactDatabaseUrl,
  assertProductionImportSources,
  buildGeoImportSql,
  classifyGeoImportRejections,
  normalizeBoundaryWkt,
  parseImportArgs,
  prepareGeoImport,
  verifiedPostGeographyFromPlace,
} from "./geoReferenceImport";

function cityLine(fields: string[]): string {
  return fields.join("\t");
}

const lasVegas = cityLine([
  "5506956",
  "Las Vegas",
  "Las Vegas",
  "Las Vegas,Vegas",
  "36.17497",
  "-115.13722",
  "P",
  "PPL",
  "us",
  "",
  "NV",
  "",
  "",
  "",
  "641903",
  "",
  "",
  "America/Los_Angeles",
  "2026-01-01",
]);

const addis = cityLine([
  "344979",
  "Addis Ababa",
  "Addis Ababa",
  "",
  "9.02497",
  "38.74689",
  "P",
  "PPLA",
  "ET",
  "",
  "AA",
  "",
  "",
  "",
  "2757729",
  "",
  "",
  "Africa/Addis_Ababa",
  "2026-01-01",
]);

const newYork = cityLine([
  "5128581",
  "New York",
  "New York",
  "New York City",
  "40.71427",
  "-74.00597",
  "P",
  "PPL",
  "US",
  "",
  "NY",
  "",
  "",
  "",
  "8175133",
  "",
  "",
  "America/New_York",
  "2026-01-01",
]);

const smallTown = cityLine([
  "9000001",
  "Test Town",
  "Test Town",
  "",
  "8.54",
  "39.27",
  "P",
  "PPL",
  "ET",
  "",
  "",
  "",
  "",
  "",
  "800",
  "",
  "",
  "Africa/Addis_Ababa",
  "2026-01-01",
]);

const springfieldUs = cityLine([
  "4409896",
  "Springfield",
  "Springfield",
  "",
  "37.21533",
  "-93.29824",
  "P",
  "PPL",
  "US",
  "",
  "MO",
  "",
  "",
  "",
  "167319",
  "",
  "",
  "America/Chicago",
  "2026-01-01",
]);

const springfieldGb = cityLine([
  "2637272",
  "Springfield",
  "Springfield",
  "",
  "51.45",
  "0.55",
  "P",
  "PPL",
  "GB",
  "",
  "",
  "",
  "",
  "",
  "12000",
  "",
  "",
  "Europe/London",
  "2026-01-01",
]);

const rectangle = "POLYGON((0 0,1 0,1 1,0 1,0 0))";
const islands = "MULTIPOLYGON(((0 0,1 0,1 1,0 1,0 0)),((2 2,3 2,3 3,2 3,2 2)))";
const bowtie = "POLYGON((0 0,1 1,0 1,1 0,0 0))";

const boundaries = [
  `US\tUnited States\t${islands}`,
  `ET\tEthiopia\t${rectangle}`,
  `GB\tUnited Kingdom\t${rectangle}`,
].join("\n");

const admin1 = ["US.NV\tNevada\tNevada\t1", "US.NY\tNew York\tNew York\t2", "US.MO\tMissouri\tMissouri\t3"].join(
  "\n"
);

const cities = [lasVegas, addis, newYork, smallTown, springfieldUs, springfieldGb].join("\n");

describe("geographic import pipeline", () => {
  it("validates coordinates, timezones, country codes, and polygons before SQL", () => {
    expect(normalizeBoundaryWkt(rectangle)).toMatch(/^MULTIPOLYGON/);
    expect(normalizeBoundaryWkt(islands)).toContain("((2 2,3 2,3 3,2 3,2 2))");
    expect(() => normalizeBoundaryWkt(bowtie)).toThrow(/crosses itself/);
    expect(() => normalizeBoundaryWkt("POLYGON((0 0,1 0,1 1,0 1))")).toThrow(/not closed/);

    const prepared = prepareGeoImport({
      citiesText: [
        cities,
        lasVegas.replace("Las Vegas", "Las Vegas Updated"),
        cityLine([
          "1",
          "Bad",
          "Bad",
          "",
          "95",
          "0",
          "P",
          "PPL",
          "US",
          "",
          "NV",
          "",
          "",
          "",
          "1",
          "",
          "",
          "America/Los_Angeles",
          "2026-01-01",
        ]),
        cityLine([
          "2",
          "Bad Zone",
          "Bad Zone",
          "",
          "0",
          "0",
          "P",
          "PPL",
          "US",
          "",
          "NV",
          "",
          "",
          "",
          "1",
          "",
          "",
          "America/Not_A_City",
          "2026-01-01",
        ]),
        "not-a-row",
      ].join("\n"),
      admin1Text: `${admin1}\nNOT-A-CODE\tNope\tNope\t9`,
      boundariesText: `${boundaries}\nZZ\tBroken\t${bowtie}`,
      sourceRevision: "fixture-2026-12-06",
    });

    expect(prepared.rejections.map((row) => row.source).sort()).toEqual([
      "admin1",
      "boundaries",
      "cities",
      "cities",
      "cities",
    ]);
    expect(prepared.places.find((place) => place.geonameId === 5506956)?.countryCode).toBe("US");
    expect(prepared.places.find((place) => place.geonameId === 5506956)?.name).toBe(
      "Las Vegas Updated"
    );
    expect(prepared.duplicateCityIds).toContain(5506956);
    expect(prepared.duplicateNames).toEqual([
      { name: "Springfield", countries: ["GB", "US"] },
    ]);
    expect(prepared.places.find((place) => place.geonameId === 344979)?.admin1Name).toBe("AA");
    expect(prepared.places.find((place) => place.geonameId === 9000001)?.admin1Code).toBeNull();
    expect(prepared.attribution).toMatch(/GeoNames/);
    expect(prepared.attribution).toMatch(/Natural Earth/);
    expect(() => buildGeoImportSql(prepared)).toThrow(/unexpected rejections/);
  });

  it("builds idempotent upserts and the same SQL on a repeated run", () => {
    const input = {
      citiesText: cities,
      admin1Text: admin1,
      boundariesText: boundaries,
      sourceRevision: "fixture-2026-12-06",
    };
    const first = prepareGeoImport(input);
    const second = prepareGeoImport(input);
    expect(first.rejections).toEqual([]);
    expect(first.places.map((place) => place.name).sort()).toEqual([
      "Addis Ababa",
      "Las Vegas",
      "New York",
      "Springfield",
      "Springfield",
      "Test Town",
    ]);
    const sql = buildGeoImportSql(first, 1);
    const again = buildGeoImportSql(second, 1);
    expect(again).toEqual(sql);
    expect(sql.join("\n")).not.toMatch(/DELETE/i);
    expect(sql.some((statement) => statement.includes("ON CONFLICT (geoname_id) DO UPDATE"))).toBe(
      true
    );
    expect(sql.some((statement) => statement.includes("IS DISTINCT FROM"))).toBe(true);
    expect(sql.filter((statement) => statement.includes("geo_places")).length).toBeGreaterThan(1);
    expect(sql[sql.length - 1]).toMatch(/pg_total_relation_size/);
    expect(first.estimatedBytes).toBeGreaterThan(0);
    const addisPlace = first.places.find((place) => place.geonameId === 344979);
    expect(verifiedPostGeographyFromPlace(addisPlace!)).toMatchObject({
      discoveryCountryCode: "ET",
      discoveryLabel: "Addis Ababa",
      discoveryTimezone: "Africa/Addis_Ababa",
      discoveryPool: "verified",
    });
  });

  it("rejects a self-crossing GeoJSON polygon and keeps a multipart country", () => {
    const prepared = prepareGeoImport({
      citiesText: addis,
      admin1Text: "",
      boundariesText: JSON.stringify({
        type: "FeatureCollection",
        features: [
          {
            type: "Feature",
            properties: { ISO_A2: "ET", NAME: "Ethiopia" },
            geometry: {
              type: "MultiPolygon",
              coordinates: [
                [[[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]]],
                [[[2, 2], [3, 2], [3, 3], [2, 3], [2, 2]]],
              ],
            },
          },
          {
            type: "Feature",
            properties: { ISO_A2: "XX", NAME: "Broken" },
            geometry: {
              type: "Polygon",
              coordinates: [
                [
                  [0, 0],
                  [1, 1],
                  [0, 1],
                  [1, 0],
                  [0, 0],
                ],
              ],
            },
          },
        ],
      }),
      sourceRevision: "fixture-2026-12-06",
    });
    expect(prepared.boundaries).toHaveLength(1);
    expect(prepared.boundaries[0]?.wkt.startsWith("MULTIPOLYGON")).toBe(true);
    expect(prepared.rejections).toHaveLength(1);
    expect(prepared.rejections[0]?.message).toMatch(/crosses itself/);
  });

  it("defaults to dry-run and refuses a production write without both confirmations", () => {
    expect(parseImportArgs(["--cities", "a", "--source-revision", "rev"]).execute).toBe(false);
    expect(() => assertImportMayWrite({ execute: false })).toThrow(/dry-run/);
    expect(() => assertImportMayWrite({ execute: true, databaseUrl: "" })).toThrow(/DATABASE_URL/);
    const production = `postgresql://postgres:secret@db.${PRODUCTION_PROJECT_REF}.supabase.co:5432/postgres?sslmode=verify-full`;
    expect(() =>
      assertImportMayWrite({ execute: true, databaseUrl: production })
    ).toThrow(/confirm-project/);
    expect(() =>
      assertImportMayWrite({
        execute: true,
        databaseUrl: production,
        confirmProject: PRODUCTION_PROJECT_REF,
      })
    ).toThrow(/authorize-production-import/);
    expect(() =>
      assertImportMayWrite({
        execute: true,
        databaseUrl: production,
        confirmProject: PRODUCTION_PROJECT_REF,
        authorizeProductionImport: true,
      })
    ).not.toThrow();
    expect(() =>
      assertImportMayWrite({
        execute: true,
        databaseUrl: "postgresql://10.0.0.8/geo",
      })
    ).toThrow(/authorize-nonlocal-import/);
    expect(() =>
      assertImportMayWrite({
        execute: true,
        databaseUrl: "postgresql://postgres:secret@db.otherproject.supabase.co:5432/postgres?sslmode=verify-full",
        confirmProject: PRODUCTION_PROJECT_REF,
        authorizeProductionImport: true,
      })
    ).toThrow(/unexpected database host/);
    expect(() =>
      assertImportMayWrite({
        execute: true,
        dockerContainer: "echotoo-geo-l51e",
      })
    ).not.toThrow();
    expect(() =>
      assertImportMayWrite({
        execute: true,
        databaseUrl: "postgresql://localhost/geo_test",
      })
    ).not.toThrow();
  });

  it("uses the English ISO code when Natural Earth marks a country as -99", () => {
    const prepared = prepareGeoImport({
      citiesText: addis,
      admin1Text: "",
      boundariesText: JSON.stringify({
        type: "FeatureCollection",
        features: [
          {
            type: "Feature",
            properties: { ISO_A2: "-99", ISO_A2_EH: "ET", NAME: "Ethiopia" },
            geometry: {
              type: "Polygon",
              coordinates: [
                [
                  [0, 0],
                  [1, 0],
                  [1, 1],
                  [0, 1],
                  [0, 0],
                ],
              ],
            },
          },
        ],
      }),
      sourceRevision: "fixture-2026-12-06",
    });
    expect(prepared.rejections).toEqual([]);
    expect(prepared.boundaries[0]?.isoA2).toBe("ET");
  });

  it("still rejects a small self-crossing ring and accepts a long simple ring", () => {
    expect(() => normalizeBoundaryWkt(bowtie)).toThrow(/crosses itself/);
    const edge = Array.from({ length: 40 }, (_, index) => `${index / 10} 0`);
    const back = Array.from({ length: 40 }, (_, index) => `${(39 - index) / 10} 1`);
    const ring = `POLYGON((${[...edge, ...back, "0 0"].join(",")}))`;
    expect(normalizeBoundaryWkt(ring)).toMatch(/^MULTIPOLYGON/);
  });

  it("merges a shared country code instead of replacing the larger polygon", () => {
    const mainland = "POLYGON((0 0,3 0,3 3,0 3,0 0))";
    const island = "POLYGON((10 10,11 10,11 11,10 11,10 10))";
    const prepared = prepareGeoImport({
      citiesText: addis,
      admin1Text: "",
      boundariesText: [`ET\tEthiopia\t${mainland}`, `ET\tClipperton\t${island}`].join("\n"),
      sourceRevision: "fixture-2026-12-06",
    });
    expect(prepared.rejections).toEqual([]);
    expect(prepared.boundaries).toHaveLength(1);
    expect(prepared.boundaries[0]?.name).toBe("Ethiopia");
    expect(prepared.boundaries[0]?.wkt).toContain("0 0,3 0,3 3,0 3,0 0");
    expect(prepared.boundaries[0]?.wkt).toContain("10 10,11 10,11 11,10 11,10 10");
    expect(prepared.duplicateBoundaryIsos).toEqual(["ET"]);
  });

  it("rejects an unknown flag instead of treating it as a write", () => {
    expect(() => parseImportArgs(["--apply"])).toThrow(GeoImportRowError);
  });

  it("accepts a reviewed boundary exclusion only for its revision and reason", () => {
    const feature = {
      type: "Feature",
      properties: {
        ISO_A2: "-99",
        ISO_A2_EH: "-99",
        ADM0_A3: "SOL",
        NAME: "Somaliland",
      },
      geometry: {
        type: "Polygon",
        coordinates: [
          [
            [0, 0],
            [1, 0],
            [1, 1],
            [0, 1],
            [0, 0],
          ],
        ],
      },
    };
    const boundariesText = JSON.stringify({
      type: "FeatureCollection",
      features: [feature],
    });
    const reviewed = prepareGeoImport({
      citiesText: "",
      admin1Text: "",
      boundariesText,
      sourceRevision: REVIEWED_BOUNDARY_SOURCE_REVISION,
    });
    expect(reviewed.boundaries).toEqual([]);
    expect(classifyGeoImportRejections(reviewed).expectedExclusions).toEqual([
      {
        source: "boundaries",
        line: 1,
        message: REVIEWED_BOUNDARY_EXCLUSION_REASON,
        featureId: "SOL",
        featureName: "Somaliland",
      },
    ]);
    expect(classifyGeoImportRejections(reviewed).unexpectedRejections).toEqual([]);
    expect(buildGeoImportSql(reviewed).join("\n")).not.toContain("Somaliland");

    const otherRevision = prepareGeoImport({
      citiesText: "",
      admin1Text: "",
      boundariesText,
      sourceRevision: "geonames-other",
    });
    expect(classifyGeoImportRejections(otherRevision).unexpectedRejections).toHaveLength(1);
    expect(() => buildGeoImportSql(otherRevision)).toThrow(/unexpected rejections/);

    const renamed = prepareGeoImport({
      citiesText: "",
      admin1Text: "",
      boundariesText: JSON.stringify({
        type: "FeatureCollection",
        features: [
          {
            ...feature,
            properties: { ...feature.properties, NAME: "Somaliland Observed" },
          },
        ],
      }),
      sourceRevision: REVIEWED_BOUNDARY_SOURCE_REVISION,
    });
    expect(classifyGeoImportRejections(renamed).expectedExclusions).toEqual([]);
    expect(() => buildGeoImportSql(renamed)).toThrow(/unexpected rejections/);
  });

  it("blocks an unexpected boundary and a city timezone rejection", () => {
    const unexpectedBoundary = prepareGeoImport({
      citiesText: "",
      admin1Text: "",
      boundariesText: JSON.stringify({
        type: "FeatureCollection",
        features: [
          {
            type: "Feature",
            properties: { ISO_A2: "-99", ISO_A2_EH: "-99", ADM0_A3: "XXX", NAME: "Unreviewed" },
            geometry: {
              type: "Polygon",
              coordinates: [
                [
                  [0, 0],
                  [1, 0],
                  [1, 1],
                  [0, 1],
                  [0, 0],
                ],
              ],
            },
          },
        ],
      }),
      sourceRevision: REVIEWED_BOUNDARY_SOURCE_REVISION,
    });
    expect(classifyGeoImportRejections(unexpectedBoundary).unexpectedRejections[0]?.featureId).toBe(
      "XXX"
    );
    expect(() => buildGeoImportSql(unexpectedBoundary)).toThrow(/unexpected rejections/);

    const badTimezone = prepareGeoImport({
      citiesText: cityLine([
        "344979",
        "Addis Ababa",
        "Addis Ababa",
        "",
        "9.02497",
        "38.74689",
        "P",
        "PPLA",
        "ET",
        "",
        "AA",
        "",
        "",
        "",
        "1",
        "",
        "",
        "America/Not_A_City",
        "2026-01-01",
      ]),
      admin1Text: "",
      boundariesText: "",
      sourceRevision: REVIEWED_BOUNDARY_SOURCE_REVISION,
    });
    expect(classifyGeoImportRejections(badTimezone).unexpectedRejections[0]?.source).toBe("cities");
    expect(classifyGeoImportRejections(badTimezone).unexpectedRejections[0]?.message).toMatch(
      /timezone/
    );
    expect(() => buildGeoImportSql(badTimezone)).toThrow(/unexpected rejections/);
  });

  it("accepts the direct host and the confirmed session pooler only", () => {
    const direct = `postgresql://postgres:secret@db.${PRODUCTION_PROJECT_REF}.supabase.co:5432/postgres?sslmode=verify-full`;
    const pooler = `postgresql://${PRODUCTION_POOLER_USER}:secret@${PRODUCTION_SESSION_POOLER_HOST}:5432/postgres?sslmode=verify-full`;
    expect(describeProductionDatabaseUrl(direct).mode).toBe("direct");
    expect(describeProductionDatabaseUrl(pooler)).toMatchObject({
      mode: "session-pooler",
      host: PRODUCTION_SESSION_POOLER_HOST,
      port: 5432,
      user: PRODUCTION_POOLER_USER,
      database: "postgres",
      sslmode: "verify-full",
    });
    const authorized = {
      execute: true,
      confirmProject: PRODUCTION_PROJECT_REF,
      authorizeProductionImport: true,
    };
    expect(() => assertImportMayWrite({ ...authorized, databaseUrl: direct })).not.toThrow();
    expect(() => assertImportMayWrite({ ...authorized, databaseUrl: pooler })).not.toThrow();
    expect(() => assertImportMayWrite({ execute: true, databaseUrl: pooler })).toThrow(
      /confirm-project/
    );
    expect(() =>
      assertImportMayWrite({
        execute: true,
        databaseUrl: pooler,
        confirmProject: PRODUCTION_PROJECT_REF,
      })
    ).toThrow(/authorize-production-import/);
    expect(() =>
      describeProductionDatabaseUrl(
        `postgresql://postgres.other-project:secret@${PRODUCTION_SESSION_POOLER_HOST}:5432/postgres?sslmode=verify-full`
      )
    ).toThrow(/postgres\.otfbgcvxevwtybfltvuf/);
    expect(() =>
      describeProductionDatabaseUrl(
        `postgresql://${PRODUCTION_POOLER_USER}:secret@aws-0-eu-central-1.pooler.supabase.com:5432/postgres?sslmode=verify-full`
      )
    ).toThrow(/unexpected session pooler host/);
    expect(() =>
      describeProductionDatabaseUrl(
        `postgresql://${PRODUCTION_POOLER_USER}:secret@${PRODUCTION_SESSION_POOLER_HOST}:6543/postgres?sslmode=verify-full`
      )
    ).toThrow(/transaction pooler port 6543/);
    expect(() =>
      describeProductionDatabaseUrl(
        `postgresql://${PRODUCTION_POOLER_USER}:secret@${PRODUCTION_SESSION_POOLER_HOST}:5432/postgres?sslmode=require`
      )
    ).toThrow(/verify-full/);
    expect(() =>
      assertImportMayWrite({
        ...authorized,
        databaseUrl: `postgresql://${PRODUCTION_POOLER_USER}:secret@${PRODUCTION_SESSION_POOLER_HOST}:6543/postgres?sslmode=verify-full`,
      })
    ).toThrow(/transaction pooler port 6543/);
  });

  it("decodes a pooler password and keeps the project username", () => {
    const password = "p@ss/word!";
    const encoded = encodeURIComponent(password).replace(/!/g, "%21");
    const url = `postgresql://${PRODUCTION_POOLER_USER}:${encoded}@${PRODUCTION_SESSION_POOLER_HOST}:5432/postgres?sslmode=verify-full`;
    expect(new URL(url).password).toBe(encoded);
    expect(new URL(url).password).not.toBe(password);
    expect(databasePassword(url)).toBe(password);
    const target = describeProductionDatabaseUrl(url);
    expect(target.user).toBe(PRODUCTION_POOLER_USER);
    const env = productionPsqlEnvironment({ ...target, password: databasePassword(url) });
    expect(env.PGUSER).toBe("postgres.otfbgcvxevwtybfltvuf");
    expect(env.PGUSER).not.toBe("postgres");
    expect(env.PGPASSWORD).toBe(password);
    expect(env.PGHOST).toBe(PRODUCTION_SESSION_POOLER_HOST);
    expect(env.PGSSLMODE).toBe("verify-full");
    expect(env.PGSSLROOTCERT).toBe("/supabase-ca.crt");
    expect(JSON.stringify(env)).not.toContain(encoded);
    const inherited = withProductionPsqlEnvironment(
      { pguser: "postgres", PGUSER: "postgres", PGPASSWORD: "stale-secret" },
      { ...target, password }
    );
    expect(inherited.PGUSER).toBe(PRODUCTION_POOLER_USER);
    expect(inherited.pguser).toBeUndefined();
    expect(inherited.PGPASSWORD).toBe(password);
    expect(inherited.PGPASSWORD).not.toBe("stale-secret");
    const psqlArgs = productionImagePsqlArgs(inherited.PGUSER ?? "");
    expect(psqlArgs).toEqual(["-U", PRODUCTION_POOLER_USER, "-v", "ON_ERROR_STOP=1", "-f", "/import.sql"]);
    expect(psqlArgs).not.toContain("-");
  });

  it("reports a psql process that exits before reading its SQL", async () => {
    const fatal = 'psql: error: connection failed: FATAL: password authentication failed for user "postgres"';
    const uncaught: unknown[] = [];
    const onUncaught = (error: unknown) => {
      uncaught.push(error);
    };
    process.on("uncaughtException", onUncaught);
    try {
      await expect(
        runProcess(
          process.execPath,
          ["-e", `process.stderr.write(${JSON.stringify(fatal + "\n")}); process.exit(2);`],
          "SELECT 1;\n".repeat(100_000),
          "docker psql"
        )
      ).rejects.toThrow(/docker psql exited 2:.*password authentication failed/);
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(uncaught).toEqual([]);
    } finally {
      process.off("uncaughtException", onUncaught);
    }
  });

  it("redacts a database password", () => {
    const password = "s3cret-value";
    const url = `postgresql://postgres.${PRODUCTION_PROJECT_REF}:${password}@${PRODUCTION_SESSION_POOLER_HOST}:5432/postgres?sslmode=verify-full`;
    const redacted = redactDatabaseUrl(url);
    expect(redacted).not.toContain(password);
    expect(redacted).toContain(":***@");
    expect(redacted).toContain(PRODUCTION_SESSION_POOLER_HOST);
  });

  it("refuses a blanket rejection override for a confirmed production write", () => {
    expect(parseImportArgs(["--allow-rejections"]).allowRejections).toBe(true);
    const production = `postgresql://postgres:secret@db.${PRODUCTION_PROJECT_REF}.supabase.co:5432/postgres?sslmode=verify-full`;
    expect(() =>
      assertImportMayWrite({
        execute: true,
        databaseUrl: production,
        confirmProject: PRODUCTION_PROJECT_REF,
        authorizeProductionImport: true,
        allowRejections: true,
      })
    ).toThrow(/blanket --allow-rejections/);
    expect(() =>
      assertProductionImportSources({
        execute: true,
        authorizeProductionImport: true,
        databaseUrl: production,
        sourceRevision: "geonames-other",
        citiesSha256: REVIEWED_SOURCE_SHA256.cities,
        admin1Sha256: REVIEWED_SOURCE_SHA256.admin1,
        boundariesSha256: REVIEWED_SOURCE_SHA256.boundaries,
      })
    ).toThrow(/reviewed source revision/);
    expect(() =>
      assertProductionImportSources({
        execute: true,
        authorizeProductionImport: true,
        databaseUrl: production,
        sourceRevision: REVIEWED_BOUNDARY_SOURCE_REVISION,
        citiesSha256: REVIEWED_SOURCE_SHA256.cities,
        admin1Sha256: REVIEWED_SOURCE_SHA256.admin1,
        boundariesSha256: REVIEWED_SOURCE_SHA256.boundaries,
      })
    ).not.toThrow();
  });
});
