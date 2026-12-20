/**
 * Duo confirmation toast presentation and Duo note-editor copy.
 *
 * @vitest-environment jsdom
 */
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import SocialActionToast from "../../components/social/SocialActionToast";
import { peopleUiCopy } from "../../pages/people/peopleUiCopy";

describe("Duo confirmation presentation", () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (
      globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    host.remove();
  });

  it("renders one continuous yellow-linked sentence and compact symmetrical actions", () => {
    const seeWho = vi.fn();
    const addNote = vi.fn();
    const remove = vi.fn();
    act(() => {
      root.render(
        createElement(SocialActionToast, {
          variant: "duo",
          title: peopleUiCopy.joinToastTitle,
          onDismiss: () => {},
          primaryAction: {
            label: peopleUiCopy.joinToastExplore,
            onClick: seeWho,
          },
          secondaryAction: {
            label: peopleUiCopy.joinToastAddNote,
            onClick: addNote,
          },
          dismissAction: {
            ariaLabel: peopleUiCopy.joinToastUndoAria,
            icon: createElement("span", null, "trash"),
            onClick: remove,
          },
          disclosure: {
            label: peopleUiCopy.joinToastHowLabel,
            body: peopleUiCopy.joinToastHowBody,
            closeAriaLabel: peopleUiCopy.joinToastHowCloseAria,
          },
        }),
      );
    });

    const link = host.querySelector(
      "[data-social-action-toast-duo-link]",
    ) as HTMLButtonElement | null;
    const actions = host.querySelector(
      "[data-social-action-toast-duo-actions]",
    ) as HTMLElement | null;
    const trash = host.querySelector(
      "[data-social-action-toast-duo-trash]",
    ) as HTMLButtonElement | null;
    const add = host.querySelector(
      "[data-social-action-toast-duo-add-note]",
    ) as HTMLButtonElement | null;
    const info = host.querySelector(
      "[data-social-action-toast-duo-info]",
    ) as HTMLButtonElement | null;

    expect(peopleUiCopy.joinToastTitle).toBe(
      "You and others are interested in this event",
    );
    expect(peopleUiCopy.joinToastExplore).toBe("see who's interested");
    expect(link?.textContent?.replace(/\s+/g, " ").trim()).toContain(
      "You and others are interested in this event, see who's interested",
    );
    expect(link?.innerHTML).toContain("text-[var(--brand-readable)]");
    expect(link?.querySelector("svg")).not.toBeNull();
    expect(link?.getAttribute("aria-label")).toBe(
      "You and others are interested in this event, see who's interested",
    );

    expect(trash?.className).toContain("h-8");
    expect(trash?.className).toContain("w-8");
    expect(trash?.className).toContain("box-content");
    expect(trash?.className).toContain("p-1");
    expect(trash?.className).toContain("-m-1");
    expect(trash?.className).toContain("bg-red-500/[0.10]");
    expect(add?.className).toContain("h-8");
    expect(add?.className).toContain("flex-1");
    expect(add?.className).toContain("bg-neutral-950");
    expect(add?.className).toContain("app-dark:bg-white");
    expect(info?.className).toContain("h-8");
    expect(info?.className).toContain("w-8");
    expect(actions?.className).toContain("gap-2");
    expect(
      host.querySelector("[data-social-action-toast-variant='duo']")?.className,
    ).toContain("gap-5");

    expect(trash).not.toBeNull();
    expect(add).not.toBeNull();
    expect(info).not.toBeNull();
    expect(
      trash!.compareDocumentPosition(add!) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      add!.compareDocumentPosition(info!) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(host.querySelector('[aria-label="Dismiss"]')).not.toBeNull();

    act(() => {
      link!.click();
      trash!.click();
      add!.click();
    });
    expect(seeWho).toHaveBeenCalledOnce();
    expect(remove).toHaveBeenCalledOnce();
    expect(addNote).toHaveBeenCalledOnce();
  });

  it("opens info disclosure above the bottom info control", () => {
    act(() => {
      root.render(
        createElement(SocialActionToast, {
          variant: "duo",
          title: peopleUiCopy.joinToastTitle,
          onDismiss: () => {},
          primaryAction: {
            label: peopleUiCopy.joinToastExplore,
            onClick: () => {},
          },
          secondaryAction: {
            label: peopleUiCopy.joinToastAddNote,
            onClick: () => {},
          },
          dismissAction: {
            ariaLabel: peopleUiCopy.joinToastUndoAria,
            icon: createElement("span", null, "trash"),
            onClick: () => {},
          },
          disclosure: {
            label: peopleUiCopy.joinToastHowLabel,
            body: peopleUiCopy.joinToastHowBody,
            closeAriaLabel: peopleUiCopy.joinToastHowCloseAria,
          },
        }),
      );
    });

    const info = host.querySelector(
      "[data-social-action-toast-duo-info]",
    ) as HTMLButtonElement;

    act(() => {
      info.click();
    });

    const tip = host.querySelector(
      "[data-social-action-toast-duo-disclosure]",
    ) as HTMLElement | null;
    expect(tip).not.toBeNull();
    expect(tip?.className).toContain("bottom-[calc(100%+8px)]");
    expect(info.getAttribute("aria-expanded")).toBe("true");
  });

  it("keeps Duo note copy off the shared Open Plan placeholder", () => {
    expect(peopleUiCopy.duoNoteSheetTitle).toBe("Add a note to your Duo");
    expect(peopleUiCopy.duoNoteSheetPlaceholder).toBe(
      "What would you like others to know about your plans?",
    );
    expect(peopleUiCopy.noteSheetPlaceholder).not.toBe(
      peopleUiCopy.duoNoteSheetPlaceholder,
    );
  });
});
