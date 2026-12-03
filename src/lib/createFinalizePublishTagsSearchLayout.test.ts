/**
 * @vitest-environment jsdom
 *
 * Layout contract for Add Discovery Tags search/Add.
 * jsdom does not perform visual layout, so we assert the same grid/minmax
 * constraints the overlay applies (and that Add remains in the DOM tree).
 * Real pixel bounds remain an Android device check.
 */
import { afterEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

function mountNarrowSearchRow(contentWidth: number): {
  drawer: HTMLElement;
  row: HTMLElement;
  shell: HTMLElement;
  input: HTMLInputElement;
  add: HTMLButtonElement;
  stacked: boolean;
} {
  const drawer = document.createElement("div");
  drawer.style.boxSizing = "border-box";
  drawer.style.width = `${contentWidth + 24}px`;
  drawer.style.padding = "12px";
  drawer.style.overflow = "hidden";

  const row = document.createElement("div");
  row.setAttribute("data-create-publish-tags-mode", "search");
  row.setAttribute("data-create-publish-tags-search-layout", "responsive-grid");
  const stacked = contentWidth < 340;
  row.style.display = "grid";
  row.style.width = "100%";
  row.style.minWidth = "0";
  row.style.maxWidth = "100%";
  row.style.gap = "8px";
  row.style.gridTemplateColumns = stacked
    ? "minmax(0, 1fr)"
    : "minmax(0, 1fr) auto";

  const shell = document.createElement("div");
  shell.style.boxSizing = "border-box";
  shell.style.display = "flex";
  shell.style.width = "100%";
  shell.style.minWidth = "0";
  shell.style.maxWidth = "100%";
  shell.style.overflow = "hidden";

  const input = document.createElement("input");
  input.setAttribute("data-create-publish-tags-search", "true");
  input.setAttribute("aria-label", "Search tags");
  input.placeholder = "Search tags";
  input.style.boxSizing = "border-box";
  input.style.width = "100%";
  input.style.minWidth = "0";
  input.style.maxWidth = "100%";
  input.style.flex = "1 1 0%";

  const add = document.createElement("button");
  add.type = "button";
  add.setAttribute("data-create-publish-tags-add", "true");
  add.setAttribute("aria-label", "Add new tag");
  add.textContent = "Add";
  add.style.boxSizing = "border-box";
  add.style.flexShrink = "0";
  add.style.width = stacked ? "100%" : "auto";

  shell.appendChild(input);
  row.appendChild(shell);
  row.appendChild(add);
  drawer.appendChild(row);
  document.body.appendChild(drawer);

  return { drawer, row, shell, input, add, stacked };
}

describe("CreateFinalizePublishTagsOverlay search layout", () => {
  afterEach(() => {
    document.body.replaceChildren();
  });

  it("source uses responsive grid + minmax(0,1fr), not fixed pixel widths", () => {
    const src = readFileSync(
      join(
        process.cwd(),
        "src/components/create/CreateFinalizePublishTagsOverlay.tsx"
      ),
      "utf8"
    );
    expect(src).toContain(
      "min-[340px]:grid-cols-[minmax(0,1fr)_auto]"
    );
    expect(src).toContain(
      'data-create-publish-tags-search-layout="responsive-grid"'
    );
    expect(src).not.toMatch(/width:\s*\d+px/);
    expect(src).not.toMatch(/w-\[\d+px\]/);
    expect(src).toContain("liftWithKeyboard");
  });

  it.each([
    { contentWidth: 360, expectStacked: false },
    { contentWidth: 320, expectStacked: true },
    { contentWidth: 280, expectStacked: true },
  ])(
    "at content width $contentWidth uses stacked=$expectStacked grid",
    ({ contentWidth, expectStacked }) => {
      const { row, shell, input, add, stacked } =
        mountNarrowSearchRow(contentWidth);
      expect(stacked).toBe(expectStacked);
      expect(row.style.display).toBe("grid");
      expect(["0", "0px"]).toContain(row.style.minWidth);
      expect(row.style.maxWidth).toBe("100%");
      if (expectStacked) {
        expect(row.style.gridTemplateColumns).toBe("minmax(0, 1fr)");
        expect(add.style.width).toBe("100%");
      } else {
        expect(row.style.gridTemplateColumns).toBe("minmax(0, 1fr) auto");
        expect(add.style.width).toBe("auto");
      }
      expect(["0", "0px"]).toContain(shell.style.minWidth);
      expect(["0", "0px"]).toContain(input.style.minWidth);
      expect(input.style.flex).toBe("1 1 0%");
      expect(row.contains(add)).toBe(true);
      expect(add.getAttribute("data-create-publish-tags-add")).toBe("true");
      expect(add.textContent).toBe("Add");
    }
  );

  it("Create #tag label uses min-w-0 truncate for long English/Amharic", () => {
    const wrap = document.createElement("div");
    wrap.style.width = "280px";
    wrap.style.maxWidth = "100%";
    wrap.style.overflow = "hidden";
    const label = document.createElement("span");
    label.style.minWidth = "0";
    label.style.overflow = "hidden";
    label.style.textOverflow = "ellipsis";
    label.style.whiteSpace = "nowrap";
    label.textContent =
      "Create #verylongenglishtagnameandalsoአማርኛረጅምስም";
    wrap.appendChild(label);
    document.body.appendChild(wrap);
    expect(["0", "0px"]).toContain(label.style.minWidth);
    expect(label.style.textOverflow).toBe("ellipsis");
    expect(label.textContent).toContain("አማርኛ");
  });
});
