import { describe, expect, it } from "vitest";
import {
  canCloseProfilePhotoPrompt,
  canFireProfilePhotoPromptContinue,
  deriveProfilePhotoPromptCta,
  deriveProfilePhotoPromptCtaFromPhotos,
  deriveProfilePhotoPromptSentence,
  deriveProfilePhotoPromptSentenceByCount,
  deriveProfilePhotoPromptSentenceParts,
  resolveProfilePhotoPromptCtaCount,
} from "./profilePhotoPromptOverlayPresentation";

const GOOGLE =
  "https://lh3.googleusercontent.com/a/ACg8ocLTEVzPatQHyV5iqBlSWqzaN4K4fe2e2ukjzH5Os6MBQlfYZA=s96-c";
const ECHO = "preset:owl_03";
const HTTPS = "https://cdn.example.com/user-upload.jpg";
const OWNER = "user-1";
const MANAGED = `${OWNER}/avatar/photo-1.webp`;

describe("deriveProfilePhotoPromptCta — reminder", () => {
  it("0 photos — Continue anyway, subtle", () => {
    const cta = deriveProfilePhotoPromptCta(0);
    expect(cta.showContinueAnyway).toBe(true);
    expect(cta.primaryLabel).toBe("Continue anyway");
    expect(cta.continueStyle).toBe("subtle");
    expect(cta.isComplete).toBe(false);
    expect(cta.primaryAction).toBe("continue");
  });

  it("1 photo — Continue primary (reminder complete)", () => {
    const cta = deriveProfilePhotoPromptCta(1);
    expect(cta.showContinueAnyway).toBe(false);
    expect(cta.primaryLabel).toBe("Continue");
    expect(cta.continueStyle).toBe("primary");
    expect(cta.isComplete).toBe(true);
    expect(cta.primaryAction).toBe("continue");
  });

  it("2 photos — Continue primary (reminder complete)", () => {
    const cta = deriveProfilePhotoPromptCta(2);
    expect(cta.showContinueAnyway).toBe(false);
    expect(cta.primaryLabel).toBe("Continue");
    expect(cta.continueStyle).toBe("primary");
    expect(cta.isComplete).toBe(true);
  });

  it("3 photos — primary Continue", () => {
    const cta = deriveProfilePhotoPromptCta(3);
    expect(cta.showContinueAnyway).toBe(false);
    expect(cta.primaryLabel).toBe("Continue");
    expect(cta.continueStyle).toBe("primary");
    expect(cta.isComplete).toBe(true);
  });

  it("respects custom labels", () => {
    const cta = deriveProfilePhotoPromptCta(3, {
      continueLabel: "Done",
      continueAnywayLabel: "Skip for now",
    });
    expect(cta.primaryLabel).toBe("Done");

    const zero = deriveProfilePhotoPromptCta(0, {
      continueAnywayLabel: "Done",
    });
    expect(zero.primaryLabel).toBe("Done");
  });
});

describe("deriveProfilePhotoPromptCta — required", () => {
  it("0 photos — Add Photo, no Continue anyway", () => {
    const cta = deriveProfilePhotoPromptCta(0, { mode: "required" });
    expect(cta.showContinueAnyway).toBe(false);
    expect(cta.primaryLabel).toBe("Add Photo");
    expect(cta.primaryAction).toBe("add_photo");
    expect(cta.primaryIsProminent).toBe(true);
    expect(cta.isComplete).toBe(false);
  });

  it("1+ photos — Continue unlocks, still no Continue anyway", () => {
    for (const count of [1, 2, 3]) {
      const cta = deriveProfilePhotoPromptCta(count, { mode: "required" });
      expect(cta.showContinueAnyway).toBe(false);
      expect(cta.primaryLabel).toBe("Continue");
      expect(cta.primaryAction).toBe("continue");
      expect(cta.isComplete).toBe(true);
    }
  });
});

