import { describe, expect, it, vi, beforeEach } from "vitest";
import {
  closePeopleCommentComposer,
  ensurePeopleCommentComposerClientMessageId,
  getPeopleCommentComposerState,
  openPeopleCommentComposer,
} from "./peopleCommentComposerStore";
import {
  commentComposerPlaceholderRecipientLabel,
  peopleCommentComposerPlaceholder,
  sendPeopleContextComment,
} from "./peopleCommentComposerSend";

const sendDuoComment = vi.fn();

vi.mock("../../api/services/messaging", () => ({
  createClientMessageId: () => "client-msg-test-id",
  sendDuoComment: (...args: unknown[]) => sendDuoComment(...args),
  isDmStrangerLimitError: () => false,
}));

describe("peopleCommentComposerStore", () => {
  beforeEach(() => {
    closePeopleCommentComposer();
  });

  it("opens and closes with context", () => {
    openPeopleCommentComposer({
      surface: "discover",
      opportunityId: "opp-1",
      sourcePostId: "post-1",
      recipientUserId: "user-1",
      displayName: "Alex",
      identitySource: { user_id: "user-1" },
      caption: "Caption",
      scheduleLabel: "Today",
      scheduleLabelKind: "today",
      sourceType: "hangout",
      expressedByMe: false,
    });
    expect(getPeopleCommentComposerState().open).toBe(true);
    expect(getPeopleCommentComposerState().context?.opportunityId).toBe("opp-1");
    closePeopleCommentComposer();
    expect(getPeopleCommentComposerState().open).toBe(false);
    expect(getPeopleCommentComposerState().context).toBeNull();
  });

  it("rejects open without recipient or post id", () => {
    openPeopleCommentComposer({
      surface: "duo",
      opportunityId: "opp-1",
      sourcePostId: "",
      recipientUserId: "user-1",
      displayName: "Alex",
      identitySource: {},
      caption: null,
      scheduleLabel: null,
      scheduleLabelKind: null,
      sourceType: null,
      expressedByMe: false,
    });
    expect(getPeopleCommentComposerState().open).toBe(false);
  });

  it("keeps sticky client message id within one open session", () => {
    openPeopleCommentComposer({
      surface: "discover",
      opportunityId: "opp-1",
      sourcePostId: "post-1",
      recipientUserId: "user-1",
      displayName: "Alex",
      identitySource: {},
      caption: null,
      scheduleLabel: null,
      scheduleLabelKind: null,
      sourceType: "hangout",
      expressedByMe: false,
    });
    const a = ensurePeopleCommentComposerClientMessageId(() => "id-a");
    const b = ensurePeopleCommentComposerClientMessageId(() => "id-b");
    expect(a).toBe("id-a");
    expect(b).toBe("id-a");
  });
});

describe("peopleCommentComposerPlaceholder", () => {
  it("personalizes with permitted display name", () => {
    expect(peopleCommentComposerPlaceholder("Jordan Lee")).toBe(
      "Say hi to Jordan Lee…"
    );
  });

  it("falls back when name is missing or anonymous", () => {
    expect(peopleCommentComposerPlaceholder("")).toBe("Say hi…");
    expect(peopleCommentComposerPlaceholder("Someone")).toBe("Say hi…");
    expect(peopleCommentComposerPlaceholder(null)).toBe("Say hi…");
  });

  it("shortens long names for placeholder without changing stored value", () => {
    const long = "Alexandrina Constantinescu-Montgomery";
    const label = commentComposerPlaceholderRecipientLabel(long);
    expect(label).toBe("Alexandrina");
    expect(peopleCommentComposerPlaceholder(long)).toBe(
      "Say hi to Alexandrina…"
    );
  });

  it("uses ellipsis when a single token exceeds max label length", () => {
    const single = "A".repeat(30);
    expect(commentComposerPlaceholderRecipientLabel(single)).toBe(
      `${"A".repeat(21)}…`
    );
  });
});

function duoMessage(body = "Hello there") {
  return {
    id: "m1",
    conversation_id: "conv-1",
    sender_user_id: "viewer-1",
    body,
    client_message_id: "sticky-1",
    created_at: "2026-11-26T00:00:00.000Z",
    message_kind: "shared_post",
    reference_type: "post",
    reference_id: "post-1",
    reference_snapshot: { v: 1, post_type: "hangout", origin: "duo" },
  };
}

