import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const root = resolve(__dirname, "..");

function read(rel: string): string {
  return readFileSync(resolve(root, rel), "utf8");
}

describe("People tab success pulse wiring", () => {
  const store = read("lib/peopleTabSuccessPulseStore.ts");
  const duoToast = read("lib/showPairUpJoinToast.tsx");
  const group = read("components/ui/GroupUpActiveOverlay.tsx");
  const openPlan = read("components/ui/OpenPlanActiveOverlay.tsx");
  const tab = read("components/BottomTab.tsx");
  const css = read("index.css");

  it("emits only from confirmed Duo / Group / Open Plan create success", () => {
    expect(store).toContain("requestPeopleTabSuccessPulse");
    expect(duoToast).toContain('requestPeopleTabSuccessPulse("duo")');
    expect(group).toContain('requestPeopleTabSuccessPulse("group")');
    expect(openPlan).toContain('requestPeopleTabSuccessPulse("open_plan")');

    const duoFail = duoToast.indexOf("toast.error");
    expect(duoFail).toBeGreaterThan(-1);

    const groupCreate = group.indexOf("await createGroupUp");
    const groupPulse = group.indexOf('requestPeopleTabSuccessPulse("group")');
    const groupError = group.indexOf("groupUpCreateError");
    expect(groupPulse).toBeGreaterThan(groupCreate);
    expect(groupError).toBeGreaterThan(groupPulse);

    const openCreate = openPlan.indexOf("await createOpenPlan");
    const openPulse = openPlan.indexOf(
      'requestPeopleTabSuccessPulse("open_plan")'
    );
    const openError = openPlan.indexOf("openPlanCreateError");
    expect(openPulse).toBeGreaterThan(openCreate);
    expect(openError).toBeGreaterThan(openPulse);
  });

  it("uses a success-only pill outside the clipped face with synchronized icon sway", () => {
    expect(tab).toContain("people-tab-success-pill");
    expect(tab).toContain("people-tab-success-pill--pulse");
    expect(tab).toContain("people-tab-success-icon--pulse");
    expect(tab).toContain("PEOPLE_TAB_SUCCESS_PULSE_MS = 1500");
    expect(tab).toContain("PEOPLE_TAB_SUCCESS_PULSE_REDUCED_MS");
    expect(tab).toContain("index === 1 && peopleSuccessPulseActive");
    expect(tab).toContain('index === 1 ? "z-[1]" : ""');
    expect(tab).toContain("subscribePeopleTabSuccessPulse");
    expect(tab).toContain("getPeopleTabSuccessPulseEpoch");
    // Pulse-only filled People icon; visual size via CSS transform (no layout grow).
    expect(tab).toContain("peopleSuccessPulseActive ? (");
    expect(tab).toContain("<PiUsersFill />");
    expect(tab).toContain("text-[var(--brand-ink)]");
    expect(tab).toContain(
      "index === 1 && peopleSuccessPulseActive"
    );
    expect(tab).toMatch(
      /peopleSuccessPulseActive\) \{\s*\/\/ Pulse chrome is the yellow success pill/
    );
    expect(css).toContain("scale(1.22)");
    // Must not hijack navigation transition state.
    expect(tab).not.toMatch(
      /peopleSuccessPulseActive[\s\S]{0,80}setTransitionIndex|setTransitionIndex[\s\S]{0,80}peopleSuccessPulse/
    );

    expect(css).toContain("@keyframes people-tab-success-pill");
    expect(css).toContain("@keyframes people-tab-success-icon-sway");
    expect(css).toContain(".people-tab-success-pill--pulse");
    expect(css).toContain("1500ms");
    expect(css).toContain("background: var(--brand)");
    expect(css).toContain("border: 1.5px solid var(--text)");
    const pillRule = css.slice(
      css.indexOf(".people-tab-success-pill {"),
      css.indexOf(".people-tab-success-pill--pulse")
    );
    expect(pillRule).toContain("var(--brand)");
    expect(pillRule).not.toContain("--bottom-tab-feed-notif-active-bg");
    expect(css).toContain("scale(1.3)");
    expect(css).toMatch(
      /\.people-tab-success-pill--pulse[\s\S]*?prefers-reduced-motion: reduce[\s\S]*?animation:\s*none/
    );
    expect(css).toMatch(
      /\.people-tab-success-icon--pulse[\s\S]*?prefers-reduced-motion: reduce[\s\S]*?animation:\s*none/
    );
  });

  it("does not alter BottomTab geometry contracts in pulse CSS", () => {
    const pulseBlock = css.slice(
      css.indexOf("@keyframes people-tab-success-pill"),
      css.indexOf("/* Bottom tab Avatar alignment fix */")
    );
    expect(pulseBlock).toContain("transform");
    expect(pulseBlock).toContain("opacity");
    expect(pulseBlock).toContain("pointer-events: none");
    expect(pulseBlock).not.toContain("min-w-[52px]");
    expect(pulseBlock).not.toContain("h-10");
    expect(pulseBlock).not.toContain("owl");
    expect(pulseBlock).not.toContain("width:");
    expect(pulseBlock).not.toContain("height:");
  });
});
