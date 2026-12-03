/**
 * @vitest-environment jsdom
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import PeopleGridItem from "../../components/people/PeopleGridItem";
import SelectedPeopleSummary from "../../components/people/SelectedPeopleSummary";

const PHOTO = "https://cdn.example.com/real-profile-photo.jpg";
const GOOGLE = "https://lh3.googleusercontent.com/a/acg8example=s96-c";
const PRESET = "preset:owl_01";

function read(rel: string): string {
  return readFileSync(join(process.cwd(), "src", rel), "utf8");
}

function face(html: string) {
  return html;
}

describe("People avatar Echo propagation", () => {
  it("forwards the stored preset on Discover and Group notes without a new lookup", () => {
    expect(read("components/people/PeopleCanonicalCandidatePresentation.tsx")).toContain(
      "personEchoPreset={showIdentity ? identitySource.echo_preset : null}",
    );
    expect(read("components/people/PeopleFeedRow.tsx")).toContain(
      "personEchoPreset={showIdentity ? identitySource.echo_preset : null}",
    );
    expect(read("pages/people/GroupUpDeckBody.tsx")).toContain(
      "creatorEchoPreset={row.organizer_echo_preset}",
    );
    expect(read("components/people/PeopleExpandableNote.tsx")).toContain(
      "echoPreset={snap.echoPreset}",
    );
    expect(read("components/people/PeopleGridItem.tsx")).toContain(
      "echoPreset={person.echoPreset}",
    );
    expect(read("components/people/SelectedPeopleSummary.tsx")).toContain(
      "echoPreset={p.echoPreset}",
    );
    const search = read("api/queries/searchProfiles.ts");
    expect(search).toContain("avatar_url, echo_preset, member_no");
    expect(search).not.toContain("getProfilesByUserIds");
    expect(read("components/people/PeopleGridItem.tsx")).not.toContain(
      "deterministicEchoPresetForIdentity",
    );
  });

  it("uses photo, then the stored Echo, then the empty circle", () => {
    const gridPhoto = face(
      renderToStaticMarkup(
        createElement(PeopleGridItem, {
          person: {
            id: "p1",
            displayName: "Mina",
            avatarUrl: PHOTO,
            echoPreset: PRESET,
          },
        }),
      ),
    );
    expect(gridPhoto).toContain(PHOTO);
    expect(gridPhoto).not.toContain("owl_01");

    const gridEcho = face(
      renderToStaticMarkup(
        createElement(PeopleGridItem, {
          person: {
            id: "p1",
            displayName: "Mina",
            avatarUrl: GOOGLE,
            echoPreset: PRESET,
          },
        }),
      ),
    );
    expect(gridEcho).toContain("owl_01");
    expect(gridEcho).not.toContain("googleusercontent.com");

    const summaryEmpty = face(
      renderToStaticMarkup(
        createElement(SelectedPeopleSummary, {
          people: [{ id: "p1", displayName: "Mina", avatarUrl: null, echoPreset: null }],
          expanded: false,
          onToggle: () => {},
          onRemove: () => {},
        }),
      ),
    );
    expect(summaryEmpty).toContain('data-avatar-empty="true"');
    expect(summaryEmpty).not.toContain("owl_");

    const summaryEcho = face(
      renderToStaticMarkup(
        createElement(SelectedPeopleSummary, {
          people: [{ id: "p1", displayName: "Mina", avatarUrl: null, echoPreset: PRESET }],
          expanded: true,
          onToggle: () => {},
          onRemove: () => {},
        }),
      ),
    );
    expect(summaryEcho).toContain("owl_01");
  });
});
