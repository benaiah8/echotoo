/**
 * @vitest-environment jsdom
 *
 * Executable lifecycle: bootstrap tree without sentinel → content+sentinel →
 * IntersectionObserver attaches even when hasMore was already true.
 */
import React, {
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type IoCallback = (entries: Array<{ isIntersecting: boolean }>) => void;

class MockIntersectionObserver {
  static instances: MockIntersectionObserver[] = [];
  callback: IoCallback;
  observed: Element[] = [];
  disconnected = false;

  constructor(cb: IoCallback) {
    this.callback = cb;
    MockIntersectionObserver.instances.push(this);
  }

  observe(el: Element) {
    this.observed.push(el);
  }

  /** Test helper: simulate an intersection delivery. */
  deliver(isIntersecting: boolean) {
    if (this.disconnected) return;
    this.callback([{ isIntersecting }]);
  }

  unobserve() {}
  disconnect() {
    this.disconnected = true;
  }
}

/**
 * Minimal stand-in of ProgressiveFeed's bootstrap → sentinel → IO attach pattern.
 * Intentionally mirrors production control flow (not a full ProgressiveFeed mount).
 */
function MiniBootstrapFeed(props: {
  loadFirstPage: () => Promise<{ items: string[]; hasMore: boolean }>;
  onLoadMore: () => void;
  onObserverFire: () => void;
}) {
  const [items, setItems] = useState<string[]>([]);
  const [hasMore, setHasMore] = useState(true);
  const [expectingPage, setExpectingPage] = useState(false);
  const [sentinelEpoch, setSentinelEpoch] = useState(0);
  const [bootstrapping, setBootstrapping] = useState(true);
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const observerRef = useRef<MockIntersectionObserver | null>(null);
  const initialDoneRef = useRef(false);
  const loadMoreRef = useRef(props.onLoadMore);
  loadMoreRef.current = props.onLoadMore;
  const onObserverFireRef = useRef(props.onObserverFire);
  onObserverFireRef.current = props.onObserverFire;

  const bindSentinelNode = useCallback((el: HTMLDivElement | null) => {
    const prev = sentinelRef.current;
    sentinelRef.current = el;
    if (el && el !== prev) {
      setSentinelEpoch((n) => n + 1);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    setExpectingPage(true);
    void props.loadFirstPage().then((page) => {
      if (cancelled) return;
      setItems(page.items);
      setHasMore(page.hasMore);
      initialDoneRef.current = true;
      setBootstrapping(false);
      // Mirror tryChainInitial else: not near-end chaining → clear orphan expecting.
      setExpectingPage(false);
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!hasMore || !sentinelRef.current) return;
    const observedEl = sentinelRef.current;
    const observer = new MockIntersectionObserver((entries) => {
      onObserverFireRef.current();
      const intersecting = Boolean(entries[0]?.isIntersecting);
      if (
        intersecting &&
        initialDoneRef.current &&
        hasMore &&
        loadMoreRef.current
      ) {
        setExpectingPage(true);
        loadMoreRef.current();
      }
    });
    observerRef.current = observer;
    observer.observe(observedEl);
    return () => {
      observer.disconnect();
      if (observerRef.current === observer) observerRef.current = null;
    };
  }, [hasMore, sentinelEpoch]);

  if (bootstrapping && items.length === 0) {
    return <div data-testid="bootstrap">loading</div>;
  }

  return (
    <div data-testid="feed">
      <ul>
        {items.map((id) => (
          <li key={id}>{id}</li>
        ))}
      </ul>
      {expectingPage ? <div data-testid="expecting">expecting</div> : null}
      {hasMore ? (
        <div ref={bindSentinelNode} data-pf-sentinel="1" />
      ) : (
        <div data-testid="exhausted">caught up</div>
      )}
      <div data-testid="observer-attached">
        {observerRef.current && !observerRef.current.disconnected
          ? "yes"
          : "no"}
      </div>
      <div data-testid="epoch">{sentinelEpoch}</div>
    </div>
  );
}

describe("ProgressiveFeed observer attach lifecycle (executable)", () => {
  let container: HTMLDivElement;
  let root: Root;
  const act = async (fn: () => void | Promise<void>) => {
    await React.act(async () => {
      await fn();
    });
  };

  beforeEach(() => {
    MockIntersectionObserver.instances = [];
    // @ts-expect-error test mock
    globalThis.IntersectionObserver = MockIntersectionObserver;
    // Allow React.act under vitest+jsdom.
    // @ts-expect-error react act env flag
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(() => {
      root.unmount();
    });
    container.remove();
  });

  it("1–4. bootstrap → first page → sentinel → observer attaches; expecting cleared", async () => {
    const onLoadMore = vi.fn();
    const onObserverFire = vi.fn();
    let resolvePage!: (v: { items: string[]; hasMore: boolean }) => void;
    const loadFirstPage = () =>
      new Promise<{ items: string[]; hasMore: boolean }>((resolve) => {
        resolvePage = resolve;
      });

    await act(() => {
      root.render(
        <MiniBootstrapFeed
          loadFirstPage={loadFirstPage}
          onLoadMore={onLoadMore}
          onObserverFire={onObserverFire}
        />
      );
    });

    expect(container.querySelector("[data-testid=bootstrap]")).toBeTruthy();
    expect(container.querySelector("[data-pf-sentinel]")).toBeNull();
    expect(MockIntersectionObserver.instances.length).toBe(0);

    await act(async () => {
      resolvePage({ items: ["a", "b"], hasMore: true });
      await Promise.resolve();
    });

    // Flush microtasks from IO initial callback + React state.
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(container.querySelector("[data-pf-sentinel]")).toBeTruthy();
    expect(MockIntersectionObserver.instances.length).toBeGreaterThanOrEqual(1);
    const last =
      MockIntersectionObserver.instances[
        MockIntersectionObserver.instances.length - 1
      ];
    expect(last.disconnected).toBe(false);
    expect(last.observed.length).toBe(1);
    expect(container.querySelector("[data-testid=expecting]")).toBeNull();
    expect(Number(container.querySelector("[data-testid=epoch]")?.textContent)).toBeGreaterThan(
      0
    );
  });

  it("5. intersecting observer can request next page after initial settle", async () => {
    const onLoadMore = vi.fn();
    await act(() => {
      root.render(
        <MiniBootstrapFeed
          loadFirstPage={async () => ({ items: ["a"], hasMore: true })}
          onLoadMore={onLoadMore}
          onObserverFire={() => {}}
        />
      );
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    const last =
      MockIntersectionObserver.instances[
        MockIntersectionObserver.instances.length - 1
      ];
    expect(last).toBeTruthy();
    await act(() => {
      last.deliver(true);
    });
    expect(onLoadMore).toHaveBeenCalled();
    expect(container.querySelector("[data-testid=expecting]")).toBeTruthy();
  });

  it("7. sentinel replacement bumps epoch and reattaches", async () => {
    function ReplaceableSentinel() {
      const [key, setKey] = useState("s1");
      const [epoch, setEpoch] = useState(0);
      const sentinelRef = useRef<HTMLDivElement | null>(null);
      const attachCount = useRef(0);
      const bind = useCallback((el: HTMLDivElement | null) => {
        const prev = sentinelRef.current;
        sentinelRef.current = el;
        if (el && el !== prev) setEpoch((n) => n + 1);
      }, []);
      useEffect(() => {
        if (!sentinelRef.current) return;
        attachCount.current += 1;
        const obs = new MockIntersectionObserver(() => {});
        obs.observe(sentinelRef.current);
        return () => obs.disconnect();
      }, [epoch]);
      return (
        <div>
          <div key={key} ref={bind} data-pf-sentinel={key} />
          <button
            type="button"
            data-testid="replace"
            onClick={() => setKey("s2")}
          >
            replace
          </button>
          <span data-testid="attaches">{attachCount.current}</span>
          <span data-testid="epoch">{epoch}</span>
        </div>
      );
    }

    await act(() => {
      root.render(<ReplaceableSentinel />);
    });
    const epoch1 = Number(
      container.querySelector("[data-testid=epoch]")?.textContent
    );
    await act(() => {
      container.querySelector<HTMLButtonElement>("[data-testid=replace]")?.click();
    });
    const epoch2 = Number(
      container.querySelector("[data-testid=epoch]")?.textContent
    );
    expect(epoch2).toBeGreaterThan(epoch1);
    expect(MockIntersectionObserver.instances.length).toBeGreaterThanOrEqual(2);
  });

  it("9. hasMore=false shows exhausted and does not keep an observer", async () => {
    await act(() => {
      root.render(
        <MiniBootstrapFeed
          loadFirstPage={async () => ({ items: ["only"], hasMore: false })}
          onLoadMore={() => {}}
          onObserverFire={() => {}}
        />
      );
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(container.querySelector("[data-testid=exhausted]")).toBeTruthy();
    expect(container.querySelector("[data-pf-sentinel]")).toBeNull();
  });
});