describe("sendPeopleContextComment", () => {
  beforeEach(() => {
    sendDuoComment.mockReset();
  });

  it("sends a public or private Duo comment through send_duo_comment", async () => {
    sendDuoComment.mockResolvedValue({
      data: {
        message: duoMessage(),
        created: true,
        conversationCreated: true,
      },
      error: null,
    });

    const result = await sendPeopleContextComment({
      recipientUserId: "user-1",
      sourcePostId: "post-1",
      note: "Hello there",
      clientMessageId: "sticky-1",
      recipientLabel: "Alex",
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.conversationId).toBe("conv-1");
      expect(result.created).toBe(true);
      expect(result.conversationCreated).toBe(true);
      expect(result.body).toBe("Hello there");
    }
    expect(sendDuoComment).toHaveBeenCalledWith(
      "user-1",
      "post-1",
      "Hello there",
      "sticky-1"
    );
    expect(sendDuoComment).toHaveBeenCalledTimes(1);
  });

  it("maps a duplicate Duo comment without sending again", async () => {
    sendDuoComment.mockResolvedValue({
      data: null,
      error: { message: "DUO_COMMENT_ALREADY_SENT" },
    });

    const result = await sendPeopleContextComment({
      recipientUserId: "user-1",
      sourcePostId: "post-1",
      note: "Hello there",
      clientMessageId: "sticky-1",
      recipientLabel: "Alex",
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.userMessage).toBe(
        "You've already commented on this opportunity."
      );
    }
    expect(sendDuoComment).toHaveBeenCalledTimes(1);
  });

  it("does not fall back to an ordinary share when the opportunity is unavailable", async () => {
    sendDuoComment.mockResolvedValue({
      data: null,
      error: { message: "DUO_COMMENT_NOT_AVAILABLE" },
    });

    const result = await sendPeopleContextComment({
      recipientUserId: "user-1",
      sourcePostId: "post-1",
      note: "Hello there",
      clientMessageId: "sticky-1",
      recipientLabel: "Alex",
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.userMessage).toBe(
        "This opportunity isn't available to comment on."
      );
    }
    expect(sendDuoComment).toHaveBeenCalledTimes(1);
  });

  it("keeps ordinary messaging denied when the RPC refuses access", async () => {
    sendDuoComment.mockResolvedValue({
      data: null,
      error: { message: "DM_DIRECT_ACCESS_DENIED" },
    });

    const result = await sendPeopleContextComment({
      recipientUserId: "user-1",
      sourcePostId: "post-1",
      note: "Hello there",
      clientMessageId: "sticky-1",
      recipientLabel: "Alex",
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.userMessage).toBe("Messaging is unavailable.");
    }
    expect(sendDuoComment).toHaveBeenCalledTimes(1);
  });

  it("reports a missing RPC without calling the ordinary share path", async () => {
    sendDuoComment.mockResolvedValue({
      data: null,
      error: {
        message: "Could not find the function public.send_duo_comment",
      },
    });

    const result = await sendPeopleContextComment({
      recipientUserId: "user-1",
      sourcePostId: "post-1",
      note: "Hello there",
      clientMessageId: "sticky-1",
      recipientLabel: "Alex",
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.userMessage).toBe("Couldn't share to Alex");
    }
    expect(sendDuoComment).toHaveBeenCalledTimes(1);
  });

  it("retries with the same client message id", async () => {
    sendDuoComment
      .mockResolvedValueOnce({
        data: null,
        error: { message: "network" },
      })
      .mockResolvedValueOnce({
        data: {
          message: duoMessage(),
          created: false,
          conversationCreated: false,
        },
        error: null,
      });

    const input = {
      recipientUserId: "user-1",
      sourcePostId: "post-1",
      note: "Hello there",
      clientMessageId: "sticky-1",
      recipientLabel: "Alex",
    };
    const first = await sendPeopleContextComment(input);
    const second = await sendPeopleContextComment(input);

    expect(first.ok).toBe(false);
    expect(second.ok).toBe(true);
    if (second.ok) {
      expect(second.created).toBe(false);
      expect(second.conversationCreated).toBe(false);
    }
    expect(sendDuoComment).toHaveBeenNthCalledWith(
      1,
      "user-1",
      "post-1",
      "Hello there",
      "sticky-1"
    );
    expect(sendDuoComment).toHaveBeenNthCalledWith(
      2,
      "user-1",
      "post-1",
      "Hello there",
      "sticky-1"
    );
  });

  it("rejects empty note", async () => {
    const result = await sendPeopleContextComment({
      recipientUserId: "user-1",
      sourcePostId: "post-1",
      note: "   ",
      clientMessageId: "sticky-1",
      recipientLabel: "Alex",
    });
    expect(result.ok).toBe(false);
    expect(sendDuoComment).not.toHaveBeenCalled();
  });
});
