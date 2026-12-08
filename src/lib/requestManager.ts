/**
 * [OPTIMIZATION FILE: Phase 3]
 * 
 * This file contains the enhanced request manager with priority queue and deduplication.
 * 
 * Optimizations included:
 * - Dedupe: Automatic request deduplication for same key
 * - Priority: Priority queue for request execution
 * - Batch: Prevents duplicate follow status and privacy checks
 * 
 * Related optimizations:
 * - See: src/lib/cacheInvalidation.ts for unified cache invalidation
 */

import {
  getSessionGeneration,
  sessionStillOwns,
  SESSION_SUPERSEDED_ERROR,
} from "./sessionOwnership";

type Priority = "high" | "medium" | "low";

interface RequestResult<T> {
  data: T | null;
  error: any;
}

interface QueuedRequest<T> {
  key: string;
  slot: string;
  generation: number;
  fn: (signal: AbortSignal) => Promise<T>;
  priority: Priority;
  resolve: (result: RequestResult<T>) => void;
  abortController: AbortController;
  queuedAt?: number;
}

type InflightEntry = {
  logicalKey: string;
  generation: number;
  controller: AbortController;
  counted: boolean;
  settled: boolean;
  resolve: (result: RequestResult<any>) => void;
};

type RequestDebugStatus =
  | "queued"
  | "executing"
  | "completed"
  | "failed"
  | "cancelled";

type RequestDebugEntry = {
  key: string;
  priority: Priority;
  status: RequestDebugStatus;
  queuedAt: number | null;
  startedAt: number | null;
  endedAt: number | null;
  queueWaitMs: number | null;
  executionMs: number | null;
  sharedHits: number;
  errorName?: string;
};

class RequestManager {
  // In-flight controllers keyed by generation + logical key, so two accounts
  // can overlap without one deleting the other's slot.
  private inflight: Map<string, InflightEntry> = new Map();
  
  // [OPTIMIZATION: Phase 3 - Priority] Priority queues for different priority levels
  // Why: Allows high-priority requests to execute before low-priority ones
  private highPriorityQueue: QueuedRequest<any>[] = [];
  private mediumPriorityQueue: QueuedRequest<any>[] = [];
  private lowPriorityQueue: QueuedRequest<any>[] = [];
  
  // [OPTIMIZATION: Phase 3 - Priority] Track currently executing requests
  // Why: Limits concurrent requests and processes queues in priority order
  private executingCount = 0;
  private readonly maxConcurrent = 5; // Max concurrent requests

  // Pending promises keyed by generation + logical key.
  // Same-session callers share one promise. Another account does not.
  private pendingRequests: Map<string, Promise<RequestResult<any>>> = new Map();

  /** DEV-only lifecycle metadata — never affects scheduling. */
  private debugEntries: Map<string, RequestDebugEntry> = new Map();
  private debugRecent: RequestDebugEntry[] = [];
  private readonly debugRecentLimit = 40;

  private debugNow(): number {
    return typeof performance !== "undefined" &&
      typeof performance.now === "function"
      ? performance.now()
      : Date.now();
  }

  private touchDebug(
    key: string,
    patch: Partial<RequestDebugEntry> & { status: RequestDebugStatus },
    priority: Priority = "medium"
  ): void {
    if (!import.meta.env.DEV) return;
    const prev = this.debugEntries.get(key);
    const next: RequestDebugEntry = {
      key,
      priority: patch.priority ?? prev?.priority ?? priority,
      status: patch.status,
      queuedAt: patch.queuedAt ?? prev?.queuedAt ?? null,
      startedAt: patch.startedAt ?? prev?.startedAt ?? null,
      endedAt: patch.endedAt ?? prev?.endedAt ?? null,
      queueWaitMs: patch.queueWaitMs ?? prev?.queueWaitMs ?? null,
      executionMs: patch.executionMs ?? prev?.executionMs ?? null,
      sharedHits: patch.sharedHits ?? prev?.sharedHits ?? 0,
      errorName: patch.errorName ?? prev?.errorName,
    };
    this.debugEntries.set(key, next);
    if (
      next.status === "completed" ||
      next.status === "failed" ||
      next.status === "cancelled"
    ) {
      this.debugRecent.push({ ...next });
      while (this.debugRecent.length > this.debugRecentLimit) {
        this.debugRecent.shift();
      }
      this.debugEntries.delete(key);
    }
  }

