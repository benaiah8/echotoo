/**
 * Runs the real publishPreparedContent function against the disposable lab.
 * Skipped unless ECHOTOO_LAB=echotoo-l71 and that container is running.
 * It does not talk to production.
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const LAB = process.env.ECHOTOO_LAB ?? "";
const enabled = LAB === "echotoo-l71";

vi.mock("./featureFlags", async () => {
  const actual = await vi.importActual<typeof import("./featureFlags")>("./featureFlags");
  return {
    ...actual,
    GEOGRAPHIC_PRIVATE_CLIENT_ENABLED: true,
  };
});

const AUTHOR = "a1111111-1111-1111-1111-111111111111";
const POST_ID = "c2000000-0000-0000-0000-000000000010";
const calls: string[] = [];

function psqlFile(sql: string): string {
  const dir = mkdtempSync(join(tmpdir(), "echotoo-l71-"));
  const file = join(dir, "stmt.sql");
  writeFileSync(file, sql, "utf8");
  execFileSync("docker", ["cp", file, `${LAB}:/tmp/stmt.sql`], { stdio: "pipe" });
  return execFileSync(
    "docker",
    ["exec", LAB, "psql", "-U", "postgres", "-v", "ON_ERROR_STOP=1", "-t", "-A", "-f", "/tmp/stmt.sql"],
    { encoding: "utf8" }
  );
}

function labSql(sql: string): string {
  const lines = psqlFile(sql)
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    const line = lines[index];
    if (
      line.startsWith("[") ||
      line.startsWith("{") ||
      /^[0-9a-f-]+$/i.test(line) ||
      line === "f" ||
      line === "t" ||
      line === "draft" ||
      line === "published"
    ) {
      return line;
    }
  }
  return lines.length ? lines[lines.length - 1] : "";
}

function labRpc(name: string, args: Record<string, unknown>) {
  calls.push(name);
  const payload = JSON.stringify(args.p_payload ?? null);
  const wall = args.p_wall_clock == null ? "NULL" : `'${JSON.stringify(args.p_wall_clock)}'::jsonb`;
  const instants = Array.isArray(args.p_client_instants)
    ? `ARRAY[${args.p_client_instants.map((value) => `'${String(value)}'::timestamptz`).join(",")}]`
    : "NULL";
  let invocation = "";
  if (name === "owner_prepare_content_draft") {
    invocation = `public.owner_prepare_content_draft('${args.p_post_id}'::uuid, $payload$${payload}$payload$::jsonb)`;
  } else if (name === "set_post_discovery_place") {
    invocation = `public.set_post_discovery_place('${args.p_post_id}'::uuid, ${Number(args.p_place_id)}, ${wall}, ${instants})`;
  } else if (name === "publish_draft_with_its_place") {
    invocation = `public.publish_draft_with_its_place('${args.p_post_id}'::uuid)`;
  } else {
    return Promise.resolve({ data: null, error: { message: `unexpected rpc ${name}` } });
  }
  try {
    const raw = labSql(`
      SELECT set_config('request.jwt.claim.sub', '${AUTHOR}', false);
      SELECT set_config('request.jwt.claim.role', 'authenticated', false);
      SET ROLE authenticated;
      SELECT coalesce(json_agg(row_to_json(t)), '[]'::json) FROM ${invocation} t;
    `);
    return Promise.resolve({ data: JSON.parse(raw), error: null });
  } catch (error) {
    const message = error instanceof Error ? error.message : "lab rpc failed";
    const detail = message.split("\n").find((line) => line.includes("ERROR:")) ?? message;
    return Promise.resolve({ data: null, error: { message: detail.replace(/^ERROR:\s*/, "") } });
  }
}

vi.mock("./supabaseClient", () => ({
  supabase: {
    rpc: (name: string, args: Record<string, unknown>) => labRpc(name, args),
  },
}));

import { publishPreparedContent, type ContentPlaceSelection } from "./contentLocation";

const lasVegas: ContentPlaceSelection = {
  geonameId: 5506956,
  name: "Las Vegas",
  admin1Name: "Nevada",
  countryCode: "US",
  countryName: "United States",
  timeZone: "America/Los_Angeles",
};

function notificationCount(): number {
  return Number(labSql(`
    SELECT count(*) FROM public.notifications
    WHERE entity_id = '${POST_ID}' AND type = 'post';
  `));
}

