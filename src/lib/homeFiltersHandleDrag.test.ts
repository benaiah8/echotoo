import { describe, expect, it } from "vitest";
import {
  FILTERS_HANDLE_COMMIT_PX,
  decideFiltersHandleDrag,
} from "./homeFiltersHandleDrag";

describe("decideFiltersHandleDrag", () => {
  it("dismisses a deliberate downward drag", () => {
    expect(
      decideFiltersHandleDrag({
        dx: 4,
        dy: FILTERS_HANDLE_COMMIT_PX,
        elapsedMs: 240,
      })
    ).toBe("dismiss");
  });

  it("dismisses a downward flick before the distance threshold", () => {
    expect(
      decideFiltersHandleDrag({ dx: 2, dy: 36, elapsedMs: 30 })
    ).toBe("dismiss");
  });

  it("snaps a short downward drag back", () => {
    expect(
      decideFiltersHandleDrag({ dx: 2, dy: 24, elapsedMs: 200 })
    ).toBe("snap");
  });

  it("ignores upward and horizontal drags", () => {
    expect(
      decideFiltersHandleDrag({ dx: 0, dy: -40, elapsedMs: 80 })
    ).toBe("ignore");
    expect(
      decideFiltersHandleDrag({ dx: 80, dy: 20, elapsedMs: 80 })
    ).toBe("ignore");
  });
});