  private slotId(generation: number, key: string): string {
    return `${generation}\0${key}`;
  }

  private logicalKeyFromSlot(slot: string): string {
    const splitAt = slot.indexOf("\0");
    return splitAt === -1 ? slot : slot.slice(splitAt + 1);
  }

  private superseded(): RequestResult<never> {
    return { data: null, error: new Error(SESSION_SUPERSEDED_ERROR) };
  }

  private aborted(): RequestResult<never> {
    return { data: null, error: new Error("Aborted") };
  }

  private queues(): QueuedRequest<any>[][] {
    return [
      this.highPriorityQueue,
      this.mediumPriorityQueue,
      this.lowPriorityQueue,
    ];
  }

  private releaseInflight(entry: InflightEntry, slot: string): void {
    if (entry.counted) {
      entry.counted = false;
      this.executingCount--;
    }
    if (this.inflight.get(slot) === entry) {
      this.inflight.delete(slot);
    }
    this.processQueues();
  }

  /**
   * Settle queued work and abort in-flight work that belongs to an older
   * generation. The caller is resolved even when the transport ignores abort.
   */
  abandonStaleSessionRequests(): void {
    const current = getSessionGeneration();
    for (const queue of this.queues()) {
      for (let i = queue.length - 1; i >= 0; i--) {
        if (queue[i].generation === current) continue;
        const item = queue.splice(i, 1)[0];
        item.resolve(this.superseded());
      }
    }
    const stale = [...this.inflight.entries()].filter(
      ([, entry]) => entry.generation !== current && !entry.settled
    );
    for (const [slot, entry] of stale) {
      entry.controller.abort();
      entry.settled = true;
      entry.resolve(this.superseded());
      this.releaseInflight(entry, slot);
    }
  }

  // Not `async`: returning an existing/in-flight promise must preserve reference
  // identity so callers and pendingRequests share the same thenable.
  execute<T>(
    key: string,
    fn: (signal: AbortSignal) => Promise<T>,
    priority: Priority = "medium"
  ): Promise<RequestResult<T>> {
    this.abandonStaleSessionRequests();
    const generation = getSessionGeneration();
    const slot = this.slotId(generation, key);
    const existingPromise = this.pendingRequests.get(slot);
    if (existingPromise) {
      if (import.meta.env.DEV) {
        const prev = this.debugEntries.get(key);
        this.touchDebug(
          key,
          {
            status: prev?.status ?? "executing",
            sharedHits: (prev?.sharedHits ?? 0) + 1,
          },
          priority
        );
      }
      return existingPromise as Promise<RequestResult<T>>;
    }

    const abortController = new AbortController();
    const queuedAt = this.debugNow();
    let resolveQueued!: (result: RequestResult<T>) => void;
    const promise = new Promise<RequestResult<T>>((resolve) => {
      resolveQueued = resolve;
    });
    this.pendingRequests.set(slot, promise);
    promise.finally(() => {
      if (this.pendingRequests.get(slot) === promise) {
        this.pendingRequests.delete(slot);
      }
    });

    const launch = () => {
      if (!sessionStillOwns(generation)) {
        resolveQueued(this.superseded());
        return;
      }
      void this.executeRequest(
        key,
        fn,
        priority,
        queuedAt,
        generation,
        abortController,
        slot,
        resolveQueued
      );
    };

    if (this.executingCount >= this.maxConcurrent) {
      const queuedRequest: QueuedRequest<T> = {
        key,
        slot,
        generation,
        fn,
        priority,
        resolve: resolveQueued,
        abortController,
        queuedAt,
      };
      if (priority === "high") this.highPriorityQueue.push(queuedRequest);
      else if (priority === "medium") this.mediumPriorityQueue.push(queuedRequest);
      else this.lowPriorityQueue.push(queuedRequest);
      this.touchDebug(key, { status: "queued", queuedAt, priority }, priority);
      return promise;
    }

    launch();
    return promise;
  }