describe.skipIf(!enabled)("client publishing against the isolated lab", () => {
  beforeAll(() => {
    if (!enabled) return;
    execFileSync("docker", [
      "cp",
      "supabase/fixtures/schema-snapshot/41_l71_notification_seed.sql",
      `${LAB}:/tmp/41.sql`,
    ], { stdio: "pipe" });
    execFileSync("docker", [
      "exec", LAB, "psql", "-U", "postgres", "-v", "ON_ERROR_STOP=1", "-f", "/tmp/41.sql",
    ], { stdio: "pipe" });
  });

  afterAll(() => {
    if (!enabled) return;
    labSql(`
      CREATE OR REPLACE FUNCTION public.discovery_international_publishing_enabled()
      RETURNS boolean LANGUAGE sql IMMUTABLE AS $$ SELECT false $$;
      CREATE OR REPLACE FUNCTION public.discovery_international_release_enabled()
      RETURNS boolean LANGUAGE sql IMMUTABLE AS $$ SELECT false $$;
    `);
  });

  it("publishes one remote normal post and notifies the opted-in follower once", async () => {
    calls.length = 0;
    await expect(publishPreparedContent({
      postId: POST_ID,
      payload: { type: "experience", caption: "vegas note", visibility: "public", selected_dates: ["ignore-me"] },
      place: lasVegas,
      selectedDatesIso: [],
    })).rejects.toThrow("Publishing did not finish");
    expect(calls).toEqual([
      "owner_prepare_content_draft",
      "set_post_discovery_place",
      "publish_draft_with_its_place",
    ]);
    expect(notificationCount()).toBe(0);
    expect(labSql(`SELECT status FROM public.posts WHERE id = '${POST_ID}'`)).toBe("draft");

    labSql(`
      CREATE OR REPLACE FUNCTION public.discovery_international_publishing_enabled()
      RETURNS boolean LANGUAGE sql IMMUTABLE AS $$ SELECT true $$;
    `);
    calls.length = 0;
    const published = await publishPreparedContent({
      postId: POST_ID,
      payload: { type: "experience", caption: "vegas note", visibility: "public" },
      place: lasVegas,
      selectedDatesIso: [],
    });
    expect(published.created).toBe(true);
    expect(published.post.discovery_timezone).toBe("America/Los_Angeles");
    expect(calls).toEqual([
      "owner_prepare_content_draft",
      "set_post_discovery_place",
      "publish_draft_with_its_place",
    ]);
    expect(notificationCount()).toBe(1);
    expect(labSql(`
      SELECT user_id::text FROM public.notifications
      WHERE entity_id = '${POST_ID}' AND type = 'post';
    `)).toBe("a4444444-4444-4444-4444-444444444444");
    labSql(`
      SELECT public.create_post_follower_notifications(
        '${POST_ID}'::uuid, 'experience', '${AUTHOR}'::uuid
      );
    `);
    expect(notificationCount()).toBe(1);
    expect(labSql(`
      SELECT count(*) FROM public.notifications
      WHERE entity_id = '${POST_ID}' AND user_id = 'a5555555-5555-5555-5555-555555555555';
    `)).toBe("0");

    calls.length = 0;
    const replay = await publishPreparedContent({
      postId: POST_ID,
      payload: { type: "experience", caption: "vegas note", visibility: "public" },
      place: lasVegas,
      selectedDatesIso: [],
    });
    expect(replay.created).toBe(false);
    expect(calls).toEqual(["owner_prepare_content_draft"]);
    expect(notificationCount()).toBe(1);

    labSql(`
      SELECT public.create_post_follower_notifications(
        '${POST_ID}'::uuid, 'experience', '${AUTHOR}'::uuid
      );
    `);
    expect(notificationCount()).toBe(1);
    expect(labSql(`SELECT count(*) FROM public.posts WHERE id = '${POST_ID}'`)).toBe("1");
  });

  it("leaves both international gates false", () => {
    labSql(`
      CREATE OR REPLACE FUNCTION public.discovery_international_publishing_enabled()
      RETURNS boolean LANGUAGE sql IMMUTABLE AS $$ SELECT false $$;
      CREATE OR REPLACE FUNCTION public.discovery_international_release_enabled()
      RETURNS boolean LANGUAGE sql IMMUTABLE AS $$ SELECT false $$;
    `);
    expect(labSql(`SELECT public.discovery_international_publishing_enabled()`)).toBe("f");
    expect(labSql(`SELECT public.discovery_international_release_enabled()`)).toBe("f");
  });
});
