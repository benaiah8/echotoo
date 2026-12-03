/**
 * Source-unavailable Group cards in Yours — hide source chrome, keep footprint.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(process.cwd(), "src");

function read(rel: string): string {
  return readFileSync(join(root, rel), "utf8");
}

describe("Groups source-unavailable Yours card", () => {
  it("deck skips unavailable source chrome before See post", () => {
    const body = read("pages/people/GroupUpDeckBody.tsx");
    expect(body).toContain("source_unavailable");
    expect(body).toContain("if (row.source_unavailable) return { label: null, kind: null }");
    expect(body).toContain("canOpenGroupSourcePost");
  });

  it("deck body skips published media fetch for unavailable source", () => {
    const body = read("pages/people/GroupUpDeckBody.tsx");
    expect(body).toContain("source_unavailable");
    expect(body).toContain("canOpenGroupSourcePost");
    const seeAt = body.indexOf("const handleSeePostFor");
    const see = body.slice(seeAt, seeAt + 1600);
    expect(see.indexOf("canOpenGroupSourcePost")).toBeGreaterThan(-1);
    expect(see.indexOf("ensurePublishedMediaCacheForDetailHandoff")).toBeGreaterThan(
      see.indexOf("canOpenGroupSourcePost")
    );
    expect(body).toContain("handleOpenGroup");
    expect(body).toContain("messagesConversationPath(current.conversation_id)");
  });

  it("canOpenGroupSourcePost blocks source_unavailable", () => {
    const open = read("lib/people/groupSourcePostOpen.ts");
    expect(open).toContain("source_unavailable");
    expect(open).toContain("if (row.source_unavailable === true) return false");
  });

  it("live Group card does not reserve the retired portrait chrome", () => {
    const card = read("components/people/PeopleGroupUpFeedCard.tsx");
    expect(card).toContain('data-people-group-up-feed-card="true"');
    expect(card).not.toContain("PEOPLE_MINE_SOURCE_CHROME_H_PX");
    expect(card).not.toContain("data-people-duo-source-reserve");
  });
});
