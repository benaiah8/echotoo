import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { visibleAccountEmail } from "./accountEmailDisplay";

const topBar = readFileSync(
  join(process.cwd(), "src/components/profile/ProfileTopBar.tsx"),
  "utf8"
).replace(/\r\n/g, "\n");

const ownSheet = topBar.slice(
  topBar.indexOf("useOwnProfileActionSheet &&"),
  topBar.indexOf("!useOwnProfileActionSheet")
);
const otherMenu = topBar.slice(topBar.indexOf("!useOwnProfileActionSheet"));
const accountRow = ownSheet.slice(
  ownSheet.indexOf("{accountEmail ? ("),
  ownSheet.indexOf(") : null}")
);

describe("visibleAccountEmail", () => {
  it("returns a trimmed address and hides a blank one", () => {
    expect(visibleAccountEmail("  ada@example.com  ")).toBe("ada@example.com");
    expect(visibleAccountEmail("")).toBeNull();
    expect(visibleAccountEmail("   ")).toBeNull();
    expect(visibleAccountEmail(null)).toBeNull();
    expect(visibleAccountEmail(undefined)).toBeNull();
  });
});

describe("own profile account email text", () => {
  it("renders the Redux email under the Account heading", () => {
    expect(topBar).toContain(
      "useSelector((state: RootState) => state.auth.user?.email)"
    );
    expect(topBar).toContain("visibleAccountEmail(");
    const heading = ownSheet.indexOf(">Account</p>");
    const email = ownSheet.indexOf("{accountEmail ? (");
    const edit = ownSheet.indexOf("<span>Edit profile</span>");
    expect(heading).toBeGreaterThan(-1);
    expect(email).toBeGreaterThan(heading);
    expect(email).toBeLessThan(edit);
    expect(accountRow).toContain("<p");
    expect(accountRow).toContain("text-center");
    expect(accountRow).toContain("break-all");
    expect(accountRow).toContain("{accountEmail}");
    expect(accountRow).toContain("title={accountEmail}");
  });

  it("is plain text, not the old settings pill", () => {
    expect(accountRow).not.toContain("<button");
    expect(accountRow).not.toContain("onClick");
    expect(accountRow).not.toContain("ownSheetRow");
    expect(accountRow).not.toContain("ownSheetGlassPill");
    expect(accountRow).not.toContain('role="group"');
    expect(accountRow.toLowerCase()).not.toContain("verif");
    expect(accountRow.toLowerCase()).not.toContain("google");
    expect(accountRow.toLowerCase()).not.toContain("apple");
  });

  it("leaves the other-profile menu and logout alone", () => {
    expect(otherMenu).not.toContain("accountEmail");
    expect(topBar).toContain("onRequestLogout?.()");
    expect(topBar.match(/<span className="font-medium">Log out<\/span>/g)?.length).toBe(
      1
    );
  });
});
