/**
 * M2 — DM / group composer: Enter inserts newline; Send button sends.
 * Shared composer in DirectMessagePage covers both conversation kinds.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

function read(path: string): string {
  return readFileSync(join(process.cwd(), path), "utf8");
}

describe("DirectMessagePage composer Enter / Return (M2)", () => {
  const src = read("src/pages/messages/DirectMessagePage.tsx");

  const textareaStart = src.indexOf(
    "<textarea\n                  ref={draftTextareaRef}"
  );
  const textareaEnd = src.indexOf("</textarea>", textareaStart);
  const textarea = src.slice(
    textareaStart,
    textareaEnd > textareaStart ? textareaEnd : undefined
  );
  const onKeyDown = textarea.slice(
    textarea.indexOf("onKeyDown={(e) => {"),
    textarea.indexOf("enterKeyHint=")
  );

  it("uses one shared textarea composer for DM and group", () => {
    expect(textareaStart).toBeGreaterThan(-1);
    // M5.4A: photo + textarea are shared across DM and group.
    expect(src).toContain("DmComposerImagePlus");
    expect(src).not.toContain("{!isGroup ? (");
    expect(textarea).toContain(
      'aria-label={editTarget ? "Edit message" : "Message"}'
    );
  });

  it("does not call handleSend from Enter / Return keydown", () => {
    expect(onKeyDown).not.toContain("handleSend");
    expect(onKeyDown).not.toContain('e.key !== "Enter"');
    expect(onKeyDown).not.toContain("e.shiftKey");
    expect(src).toContain(
      "Never send from the keyboard — Send button only"
    );
  });

  it("leaves Enter to native newline (no preventDefault on Enter)", () => {
    expect(textarea).toContain("Do not preventDefault on Enter");
    expect(onKeyDown).toContain('e.key === "Escape"');
    expect(onKeyDown).not.toMatch(/e\.key === ["']Enter["']/);
  });

  it("signals mobile Return as newline via enterKeyHint", () => {
    expect(textarea).toContain('enterKeyHint="enter"');
  });

  it("does not dismiss mentions during IME composition", () => {
    expect(onKeyDown).toContain("isComposing");
    expect(onKeyDown).toContain("e.keyCode === 229");
  });

  it("keeps Send as an explicit button action", () => {
    expect(src).toContain("void handleSend()");
    expect(src).toContain('data-dm-composer-primary={editTarget ? "save" : "send"}');
    expect(src).toContain('"Send message"');
  });

  it("preserves multiline draft height / scroll constraints", () => {
    expect(textarea).toContain("DRAFT_TEXTAREA_MAX_PX");
    expect(textarea).toContain('overflowY: "auto"');
    expect(textarea).toContain("resize-none");
  });

  it("preserves DM image pick path beside the shared composer", () => {
    expect(src).toContain("handlePickPhoto");
    expect(src).toContain("beginPhotoFile");
    expect(src).toContain("DmComposerImagePlus");
  });
});
