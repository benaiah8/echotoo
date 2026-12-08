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
} from "./sessionOwnership";

type Priority = "high" | "medium" | "low";

interface RequestResult<T> {
  data: T | null;
  error: any;
}

interface QueuedRequest<T> {
  key: string;
  fn: (signal: AbortSignal) => Promise<T>; // [OPTIMIZATION: Phase 3 - Fix] Changed from AbortController to AbortSignal to match executeRequest signature
  priority: Priority;
  resolve: (result: RequestResult<T>) => void;
  reject: (error: any) => void;
  abortController: AbortController;
  /** DEV-only queue timestamp (performance.now). */
  queuedAt?: number;
}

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
  // [OPTIMIZATION: Phase 3 - Dedupe] Active requests map (key -> AbortController)
  // Why: Tracks in-flight requests to prevent duplicates
  private requests: Map<string, AbortController> = new Map();
  
  // [OPTIMIZATION: Phase 3 - Priority] Priority queues for different priority levels
  // Why: Allows high-priority requests to execute before low-priority ones
  private highPriorityQueue: QueuedRequest<any>[] = [];
  private mediumPriorityQueue: QueuedRequest<any>[] = [];
  private lowPriorityQueue: QueuedRequest<any>[] = [];
  
  // [OPTIMIZATION: Phase 3 - Priority] Track currently executing requests
  // Why: Limits concurrent requests and processes queues in priority order
  private executingCount = 0;
  private readonly maxConcurrent = 5; // Max concurrent requests

  // [OPTIMIZATION: Phase 3 - Dedupe] Map of pending requests (key -> Promise)
  // Why: Allows multiple callers to share the same request result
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

  // Not `async`: returning an existing/in-flight promise must preserve reference
  // identity so callers and pendingRequests share the same thenable.
  execute<T>(
    key: string,
    fn: (signal: AbortSignal) => Promise<T>,
    priority: Priority = "medium"
  ): Promise<RequestResult<T>> {
    // [OPTIMIZATION: Phase 3 - Dedupe] Check if request with same key is already in flight
    // Why: Prevents duplicate requests for same resource (e.g., same follow status check, privacy check)
    const existingPromise = this.pendingRequests.get(key);
    if (existingPromise) {
      // Request already in flight - return the same promise
      // This prevents duplicate follow status checks, privacy checks, etc.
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

    // [OPTIMIZATION: Phase 3 - Priority] Queue request based on priority
    // Why: High-priority requests execute first, low-priority wait
    if (this.executingCount >= this.maxConcurrent) {
      return new Promise<RequestResult<T>>((resolve, reject) => {
        const abortController = new AbortController();
        const queuedAt = this.debugNow();
        const queuedRequest: QueuedRequest<T> = {
          key,
          fn: async (signal) => fn(signal),
          priority,
          resolve,
          reject,
          abortController,
          queuedAt,
        };

        // Add to appropriate queue based on priority
        if (priority === "high") {
          this.highPriorityQueue.push(queuedRequest);
        } else if (priority === "medium") {
          this.mediumPriorityQueue.push(queuedRequest);
        } else {
          this.lowPriorityQueue.push(queuedRequest);
        }

        this.touchDebug(
          key,
          { status: "queued", queuedAt, priority },
          priority
        );

        // Process queues
        this.processQueues();
      });
    }

    // Execute immediately if under limit
    const promise = this.executeRequest(key, fn, priority, null);
    this.pendingRequests.set(key, promise);
    
    // Clean up when request completes — only if we still own the slot
    // (cancel+retry may have replaced this promise for the same key).
    promise.finally(() => {
      if (this.pendingRequests.get(key) === promise) {
        this.pendingRequests.delete(key);
      }
    });
    
    return promise;
  }

  // [OPTIMIZATION: Phase 3 - Priority] Execute a request immediately
  // Why: Handles actual request execution and queue processing
  private async executeRequest<T>(
    key: string,
    fn: (signal: AbortSignal) => Promise<T>,
    priority: Priority,
    queuedAt: number | null
  ): Promise<RequestResult<T>> {
    const abortController = new AbortController();
    this.requests.set(key, abortController);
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

    const capturedGeneration = getSessionGeneration();
    try {
      const data = await fn(abortController.signal);
      if (!sessionStillOwns(capturedGeneration)) {
        const endedAt = this.debugNow();
        this.touchDebug(
          key,
          {
            status: "cancelled",
            endedAt,
            executionMs: Math.round(endedAt - startedAt),
            errorName: "SessionSuperseded",
          },
          priority
        );
        return { data: null, error: new Error("SessionSuperseded") };
      }
      if (abortController.signal.aborted) {
        const endedAt = this.debugNow();
        this.touchDebug(
          key,
          {
            status: "cancelled",
            endedAt,
            executionMs: Math.round(endedAt - startedAt),
          },
          priority
        );
        return { data: null, error: new Error("Aborted") };
      }
      const endedAt = this.debugNow();
      this.touchDebug(
        key,
        {
          status: "completed",
          endedAt,
          executionMs: Math.round(endedAt - startedAt),
        },
        priority
      );
      return { data, error: null };
    } catch (error: any) {
      const endedAt = this.debugNow();
      if (!sessionStillOwns(capturedGeneration)) {
        this.touchDebug(
          key,
          {
            status: "cancelled",
            endedAt,
            executionMs: Math.round(endedAt - startedAt),
            errorName: "SessionSuperseded",
          },
          priority
        );
        return { data: null, error: new Error("SessionSuperseded") };
      }
      if (error.name === "AbortError" || abortController.signal.aborted) {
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
        return { data: null, error: new Error("Aborted") };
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
      return { data: null, error };
    } finally {
      // Only clear if this request still owns the key — a cancel+retry may
      // have registered a newer AbortController under the same key.
      if (this.requests.get(key) === abortController) {
        this.requests.delete(key);
      }
      this.executingCount--;
      // Process next queued requests
      this.processQueues();
    }
  }

  // [OPTIMIZATION: Phase 3 - Priority] Process queued requests in priority order
  // Why: Ensures high-priority requests execute before low-priority ones
  private processQueues(): void {
    while (this.executingCount < this.maxConcurrent) {
      let nextRequest: QueuedRequest<any> | undefined;

      // Get next request from highest priority queue
      if (this.highPriorityQueue.length > 0) {
        nextRequest = this.highPriorityQueue.shift();
      } else if (this.mediumPriorityQueue.length > 0) {
        nextRequest = this.mediumPriorityQueue.shift();
      } else if (this.lowPriorityQueue.length > 0) {
        nextRequest = this.lowPriorityQueue.shift();
      }

      if (!nextRequest) break;

      // Execute the request
      this.executeRequest(
        nextRequest.key,
        nextRequest.fn,
        nextRequest.priority,
        nextRequest.queuedAt ?? null
      )
        .then(nextRequest.resolve)
        .catch(nextRequest.reject);
    }
  }

  cancel(key: string): void {
    const controller = this.requests.get(key);
    if (controller) {
      controller.abort();
      this.requests.delete(key);
    }

    // Remove from pending requests
    this.pendingRequests.delete(key);

    // Also remove from queues
    this.highPriorityQueue = this.highPriorityQueue.filter((r) => r.key !== key);
    this.mediumPriorityQueue = this.mediumPriorityQueue.filter(
      (r) => r.key !== key
    );
    this.lowPriorityQueue = this.lowPriorityQueue.filter((r) => r.key !== key);

    if (import.meta.env.DEV) {
      const endedAt = this.debugNow();
      const prev = this.debugEntries.get(key);
      this.touchDebug(key, {
        status: "cancelled",
        endedAt,
        executionMs:
          prev?.startedAt != null
            ? Math.round(endedAt - prev.startedAt)
            : null,
      });
    }
  }

  cancelAll(): void {
    this.requests.forEach((controller) => controller.abort());
    this.requests.clear();
    this.pendingRequests.clear();
    this.highPriorityQueue = [];
    this.mediumPriorityQueue = [];
    this.lowPriorityQueue = [];
    if (import.meta.env.DEV) {
      this.debugEntries.clear();
    }
  }

  // Public method to get all request keys
  getRequestKeys(): string[] {
    return Array.from(this.requests.keys());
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
      executingKeys: Array.from(this.requests.keys()),
      pendingKeys: Array.from(this.pendingRequests.keys()),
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
