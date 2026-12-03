/**
 * People creation / placeholder copy contracts (presentation only).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { peopleUiCopy } from "../../pages/people/peopleUiCopy";

const root = join(__dirname, "../..");

function read(rel: string): string {
  return readFileSync(join(root, rel), "utf8");
}

describe("peopleCreationCopy", () => {
  const pairUp = read("components/ui/PairUpActiveOverlay.tsx");
  const openPlan = read("components/ui/OpenPlanActiveOverlay.tsx");
  const request = read("components/people/OpenPlanRequestNoteComposer.tsx");

  it("keeps Duo and Open Plan create copy distinct from the shared placeholder", () => {
    expect(peopleUiCopy.noteSheetPlaceholder).toBe(
      "What's on your mind? What are you looking for?"
    );
    expect(peopleUiCopy.noteSheetPlaceholderLine1).toBe(
      peopleUiCopy.noteSheetPlaceholder
    );
    expect(peopleUiCopy.duoNoteSheetTitle).toBe("Add a note to your Duo");
    expect(peopleUiCopy.duoNoteSheetPlaceholder).toBe(
      "What would you like others to know about your plans?"
    );
    expect(peopleUiCopy.openPlanCreateHelper).toBe(
      "Create a plan for this post so others can discover and join it."
    );
    expect(peopleUiCopy.openPlanCreateNotePlaceholder).toBe(
      "What would you like to do? Share your plan for this post."
    );
    expect(pairUp).toContain("peopleUiCopy.duoNoteSheetTitle");
    expect(pairUp).toContain("peopleUiCopy.duoNoteSheetPlaceholder");
    expect(pairUp).not.toContain("peopleUiCopy.noteSheetPlaceholder");
    expect(pairUp).not.toContain("openPlanCreateNotePlaceholder");
    expect(openPlan).toContain("peopleUiCopy.openPlanCreateHelper");
    expect(openPlan).toContain("peopleUiCopy.openPlanCreateNotePlaceholder");
    expect(openPlan).not.toContain("peopleUiCopy.noteSheetPlaceholder");
    expect(openPlan).not.toContain("duoNoteSheetPlaceholder");
    expect(pairUp).not.toContain("noteSheetPlaceholderLine2");
    expect(openPlan).not.toContain("noteSheetPlaceholderLine2");
  });

  it("keeps Open Plan request messaging private and distinct", () => {
    expect(peopleUiCopy.openPlanRequestTitle).toBe("Request to join");
    expect(peopleUiCopy.openPlanRequestNoteLabel).toBe(
      "Message to the host (optional)"
    );
    expect(peopleUiCopy.openPlanRequestNotePlaceholder).toBe(
      "Say hi and share why you'd like to join…"
    );
    expect(peopleUiCopy.openPlanRequestSend).toBe("Send request");
    expect(request).toContain("openPlanRequestNotePlaceholder");
    expect(request).not.toContain("noteSheetPlaceholder");
  });

  it("updates Group Up and empty-state copy without changing limits", () => {
    expect(peopleUiCopy.groupUpNamePlaceholder).toBe(
      "e.g. Saturday hiking crew"
    );
    expect(peopleUiCopy.groupUpDescriptionPlaceholder).toContain(
      "What's the plan?"
    );
    expect(peopleUiCopy.groupUpCreateNameRequired).toBe("Add a group name.");
    expect(peopleUiCopy.groupUpCreateDescriptionRequired).toBe(
      "Add a short description."
    );
    expect(peopleUiCopy.groupUpNoteEmpty).toBe("No description yet");
    expect(peopleUiCopy.duoNoteEmpty).toBe("No note yet");
    expect(peopleUiCopy.openPlansNoteEmpty).toBe("No note on this plan");
    expect(peopleUiCopy.deckEmptyBody).toContain("tap Duo");
    expect(peopleUiCopy.groupUpBrowseYoursEmptyTitle).toBe("No groups yet");
    expect(peopleUiCopy.commentComposerPlaceholderBreakTheIce).toBe("Say hi…");
  });

  it("Create Group form labels fields and shows source context outside fields", () => {
    const create = read("components/ui/GroupUpActiveOverlay.tsx");
    const createPanel = create.slice(
      create.indexOf("const createSourceCaption"),
      create.indexOf("const managePanel")
    );
    const createFields = createPanel.slice(
      createPanel.indexOf('data-group-up-create-fields="true"'),
      createPanel.indexOf("groupActionTrayClass")
    );
    expect(createPanel).toContain('data-group-up-create-heading="true"');
    expect(createPanel).toContain("groupUpCreateHeading");
    expect(createPanel).toContain(
      'data-group-up-create-source-context="true"'
    );
    expect(createPanel).toContain("groupUpCreateOriginalPostLabel");
    expect(createPanel).toContain("createSourceCaption");
    expect(createPanel).toContain("line-clamp-2");
    expect(createPanel).toContain("{createSourceCaption ? (");
    expect(createFields).toContain('htmlFor="group-up-name"');
    expect(createFields).toContain('htmlFor="group-up-description"');
    expect(createFields).toContain("groupUpNameLabel");
    expect(createFields).toContain("groupUpDescriptionLabel");
    expect(createFields).toContain("groupUpCreateNamePlaceholder");
    expect(createFields).toContain("groupUpCreateDescriptionPlaceholder");
    expect(createFields).toContain('data-group-up-create-name-field="true"');
    expect(createFields).toContain(
      'data-group-up-create-description-field="true"'
    );
    expect(createFields).not.toContain("createSourceCaption");
    expect(createFields).not.toContain(
      "groupUpCreateOriginalPostLabel"
    );
    expect(peopleUiCopy.groupUpCreateHeading).toBe("Create your group");
    expect(peopleUiCopy.groupUpCreateOriginalPostLabel).toBe("Original post");
    expect(peopleUiCopy.groupUpCreateNamePlaceholder).toBe(
      "e.g. Saturday hiking crew"
    );
    expect(peopleUiCopy.groupUpCreateDescriptionPlaceholder).toBe(
      "What's the plan, and who can join?"
    );
    // Messaging renew keeps the longer shared description placeholder.
    expect(peopleUiCopy.groupUpDescriptionPlaceholder).toContain(
      "Share what the group will do"
    );
    const managePanel = create.slice(create.indexOf("const managePanel"));
    expect(managePanel).toContain("manageCaption");
    expect(managePanel).toContain("{manageCaption ? (");
    expect(managePanel).not.toContain("groupUpCreateHeading");
    expect(managePanel).not.toContain(
      'data-group-up-create-source-context="true"'
    );
  });
});
