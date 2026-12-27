/**
 * Phase 5B — inactive tab fetch and presentation contracts.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

function read(rel: string): string {
  return readFileSync(join(process.cwd(), "src", rel), "utf8");
}

describe("Phase 5B inactive tab efficiency (source)", () => {
  const combined = read("hooks/useCombinedDiscoverCandidates.ts");
  const body = read("pages/people/PeopleDiscoverCombinedBody.tsx");
  const inbox = read("pages/messages/MessagesInboxPage.tsx");
  const badge = read("lib/refreshRequestsAttentionBadge.ts");
  const app = read("App.tsx");

  it("gates Combined page-0 on People visibility and stale generation", () => {
    expect(combined).toContain("if (!peopleActive || !followBrowsingRef.current)");
    expect(combined).toContain(
      "if (!peopleActive && (loadedIdentityRef.current !== identity || !hasLoadedRef.current))"
    );
    expect(combined).toContain('reason: "people_inactive"');
    expect(combined).toContain("peopleActiveRef.current === true");
    expect(combined).toContain("isStillCurrent:");
    expect(combined).toContain("loadedIdentityRef");
    expect(combined).toContain("if (!peopleActiveRef.current) return");
  });

  it("holds Combined card presentation while hidden", () => {
    expect(body).toContain('data-people-combined-presentation={visible ? "live" : "held"}');
    expect(body).toContain("columnMountedRef");
    expect(body).toContain("{showRetainedColumn ? (");
    expect(body).not.toContain("{visible ? (");
    expect(body).toContain("if (!visibleRef.current) return;");
    expect(body).toContain("if (!visible || !rpcMode || !rpc) return;");
  });

  it("defers inbox and request-list hydration until Messages is opened", () => {
    expect(inbox).toContain("messagesListsOpened");
    expect(inbox).toContain("enabled: Boolean(viewerUserId) && messagesListsOpened");
    expect(inbox).toContain("if (!messagesListsOpenedRef.current)");
    expect(inbox).toContain("if (!isMessagesVisibleRef.current) return;");
    expect(inbox).toContain("refreshRequestsAttentionBadge");
  });

  it("keeps unread, activity, and request-attention badges off the list render", () => {
    expect(app).toContain("<MessagesUnreadRealtimeMount />");
    expect(app).toContain("<MessagesActivitiesAttentionMount />");
    expect(badge).toContain("setRequestsAttention");
    expect(badge).not.toContain("setRows");
    expect(badge).not.toContain("setGroups");
    expect(inbox).toContain("if (!messagesListsOpened || !isMessagesVisible) return;");
  });
});