  private async executeRequest<T>(
    key: string,
    fn: (signal: AbortSignal) => Promise<T>,
    priority: Priority,
    queuedAt: number | null,
    generation: number,
    abortController: AbortController,
    slot: string,
    resolve: (result: RequestResult<T>) => void
  ): Promise<void> {
    const entry: InflightEntry = {
      logicalKey: key,
      generation,
      controller: abortController,
      counted: true,
      settled: false,
      resolve,
    };
    this.inflight.set(slot, entry);
    this.executingCount++;
    const startedAt = this.debugNow();
    const queueWaitMs =
      queuedAt != null ? Math.round(startedAt - queuedAt) : 0;
    this.touchDebug(
      key,
      {
        status: "executing",
        queuedAt,
        startedAt,
        queueWaitMs,
        priority,
      },
      priority
    );

    const finish = (result: RequestResult<T>) => {
      if (entry.settled) return;
      entry.settled = true;
      resolve(result);
    };

    try {
      if (!sessionStillOwns(generation)) {
        this.touchDebug(
          key,
          {
            status: "cancelled",
            endedAt: this.debugNow(),
            errorName: SESSION_SUPERSEDED_ERROR,
          },
          priority
        );
        finish(this.superseded());
        return;
      }
      const data = await fn(abortController.signal);
      const endedAt = this.debugNow();
      if (!sessionStillOwns(generation)) {
        this.touchDebug(
          key,
          {
            status: "cancelled",
            endedAt,
            executionMs: Math.round(endedAt - startedAt),
            errorName: SESSION_SUPERSEDED_ERROR,
          },
          priority
        );
        finish(this.superseded());
        return;
      }
      if (abortController.signal.aborted) {
        this.touchDebug(
          key,
          {
            status: "cancelled",
            endedAt,
            executionMs: Math.round(endedAt - startedAt),
          },
          priority
        );
        finish(this.aborted());
        return;
      }
      this.touchDebug(
        key,
        {
          status: "completed",
          endedAt,
          executionMs: Math.round(endedAt - startedAt),
        },
        priority
      );
      finish({ data, error: null });
    } catch (error: any) {
      const endedAt = this.debugNow();
      if (!sessionStillOwns(generation)) {
        this.touchDebug(
          key,
          {
            status: "cancelled",
            endedAt,
            executionMs: Math.round(endedAt - startedAt),
            errorName: SESSION_SUPERSEDED_ERROR,
          },
          priority
        );
        finish(this.superseded());
        return;
      }
      if (error?.name === "AbortError" || abortController.signal.aborted) {
        this.touchDebug(
          key,
          {
            status: "cancelled",
            endedAt,
            executionMs: Math.round(endedAt - startedAt),
            errorName: "AbortError",
          },
          priority
        );
        finish(this.aborted());
        return;
      }
      this.touchDebug(
        key,
        {
          status: "failed",
          endedAt,
          executionMs: Math.round(endedAt - startedAt),
          errorName: typeof error?.name === "string" ? error.name : "Error",
        },
        priority
      );
      finish({ data: null, error });
    } finally {
      this.releaseInflight(entry, slot);
    }
  }