describe("deriveProfilePhotoPromptCtaFromPhotos — required managed-own predicate", () => {
  it("empty photos → Add Photo", () => {
    const cta = deriveProfilePhotoPromptCtaFromPhotos([], {
      mode: "required",
      userId: OWNER,
    });
    expect(cta.primaryLabel).toBe("Add Photo");
    expect(cta.primaryAction).toBe("add_photo");
    expect(cta.isComplete).toBe(false);
    expect(cta.showContinueAnyway).toBe(false);
  });

  it("Google-only profile → Add Photo", () => {
    const cta = deriveProfilePhotoPromptCtaFromPhotos([GOOGLE], {
      mode: "required",
      userId: OWNER,
    });
    expect(resolveProfilePhotoPromptCtaCount([GOOGLE], "required", OWNER)).toBe(
      0,
    );
    expect(cta.primaryLabel).toBe("Add Photo");
    expect(cta.primaryAction).toBe("add_photo");
    expect(cta.isComplete).toBe(false);
  });

  it("Echo-only profile → Add Photo", () => {
    const cta = deriveProfilePhotoPromptCtaFromPhotos([ECHO], {
      mode: "required",
      userId: OWNER,
    });
    expect(cta.primaryLabel).toBe("Add Photo");
    expect(cta.primaryAction).toBe("add_photo");
    expect(cta.isComplete).toBe(false);
  });

  it("HTTPS-only profile → Add Photo", () => {
    const cta = deriveProfilePhotoPromptCtaFromPhotos([HTTPS], {
      mode: "required",
      userId: OWNER,
    });
    expect(cta.primaryLabel).toBe("Add Photo");
    expect(cta.primaryAction).toBe("add_photo");
    expect(cta.isComplete).toBe(false);
  });

  it("managed-own upload → eligible Continue", () => {
    const cta = deriveProfilePhotoPromptCtaFromPhotos([MANAGED], {
      mode: "required",
      userId: OWNER,
    });
    expect(cta.primaryLabel).toBe("Continue");
    expect(cta.primaryAction).toBe("continue");
    expect(cta.isComplete).toBe(true);
  });

  it("Google plus managed-own upload → eligible Continue", () => {
    const cta = deriveProfilePhotoPromptCtaFromPhotos([GOOGLE, MANAGED], {
      mode: "required",
      userId: OWNER,
    });
    expect(cta.primaryLabel).toBe("Continue");
    expect(cta.primaryAction).toBe("continue");
    expect(cta.isComplete).toBe(true);
  });

  it("reminder mode still uses raw photo presence for Google-only", () => {
    const cta = deriveProfilePhotoPromptCtaFromPhotos([GOOGLE]);
    expect(resolveProfilePhotoPromptCtaCount([GOOGLE], "reminder")).toBe(1);
    expect(cta.primaryLabel).toBe("Continue");
    expect(cta.primaryAction).toBe("continue");
    expect(cta.showContinueAnyway).toBe(false);
  });
});

