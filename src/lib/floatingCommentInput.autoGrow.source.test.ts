import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

function read(rel: string) {
  return readFileSync(join(process.cwd(), rel), "utf8");
}

describe("FloatingCommentInput auto-grow textarea", () => {
  const src = read("src/components/ui/FloatingCommentInput.tsx");

  it("uses textarea (not single-line text input) for modal and full-page composers", () => {
    expect(src).toContain("<textarea");
    expect(src).toContain('data-floating-comment-composer="true"');
    expect(src).toContain("HTMLTextAreaElement");
    expect(src).toContain("value={content}");
    // Both branches: modal + full-page
    expect((src.match(/data-floating-comment-composer="true"/g) ?? []).length).toBe(
      2,
    );
    // No type="text" composer fields remain (file input is type="file")
    expect(src).not.toMatch(/type=["']text["']/);
  });

  it("clamps growth from one to four lines then scrolls internally", () => {
    expect(src).toContain("const COMPOSER_MIN_LINES = 1");
    expect(src).toContain("const COMPOSER_MAX_LINES = 4");
    expect(src).toContain("rows={COMPOSER_MIN_LINES}");
    expect(src).toContain("COMPOSER_MAX_H");
    expect(src).toContain("COMPOSER_MIN_H");
    expect(src).toContain("syncComposerHeight");
    expect(src).toContain('el.style.height = "auto"');
    expect(src).toContain("el.scrollHeight");
    expect(src).toContain('contentH > COMPOSER_MAX_H ? "auto" : "hidden"');
    expect(src).toContain("useLayoutEffect");
    expect(src).toContain("resize-none");
    expect(src).toContain("overflow-x-hidden");
    expect(src).toContain("maxLength={1000}");
    expect(src).toContain("setComposerMultiLine");
  });

  it("initial one-line height matches h-9 control track and centers text via padding/line-height", () => {
    // h-9 (36px) image/send track — not the 32px avatar face
    expect(src).toContain("const COMPOSER_CONTROL_H_PX = 36");
    expect(src).toContain("const COMPOSER_MIN_H = COMPOSER_CONTROL_H_PX");
    expect(src).toContain("h-9");
    expect(src).toContain("COMPOSER_BORDER_Y_PX");
    expect(src).toContain("COMPOSER_V_PAD_PX");
    expect(src).toContain(
      "(COMPOSER_CONTROL_H_PX - COMPOSER_BORDER_Y_PX - COMPOSER_LINE_PX) / 2",
    );
    expect(src).toContain("// 7");
    expect(src).toContain("// 96");
    expect(src).toContain("COMPOSER_EMPTY_SCROLL_SLACK_PX");
    expect(src).toContain("paddingTop: COMPOSER_V_PAD_PX");
    expect(src).toContain("paddingBottom: COMPOSER_V_PAD_PX");
    expect(src).toContain("lineHeight: `${COMPOSER_LINE_PX}px`");
    expect(src).toContain("box-border");
    // No absolute/transform centering hacks
    expect(src).not.toMatch(
      /data-floating-comment-composer[\s\S]{0,400}(-translate-y|absolute inset)/,
    );
  });

  it("both textareas use display:block to kill inline-block baseline gap; debug styling removed", () => {
    // Modal + full-page composer fields (not icon className="block")
    expect((src.match(/block box-border/g) ?? []).length).toBe(2);
    expect(src).not.toContain("DEBUG_COMMENT_COMPOSER_LAYOUT");
    expect(src).not.toContain("dbgComposer");
    expect(src).not.toContain("outline-red-500");
    expect(src).not.toContain("outline-yellow-400");
  });

  it("Enter submits; Shift+Enter newlines; IME composition does not submit", () => {
    expect(src).toContain("e.nativeEvent.isComposing");
    expect(src).toContain("e.keyCode === 229");
    expect(src).toContain('e.key === "Enter" && !e.shiftKey');
    expect(src).toContain("void handleSubmit(e)");
    expect(src).toContain("if (isSubmitting) return");
    expect(src).toContain("Shift+Enter");
  });

  it("preserves image attach, send, keyboard focus, and iOS 16px font", () => {
    expect(src).toContain("preventScroll: true");
    expect(src).toContain("createComment");
    expect(src).toContain("uploadedImage");
    expect(src).toContain("PiPaperPlaneRight");
    expect(src).toContain("PiImage");
    expect(src).toContain("modalKeyboardInsetPx");
    expect(src).toContain("isAndroid()");
    expect(src).toContain("text-[16px]");
    expect(src).not.toContain("ResizeObserver");
    // No new VisualViewport / Capacitor keyboard listeners for auto-grow
    expect(src).not.toMatch(/visualViewport\.addEventListener/);
    expect(src).not.toMatch(/Keyboard\.addListener/);
  });

  it("scroll helpers query the textarea composer marker", () => {
    const scroll = read("src/lib/postDetailCommentsScroll.ts");
    const list = read("src/components/ui/CommentList.tsx");
    expect(scroll).toContain("data-floating-comment-composer");
    expect(list).toContain("data-floating-comment-composer");
  });
});