  private processQueues(): void {
    while (this.executingCount < this.maxConcurrent) {
      let nextRequest: QueuedRequest<any> | undefined;
      if (this.highPriorityQueue.length > 0) {
        nextRequest = this.highPriorityQueue.shift();
      } else if (this.mediumPriorityQueue.length > 0) {
        nextRequest = this.mediumPriorityQueue.shift();
      } else if (this.lowPriorityQueue.length > 0) {
        nextRequest = this.lowPriorityQueue.shift();
      }
      if (!nextRequest) break;
      if (!sessionStillOwns(nextRequest.generation)) {
        nextRequest.resolve(this.superseded());
        continue;
      }
      void this.executeRequest(
        nextRequest.key,
        nextRequest.fn,
        nextRequest.priority,
        nextRequest.queuedAt ?? null,
        nextRequest.generation,
        nextRequest.abortController,
        nextRequest.slot,
        nextRequest.resolve
      );
    }
  }

  cancel(key: string): void {
    for (const [slot, entry] of this.inflight) {
      if (entry.logicalKey !== key) continue;
      entry.controller.abort();
      this.inflight.delete(slot);
    }
    this.pendingRequests.forEach((_promise, slot) => {
      if (this.logicalKeyFromSlot(slot) === key) this.pendingRequests.delete(slot);
    });
    for (const queue of this.queues()) {
      for (let i = queue.length - 1; i >= 0; i--) {
        if (queue[i].key !== key) continue;
        const item = queue.splice(i, 1)[0];
        item.resolve(this.aborted());
      }
    }
    if (import.meta.env.DEV) {
      const endedAt = this.debugNow();
      const prev = this.debugEntries.get(key);
      this.touchDebug(key, {
        status: "cancelled",
        endedAt,
        executionMs:
          prev?.startedAt != null ? Math.round(endedAt - prev.startedAt) : null,
      });
    }
  }

  cancelAll(): void {
    for (const entry of this.inflight.values()) {
      entry.controller.abort();
      if (entry.counted) {
        entry.counted = false;
        this.executingCount--;
      }
    }
    this.inflight.clear();
    for (const queue of this.queues()) {
      for (const item of queue) item.resolve(this.aborted());
    }
    this.highPriorityQueue = [];
    this.mediumPriorityQueue = [];
    this.lowPriorityQueue = [];
    this.pendingRequests.clear();
    if (import.meta.env.DEV) this.debugEntries.clear();
  }

  // Public method to get all request keys
  getRequestKeys(): string[] {
    return Array.from(this.inflight.values()).map((entry) => entry.logicalKey);
  }

  /**
   * DEV-only read-only snapshot. Safe for Chrome Inspect — keys should be
   * sanitized by the caller (echoFeedDebug) before display.
   */
  getDebugSnapshot(): {
    executingCount: number;
    maxConcurrent: number;
    pendingCount: number;
    queuedHigh: number;
    queuedMedium: number;
    queuedLow: number;
    executingKeys: string[];
    pendingKeys: string[];
    queuedKeys: string[];
    active: RequestDebugEntry[];
    recent: RequestDebugEntry[];
  } {
    const queuedKeys = [
      ...this.highPriorityQueue.map((r) => r.key),
      ...this.mediumPriorityQueue.map((r) => r.key),
      ...this.lowPriorityQueue.map((r) => r.key),
    ];
    return {
      executingCount: this.executingCount,
      maxConcurrent: this.maxConcurrent,
      pendingCount: this.pendingRequests.size,
      queuedHigh: this.highPriorityQueue.length,
      queuedMedium: this.mediumPriorityQueue.length,
      queuedLow: this.lowPriorityQueue.length,
      executingKeys: Array.from(this.inflight.values()).map(
        (entry) => entry.logicalKey
      ),
      pendingKeys: Array.from(this.pendingRequests.keys()).map((slot) =>
        this.logicalKeyFromSlot(slot)
      ),
      queuedKeys,
      active: Array.from(this.debugEntries.values()),
      recent: this.debugRecent.slice(-20),
    };
  }
}

export const requestManager = new RequestManager();

export function cancelContextRequests(context: string): void {
  requestManager.getRequestKeys().forEach((key) => {
    if (key.startsWith(context)) {
      requestManager.cancel(key);
    }
  });
}