describe("deriveProfilePhotoPromptCtaFromPhotos — recovery", () => {
  it("forged managed path does not unlock Continue until resolved", () => {
    const cta = deriveProfilePhotoPromptCtaFromPhotos([MANAGED], {
      mode: "required",
      userId: OWNER,
      recovery: true,
      recoveryResolved: false,
    });
    expect(cta.primaryLabel).toBe("Update Photo");
    expect(cta.primaryAction).toBe("add_photo");
    expect(cta.isComplete).toBe(false);
  });

  it("three HTTPS display slots route Update Photo to edit_profile", () => {
    const three = [
      "https://cdn.example.com/a.jpg",
      "https://cdn.example.com/b.jpg",
      "https://cdn.example.com/c.jpg",
    ];
    const cta = deriveProfilePhotoPromptCtaFromPhotos(three, {
      mode: "required",
      userId: OWNER,
      recovery: true,
      recoveryResolved: false,
    });
    expect(cta.primaryAction).toBe("edit_profile");
    expect(cta.primaryLabel).toBe("Update Photo");
  });

  it("three forged managed slots route Update Photo to edit_profile", () => {
    const three = [
      `${OWNER}/avatar/a.webp`,
      `${OWNER}/avatar/b.webp`,
      `${OWNER}/avatar/c.webp`,
    ];
    const cta = deriveProfilePhotoPromptCtaFromPhotos(three, {
      mode: "required",
      userId: OWNER,
      recovery: true,
      recoveryResolved: false,
    });
    expect(cta.primaryAction).toBe("edit_profile");
  });

  it("normal required with three HTTPS slots also routes to edit_profile", () => {
    const three = [
      "https://cdn.example.com/a.jpg",
      "https://cdn.example.com/b.jpg",
      "https://cdn.example.com/c.jpg",
    ];
    const cta = deriveProfilePhotoPromptCtaFromPhotos(three, {
      mode: "required",
      userId: OWNER,
    });
    expect(cta.primaryAction).toBe("edit_profile");
    expect(cta.primaryLabel).toBe("Add Photo");
  });

  it("recoveryResolved with managed photo unlocks Continue", () => {
    const cta = deriveProfilePhotoPromptCtaFromPhotos([MANAGED], {
      mode: "required",
      userId: OWNER,
      recovery: true,
      recoveryResolved: true,
    });
    expect(cta.primaryAction).toBe("continue");
    expect(cta.primaryLabel).toBe("Continue");
    expect(cta.isComplete).toBe(true);
  });
});

describe("deriveProfilePhotoPromptSentenceParts", () => {
  it("0 photos reminder — accent Add a photo", () => {
    expect(deriveProfilePhotoPromptSentenceParts(0)).toEqual({
      accent: "Add a photo",
      rest: " so people know who they're making plans with.",
      full: "Add a photo so people know who they're making plans with.",
    });
  });

  it("1+ photos reminder — empty (no second/third nudge)", () => {
    expect(deriveProfilePhotoPromptSentenceParts(1)).toEqual({
      accent: "",
      rest: "",
      full: "",
    });
    expect(deriveProfilePhotoPromptSentenceParts(2)).toEqual({
      accent: "",
      rest: "",
      full: "",
    });
  });

  it("required mode — Find people to make plans with", () => {
    expect(deriveProfilePhotoPromptSentenceParts(0, "required")).toEqual({
      accent: "Find people to make plans with",
      rest: "",
      full: "Find people to make plans with",
    });
  });
});

describe("deriveProfilePhotoPromptSentenceByCount", () => {
  it("0 photos — one photo encouragement", () => {
    expect(deriveProfilePhotoPromptSentenceByCount(0)).toBe(
      "Add a photo so people know who they're making plans with.",
    );
  });

  it("1–3 photos — empty (prompt should not open)", () => {
    expect(deriveProfilePhotoPromptSentenceByCount(1)).toBe("");
    expect(deriveProfilePhotoPromptSentenceByCount(2)).toBe("");
    expect(deriveProfilePhotoPromptSentenceByCount(3)).toBe("");
  });

  it("required mode sentence", () => {
    expect(deriveProfilePhotoPromptSentenceByCount(0, "required")).toBe(
      "Find people to make plans with",
    );
  });
});

describe("deriveProfilePhotoPromptSentence", () => {
  it("prefers title as single sentence", () => {
    expect(
      deriveProfilePhotoPromptSentence(
        "Add a photo so people know who they're pairing up with.",
        "ignored",
      ),
    ).toBe("Add a photo so people know who they're pairing up with.");
  });
});

describe("busy / close / continue guards", () => {
  it("disables continue and close while busy", () => {
    expect(canFireProfilePhotoPromptContinue(true)).toBe(false);
    expect(canCloseProfilePhotoPrompt(true)).toBe(false);
  });

  it("allows continue and close when idle", () => {
    expect(canFireProfilePhotoPromptContinue(false)).toBe(true);
    expect(canCloseProfilePhotoPrompt(false)).toBe(true);
  });
});

describe("close does not imply continue", () => {
  it("close guard is independent of photo count", () => {
    expect(canCloseProfilePhotoPrompt(false)).toBe(true);
    expect(canFireProfilePhotoPromptContinue(false)).toBe(true);
  });
});
