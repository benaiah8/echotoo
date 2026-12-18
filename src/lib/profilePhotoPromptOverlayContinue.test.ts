import { describe, expect, it, vi } from "vitest";
import { fireProfilePhotoPromptContinue } from "./profilePhotoPromptOverlayContinue";

const GOOGLE =
  "https://lh3.googleusercontent.com/a/ACg8ocLTEVzPatQHyV5iqBlSWqzaN4K4fe2e2ukjzH5Os6MBQlfYZA=s96-c";
const HTTPS = "https://cdn.example.com/user-upload.jpg";
const OWNER = "user-1";
const MANAGED = `${OWNER}/avatar/photo.webp`;

describe("fireProfilePhotoPromptContinue", () => {
  it("required + Google-only refuses without calling continue or close", () => {
    const onContinue = vi.fn(() => true);
    const onClose = vi.fn();
    const result = fireProfilePhotoPromptContinue({
      busy: false,
      alreadyFired: false,
      mode: "required",
      photos: [GOOGLE],
      userId: OWNER,
      onContinue,
      onClose,
    });
    expect(result).toEqual({ fired: false, closed: false });
    expect(onContinue).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("required + HTTPS-only refuses without continue/close", () => {
    const onContinue = vi.fn(() => true);
    const onClose = vi.fn();
    expect(
      fireProfilePhotoPromptContinue({
        busy: false,
        alreadyFired: false,
        mode: "required",
        photos: [HTTPS],
        userId: OWNER,
        onContinue,
        onClose,
      }),
    ).toEqual({ fired: false, closed: false });
    expect(onContinue).not.toHaveBeenCalled();
  });

  it("required + empty photos refuses without continue/close", () => {
    const onContinue = vi.fn(() => true);
    const onClose = vi.fn();
    expect(
      fireProfilePhotoPromptContinue({
        busy: false,
        alreadyFired: false,
        mode: "required",
        photos: [],
        userId: OWNER,
        onContinue,
        onClose,
      }),
    ).toEqual({ fired: false, closed: false });
    expect(onContinue).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("refused store continuation does not close (no unlock dismiss)", () => {
    const onContinue = vi.fn(() => false);
    const onClose = vi.fn();
    const result = fireProfilePhotoPromptContinue({
      busy: false,
      alreadyFired: false,
      mode: "required",
      photos: [MANAGED],
      userId: OWNER,
      onContinue,
      onClose,
    });
    expect(result).toEqual({ fired: true, closed: false });
    expect(onContinue).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
  });

  it("authorized continuation (true) does not double-close via onClose", () => {
    const onContinue = vi.fn(() => true);
    const onClose = vi.fn();
    const result = fireProfilePhotoPromptContinue({
      busy: false,
      alreadyFired: false,
      mode: "required",
      photos: [MANAGED],
      userId: OWNER,
      onContinue,
      onClose,
    });
    expect(result).toEqual({ fired: true, closed: true });
    expect(onContinue).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
  });

  it("void continue result closes via onClose (reminder-compatible)", () => {
    const onContinue = vi.fn(() => undefined);
    const onClose = vi.fn();
    const result = fireProfilePhotoPromptContinue({
      busy: false,
      alreadyFired: false,
      mode: "reminder",
      photos: [],
      onContinue,
      onClose,
    });
    expect(result).toEqual({ fired: true, closed: true });
    expect(onContinue).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("alreadyFired prevents duplicate continue/close", () => {
    const onContinue = vi.fn(() => true);
    const onClose = vi.fn();
    expect(
      fireProfilePhotoPromptContinue({
        busy: false,
        alreadyFired: true,
        mode: "reminder",
        photos: [HTTPS],
        onContinue,
        onClose,
      }),
    ).toEqual({ fired: false, closed: false });
    expect(onContinue).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("busy blocks continue", () => {
    const onContinue = vi.fn(() => true);
    const onClose = vi.fn();
    expect(
      fireProfilePhotoPromptContinue({
        busy: true,
        alreadyFired: false,
        mode: "reminder",
        photos: [],
        onContinue,
        onClose,
      }),
    ).toEqual({ fired: false, closed: false });
    expect(onContinue).not.toHaveBeenCalled();
  });

  it("upload editor cancel path — non-qualifying photos keep restriction", () => {
    const onContinue = vi.fn(() => false);
    const onClose = vi.fn();
    // After cancel, photos still Google-only / empty → no fire.
    expect(
      fireProfilePhotoPromptContinue({
        busy: false,
        alreadyFired: false,
        mode: "required",
        photos: [GOOGLE],
        userId: OWNER,
        onContinue,
        onClose,
      }).closed,
    ).toBe(false);
    expect(onClose).not.toHaveBeenCalled();
  });

  it("recovery unresolved refuses Continue even with managed path", () => {
    const onContinue = vi.fn(() => true);
    const onClose = vi.fn();
    expect(
      fireProfilePhotoPromptContinue({
        busy: false,
        alreadyFired: false,
        mode: "required",
        photos: [MANAGED],
        userId: OWNER,
        recovery: true,
        recoveryResolved: false,
        onContinue,
        onClose,
      }),
    ).toEqual({ fired: false, closed: false });
    expect(onContinue).not.toHaveBeenCalled();
  });

  it("recovery resolved allows Continue with managed path", () => {
    const onContinue = vi.fn(() => true);
    const onClose = vi.fn();
    expect(
      fireProfilePhotoPromptContinue({
        busy: false,
        alreadyFired: false,
        mode: "required",
        photos: [MANAGED],
        userId: OWNER,
        recovery: true,
        recoveryResolved: true,
        onContinue,
        onClose,
      }),
    ).toEqual({ fired: true, closed: true });
    expect(onContinue).toHaveBeenCalledTimes(1);
  });
});
