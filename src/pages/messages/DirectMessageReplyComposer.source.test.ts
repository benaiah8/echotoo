/**
 * M3.3 — shared DM/group reply composer contracts in DirectMessagePage.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

function read(path: string): string {
  return readFileSync(join(process.cwd(), path), "utf8");
}

describe("DirectMessagePage reply composer (M3.3)", () => {
  const src = read("src/pages/messages/DirectMessagePage.tsx");
  const messaging = read("src/api/services/messaging.ts");
  const gate = read("src/lib/messages/messageReply.ts");

  it("keeps one replyTarget for DM and group and clears on conversation switch", () => {
    expect(src).toContain("useState<ComposerReplyTarget | null>");
    expect(src).toContain("setReplyTarget(null)");
    expect(src).toContain("beginReplyToMessage");
    expect(src).toContain("clearReplyTarget");
    // Conversation open effect clears reply with other composer resets.
    const openStart = src.indexOf("// Resolve conversation kind + messages");
    const openSlice = src.slice(openStart, openStart + 2500);
    expect(openSlice).toContain("setReplyTarget(null)");
  });

  it("shows reply preview with sender, excerpt/labels, and cancel control", () => {
    expect(src).toContain("DmComposerReplyPreview");
    expect(src).toContain("showSender={isGroup}");
    expect(src).toContain("onCancel={clearReplyTarget}");
    const preview = read("src/components/messages/DmComposerReplyPreview.tsx");
    expect(preview).toContain("data-dm-reply-preview");
    expect(preview).toContain("replyPreviewSecondaryLine(target)");
    expect(preview).toContain('aria-label="Cancel reply"');
    expect(preview).toContain("target.senderLabel");
    expect(preview).not.toContain("w-[3px]");
    expect(preview).not.toContain("from-amber-400/90");
  });

  it("preserves M2 Enter-as-newline (no keyboard send)", () => {
    expect(src).toContain("Never send from the keyboard — Send button only");
    expect(src).toContain('enterKeyHint="enter"');
  });

  it("clears reply only after successful send; failed/gated send keeps target", () => {
    const run = src.slice(
      src.indexOf("const runTextSend = useCallback"),
      src.indexOf("const handleSend = useCallback")
    );
    expect(run).toContain("Replies aren’t available yet.");
    expect(run).toContain("MESSAGE_REPLY_SEND_ENABLED");
    // Success path clears reply; error returns leave setReplyTarget(null) only on success.
    const successClear = run.indexOf("setReplyTarget(null)");
    const gateBlock = run.indexOf("Replies aren’t available yet.");
    expect(successClear).toBeGreaterThan(-1);
    expect(gateBlock).toBeGreaterThan(-1);
    expect(gateBlock).toBeLessThan(successClear);
  });

  it("gates p_reply_to_message_id to local Vite development only", () => {
    expect(gate).toContain('import.meta.env.DEV === true');
    expect(gate).toContain('import.meta.env.MODE === "development"');
    expect(gate).not.toMatch(
      /MESSAGE_REPLY_SEND_ENABLED(?::\s*boolean)?\s*=\s*true\s*;/
    );
    expect(gate).not.toMatch(
      /MESSAGE_REPLY_SEND_ENABLED(?::\s*boolean)?\s*=\s*false\s*;/
    );
    expect(messaging).toContain("assertReplySendAllowed");
    expect(messaging).toContain("MESSAGE_REPLY_BACKEND_UNAVAILABLE");
    expect(messaging).toContain("p_reply_to_message_id?: string");
    expect(messaging).toContain("rpcArgs.p_reply_to_message_id = replyToMessageId");
  });

  it("resolves group sender via members and does not invent names from ids", () => {
    const resolve = src.slice(
      src.indexOf("const resolveMessageSenderLabel = useCallback"),
      src.indexOf("const beginReplyToMessage = useCallback")
    );
    expect(resolve).toContain("memberPrimaryLabel(member)");
    expect(resolve).toContain('return "You"');
    expect(resolve).not.toContain("sender_user_id.slice");
    expect(src).toContain(
      "buildComposerReplyTarget(message, resolveMessageSenderLabel(message))"
    );
  });

  it("parses optional reply fields without changing reference_* semantics", () => {
    expect(messaging).toContain("reply_to_message_id?: string | null");
    expect(messaging).toContain("reply_snapshot?: MessageReplySnapshot | null");
    expect(messaging).toContain("parseReplyFields(o)");
    expect(messaging).toContain("Does not reuse reference_*");
  });
});
