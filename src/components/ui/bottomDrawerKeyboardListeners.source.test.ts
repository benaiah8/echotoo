/**
 * BottomDrawer keyboard listener lifecycle: inactive drawers must not subscribe.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(__dirname, "../..");

function read(rel: string): string {
  return readFileSync(join(root, rel), "utf8");
}

describe("BottomDrawer keyboard listener gating (source)", () => {
  const drawer = read("components/ui/BottomDrawer.tsx");
  const hook = read("hooks/useCreateKeyboardInset.ts");

  it("subscribes only while open or exit-mounted", () => {
    expect(drawer).toContain("useCreateKeyboardInset({");
    expect(drawer).toContain("enabled: open || isMounted");
    expect(drawer).toContain("BOTTOM_DRAWER_CLOSE_UNMOUNT_MS");
  });

  it("keeps liftWithKeyboard and max-height keyboard math unchanged", () => {
    expect(drawer).toContain("liftWithKeyboard");
    expect(drawer).toContain("drawerBottomOffsetPx");
    expect(drawer).toContain("resolvedMaxHeight");
    expect(drawer).toContain("isAndroid() && !liftWithKeyboard ? 0");
  });

  it("does not hardcode enabled false; closed = open||isMounted both false", () => {
    expect(drawer).not.toContain("enabled: false");
    expect(drawer).toContain("const [isMounted, setIsMounted] = useState(false)");
  });

  it("default no-arg hook consumers stay enabled-by-default", () => {
    expect(hook).toContain("options?.enabled ?? true");
    const search = read("components/home/HomeSearchDock.tsx");
    const create = read("components/create/CreateFlowKeyboardShell.tsx");
    const invite = read(
      "components/notifications/invite-thread/useInviteThreadKeyboardLayout.ts"
    );
    expect(search).toContain("useCreateKeyboardInset()");
    expect(create).toContain("useCreateKeyboardInset()");
    expect(invite).toContain("useCreateKeyboardInset()");
  });
});
