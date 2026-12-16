import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

describe("own profile outgoing header", () => {
  const page = readFileSync(
    join(process.cwd(), "src/pages/OwnProfilePage.tsx"),
    "utf8"
  );

  it("keeps the top chrome in the retained pane instead of the viewport", () => {
    expect(page).toContain("sticky top-0 z-40");
    expect(page).not.toContain(
      "fixed left-0 right-0 top-0 z-40 flex flex-col items-center"
    );
    expect(page).toContain('headerHidden ? "-translate-y-[110%]" : ""');
  });
});
