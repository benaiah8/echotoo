/**
 * @vitest-environment jsdom
 * Arch-5B.2a — RSVP compact identity mapping + face resolution.
 */
import { describe, expect, it } from "vitest";
import { mapRsvpParticipantFromRpc } from "../api/services/rsvp";
import { resolvePrimaryProfileFaceUrl } from "./avatarDisplayUrl";
import { hasManagedOwnUploadedProfilePhoto } from "./profilePhotoParticipationEligibility";

const USER = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const FACE = `${USER}/avatar/face.webp`;
const ECHO = "preset:owl_04";
const GOOGLE =
  "https://lh3.googleusercontent.com/a/ACg8ocLTEVzPatQHyV5iqBlSWqzaN4K4fe2e2ukjzH5Os6MBQlfYZA=s96-c";
const LEGACY = "https://cdn.example.com/legacy.jpg";

describe("Arch-5B.2a mapRsvpParticipantFromRpc", () => {
  it("1. managed photo participant", () => {
    const row = mapRsvpParticipantFromRpc({
      id: "prof-1",
      username: "mina",
      display_name: "Mina",
      avatar_url: FACE,
      echo_preset: ECHO,
      status: "going",
      created_at: "2024-06-01T12:00:00.000Z",
    });
    expect(row?.id).toBe("prof-1");
    expect(row?.avatar_url).toBe(FACE);
    expect(row?.echo_preset).toBe(ECHO);
    expect(
      resolvePrimaryProfileFaceUrl({
        avatar_url: row?.avatar_url,
        echo_preset: row?.echo_preset,
        profile_photos: null,
      }),
    ).toBe(FACE);
  });

  it("2. Echo-only participant", () => {
    const row = mapRsvpParticipantFromRpc({
      id: "prof-1",
      username: "mina",
      display_name: "Mina",
      avatar_url: null,
      echo_preset: ECHO,
      status: "going",
      created_at: "2024-06-01T12:00:00.000Z",
    });
    expect(row?.avatar_url).toBeNull();
    expect(row?.echo_preset).toBe(ECHO);
    expect(
      resolvePrimaryProfileFaceUrl({
        avatar_url: row?.avatar_url,
        echo_preset: row?.echo_preset,
        profile_photos: null,
      }),
    ).toBe(ECHO);
  });

  it("3–4. Google-only and Google + Echo", () => {
    expect(
      resolvePrimaryProfileFaceUrl({
        avatar_url: GOOGLE,
        echo_preset: null,
        profile_photos: null,
      }),
    ).toBeUndefined();
    expect(
      resolvePrimaryProfileFaceUrl({
        avatar_url: GOOGLE,
        echo_preset: ECHO,
        profile_photos: null,
      }),
    ).toBe(ECHO);
  });

  it("5–6. legacy photo / empty", () => {
    expect(
      resolvePrimaryProfileFaceUrl({
        avatar_url: LEGACY,
        echo_preset: null,
        profile_photos: null,
      }),
    ).toBe(LEGACY);
    expect(
      resolvePrimaryProfileFaceUrl({
        avatar_url: null,
        echo_preset: null,
        profile_photos: null,
      }),
    ).toBeUndefined();
  });

  it("7–8. correct id; Echo survives mapping", () => {
    const row = mapRsvpParticipantFromRpc({
      id: "prof-xyz",
      username: "x",
      display_name: "X",
      avatar_url: null,
      echo_preset: ECHO,
      status: "maybe",
      created_at: "2024-01-01T00:00:00.000Z",
    });
    expect(row?.id).toBe("prof-xyz");
    expect(row?.status).toBe("maybe");
    expect(row?.echo_preset).toBe(ECHO);
  });

  it("9–10. drawer/chip props shape from mapped row", () => {
    const row = mapRsvpParticipantFromRpc({
      id: "prof-1",
      username: "mina",
      display_name: "Mina",
      avatar_url: FACE,
      echo_preset: ECHO,
      status: "going",
      created_at: "2024-06-01T12:00:00.000Z",
    })!;
    const drawerProps = {
      id: row.id,
      avatar_url: row.avatar_url,
      echoPreset: row.echo_preset,
    };
    expect(drawerProps.echoPreset).toBe(ECHO);
    expect(drawerProps.id).toBe("prof-1");
  });

  it("11. thin/older payload without echo_preset remains compatible", () => {
    const row = mapRsvpParticipantFromRpc({
      id: "prof-1",
      username: "mina",
      display_name: "Mina",
      avatar_url: FACE,
      status: "going",
      created_at: "2024-06-01T12:00:00.000Z",
    });
    expect(row).not.toHaveProperty("echo_preset");
    expect(row?.avatar_url).toBe(FACE);
  });

  it("12–14. status/order keys preserved; explicit null Echo", () => {
    const a = mapRsvpParticipantFromRpc({
      id: "a",
      avatar_url: null,
      echo_preset: null,
      status: "going",
      created_at: "2024-06-02T00:00:00.000Z",
    });
    const b = mapRsvpParticipantFromRpc({
      id: "b",
      avatar_url: FACE,
      echo_preset: ECHO,
      status: "going",
      created_at: "2024-06-01T00:00:00.000Z",
    });
    const ordered = [a!, b!].sort((x, y) =>
      y.created_at.localeCompare(x.created_at),
    );
    expect(ordered.map((u) => u.id)).toEqual(["a", "b"]);
    expect(a?.echo_preset).toBeNull();
    expect(a?.status).toBe("going");
  });

  it("15–16. Phase C + cache contract unchanged by mapper", () => {
    expect(hasManagedOwnUploadedProfilePhoto([FACE], USER)).toBe(true);
    expect(hasManagedOwnUploadedProfilePhoto([], USER)).toBe(false);
    expect(mapRsvpParticipantFromRpc(null)).toBeNull();
    expect(mapRsvpParticipantFromRpc({})).toBeNull();
  });
});
