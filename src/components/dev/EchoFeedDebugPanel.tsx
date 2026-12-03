/**
 * DEV-only floating Feed lifecycle monitor.
 * Opt-in: localStorage DBG_FEED_PANEL=1 (hidden in ordinary DEV sessions).
 * Consumes __echoDebug / echoFeedDebug snapshots — no pagination side effects.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  getEchoFeedDebugBundle,
  getEchoFeedDebugIncidents,
  getEchoFeedDebugStatusLight,
  subscribeEchoFeedDebug,
  type EchoFeedDebugBundle,
  type EchoFeedDebugEvent,
  type EchoFeedDebugIncident,
  type EchoFeedLifecycleStatus,
} from "../../lib/echoFeedDebug";

const IS_DEV = import.meta.env.DEV;
const PANEL_FLAG = "DBG_FEED_PANEL";

/** Explicit opt-in — panel stays unmounted/hidden unless DBG_FEED_PANEL=1. */
function readPanelFlagEnabled(): boolean {
  try {
    return (
      typeof localStorage !== "undefined" &&
      localStorage.getItem(PANEL_FLAG) === "1"
    );
  } catch {
    return false;
  }
}

function statusColor(status: EchoFeedLifecycleStatus): string {
  switch (status) {
    case "LOADING":
    case "REQUEST_QUEUED":
      return "#2563eb";
    case "NEAR_END":
    case "READY":
      return "#16a34a";
    case "RECOVERING":
      return "#ca8a04";
    case "POTENTIALLY_STALLED":
      return "#dc2626";
    case "EXHAUSTED":
      return "#64748b";
    case "HIDDEN":
    case "NO_FEED":
    default:
      return "#94a3b8";
  }
}

function fmtAgo(t: number | null | undefined, nowMs: number): string {
  if (t == null) return "—";
  const d = Math.max(0, Math.round(nowMs - t));
  if (d < 1000) return `${d}ms`;
  if (d < 60000) return `${(d / 1000).toFixed(1)}s`;
  return `${Math.round(d / 60000)}m`;
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div
      style={{
        display: "flex",
        justifyContent: "space-between",
        gap: 8,
        padding: "2px 0",
        borderBottom: "1px solid rgba(148,163,184,0.15)",
      }}
    >
      <span style={{ color: "#94a3b8", flexShrink: 0 }}>{label}</span>
      <span
        style={{
          color: "#e2e8f0",
          textAlign: "right",
          wordBreak: "break-word",
          fontVariantNumeric: "tabular-nums",
        }}
      >
        {value}
      </span>
    </div>
  );
}

function EventLine({
  ev,
  nowMs,
}: {
  ev: EchoFeedDebugEvent;
  nowMs: number;
}) {
  const detail =
    ev.detail && Object.keys(ev.detail).length > 0
      ? ` ${JSON.stringify(ev.detail)}`
      : "";
  return (
    <div style={{ padding: "3px 0", borderBottom: "1px solid rgba(148,163,184,0.12)" }}>
      <div style={{ color: "#cbd5e1" }}>
        <span style={{ color: "#64748b" }}>{fmtAgo(ev.t, nowMs)}</span>{" "}
        <strong style={{ color: "#f8fafc" }}>{ev.type}</strong>
      </div>
      {detail ? (
        <div
          style={{
            color: "#94a3b8",
            fontSize: 10,
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
          }}
        >
          {detail}
        </div>
      ) : null}
    </div>
  );
}

export default function EchoFeedDebugPanel() {
  const [expanded, setExpanded] = useState(false);
  const [bundle, setBundle] = useState<EchoFeedDebugBundle | null>(null);
  /** Phase 3A: collapsed badge uses light status — no full bundle / layout reads. */
  const [lightStatus, setLightStatus] =
    useState<EchoFeedLifecycleStatus>("NO_FEED");
  const [copyNote, setCopyNote] = useState<string | null>(null);
  const [pos, setPos] = useState({ x: 12, y: 72 });
  const dragRef = useRef<{
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  } | null>(null);
  const expandedRef = useRef(false);
  expandedRef.current = expanded;
  /** Mount/show only when DEV + DBG_FEED_PANEL=1. */
  const panelEnabled = useMemo(
    () => IS_DEV && readPanelFlagEnabled(),
    []
  );

  const refresh = useCallback(() => {
    if (!IS_DEV || !panelEnabled) return;
    const next = getEchoFeedDebugBundle(40);
    setBundle(next);
    setLightStatus(next.status);
  }, [panelEnabled]);

  const refreshLight = useCallback(() => {
    if (!IS_DEV || !panelEnabled) return;
    const light = getEchoFeedDebugStatusLight();
    setLightStatus(light.status);
  }, [panelEnabled]);

  useEffect(() => {
    if (!IS_DEV || !panelEnabled) return;
    // Flag opt-in ⇒ start expanded (same as prior preferredOpen behavior).
    setExpanded(true);
    refresh();
    return subscribeEchoFeedDebug(() => {
      if (expandedRef.current) {
        refresh();
      } else {
        refreshLight();
      }
    });
  }, [panelEnabled, refresh, refreshLight]);

  useEffect(() => {
    if (!IS_DEV || !panelEnabled || !expanded) return;
    // Slow safety tick while open — does not drive feed behavior.
    const id = window.setInterval(refresh, 2000);
    return () => window.clearInterval(id);
  }, [panelEnabled, expanded, refresh]);

  if (!IS_DEV || !panelEnabled) return null;

  const status = expanded ? (bundle?.status ?? lightStatus) : lightStatus;
  const active = bundle?.active ?? null;
  const nowMs =
    typeof performance !== "undefined" && typeof performance.now === "function"
      ? performance.now()
      : Date.now();
  const rm = (bundle?.requests?.requestManager ?? {}) as {
    executingCount?: number;
    pendingCount?: number;
    queued?: { high?: number; medium?: number; low?: number };
    active?: Array<Record<string, unknown>>;
    recent?: Array<Record<string, unknown>>;
  };
  const queued =
    (rm.queued?.high ?? 0) + (rm.queued?.medium ?? 0) + (rm.queued?.low ?? 0);

  const onPointerDown = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest("[data-echo-nodrag]")) return;
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origX: pos.x,
      origY: pos.y,
    };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (!dragRef.current) return;
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    setPos({
      x: Math.max(4, dragRef.current.origX + dx),
      y: Math.max(4, dragRef.current.origY + dy),
    });
  };
  const onPointerUp = () => {
    dragRef.current = null;
  };

  const copySnapshot = async () => {
    const payload = JSON.stringify(getEchoFeedDebugBundle(80), null, 2);
    try {
      await navigator.clipboard.writeText(payload);
      setCopyNote("Copied");
    } catch {
      setCopyNote("Copy failed — use __echoDebug.bundle()");
    }
    window.setTimeout(() => setCopyNote(null), 1600);
  };

  const copyIncidents = async () => {
    const payload = JSON.stringify(
      { capturedAt: new Date().toISOString(), incidents: getEchoFeedDebugIncidents() },
      null,
      2
    );
    try {
      await navigator.clipboard.writeText(payload);
      setCopyNote("Incidents copied");
    } catch {
      setCopyNote("Copy failed — use __echoDebug.incidents()");
    }
    window.setTimeout(() => setCopyNote(null), 1600);
  };

  if (!expanded) {
    return (
      <button
        type="button"
        aria-label="Open feed debug panel"
        onClick={() => {
          setExpanded(true);
          refresh();
          try {
            localStorage.setItem(PANEL_FLAG, "1");
          } catch {
            /* ignore */
          }
        }}
        style={{
          position: "fixed",
          right: 10,
          bottom: 88,
          zIndex: 2147483000,
          width: 44,
          height: 44,
          borderRadius: 999,
          border: "1px solid rgba(148,163,184,0.45)",
          background: "rgba(15,23,42,0.88)",
          color: "#f8fafc",
          fontSize: 11,
          fontWeight: 700,
          boxShadow: "0 4px 16px rgba(0,0,0,0.35)",
          pointerEvents: "auto",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          gap: 2,
          padding: 0,
        }}
      >
        <span
          style={{
            width: 8,
            height: 8,
            borderRadius: 999,
            background: statusColor(status),
          }}
        />
        <span>FD</span>
      </button>
    );
  }

  return (
    <div
      role="dialog"
      aria-label="Feed debug panel"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      style={{
        position: "fixed",
        left: pos.x,
        top: pos.y,
        zIndex: 2147483000,
        width: "min(340px, calc(100vw - 16px))",
        maxHeight: "min(70vh, 520px)",
        display: "flex",
        flexDirection: "column",
        borderRadius: 12,
        border: "1px solid rgba(148,163,184,0.35)",
        background: "rgba(15,23,42,0.94)",
        color: "#e2e8f0",
        fontFamily:
          "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
        fontSize: 11,
        boxShadow: "0 12px 40px rgba(0,0,0,0.45)",
        overflow: "hidden",
        touchAction: "none",
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 8,
          padding: "8px 10px",
          borderBottom: "1px solid rgba(148,163,184,0.25)",
          cursor: "grab",
          background: "rgba(30,41,59,0.9)",
        }}
      >
        <span
          style={{
            width: 10,
            height: 10,
            borderRadius: 999,
            background: statusColor(status),
            flexShrink: 0,
          }}
        />
        <strong style={{ flex: 1, fontSize: 12 }}>Feed monitor</strong>
        <button
          type="button"
          data-echo-nodrag
          onClick={() => {
            refresh();
          }}
          style={chipBtn}
        >
          Refresh
        </button>
        <button
          type="button"
          data-echo-nodrag
          onClick={() => {
            setExpanded(false);
            try {
              localStorage.setItem(PANEL_FLAG, "0");
            } catch {
              /* ignore */
            }
          }}
          style={chipBtn}
        >
          Min
        </button>
      </div>

      <div
        data-echo-nodrag
        style={{
          overflow: "auto",
          padding: "8px 10px 12px",
          WebkitOverflowScrolling: "touch",
          overscrollBehavior: "contain",
        }}
      >
        <div
          style={{
            marginBottom: 8,
            padding: "6px 8px",
            borderRadius: 8,
            background: "rgba(30,41,59,0.85)",
            border: `1px solid ${statusColor(status)}55`,
          }}
        >
          <div style={{ fontWeight: 700, color: statusColor(status) }}>
            {status.replace(/_/g, " ")}
          </div>
          {(bundle?.statusEvidence ?? []).map((e) => (
            <div key={e} style={{ color: "#94a3b8", marginTop: 2 }}>
              · {e}
            </div>
          ))}
        </div>

        <Section title="Active feed">
          <Row label="tab/surface" value={active ? `${active.tabId}/${active.surface}` : "—"} />
          <Row label="feedId" value={active?.feedId ?? "—"} />
          <Row label="visible" value={String(active?.visible ?? false)} />
          <Row
            label="filter"
            value={
              active?.filter
                ? JSON.stringify(active.filter)
                : "—"
            }
          />
          <Row label="items" value={active?.itemsLength ?? "—"} />
          <Row
            label="backend count"
            value={
              active?.lastBackendCount == null
                ? "—"
                : `${active.lastBackendCount}${
                    active.lastBackendCountAuthoritative === false
                      ? " (est.)"
                      : " (auth)"
                  }`
            }
          />
          <Row label="hasMore" value={String(active?.hasMore ?? "—")} />
          <Row label="offset" value={active?.offset ?? "—"} />
          <Row label="generation" value={active?.loadGeneration ?? "—"} />
          <Row
            label="soft refresh"
            value={String(active?.softRefreshInFlight ?? false)}
          />
          <Row
            label="inFlight offsets"
            value={
              active
                ? `${active.inFlightOffsetCount} [${active.inFlightOffsets.join(", ")}]`
                : "—"
            }
          />
          <Row
            label="lease"
            value={
              active?.loadingLeaseOwnerGeneration == null
                ? "none"
                : `gen ${active.loadingLeaseOwnerGeneration}`
            }
          />
          <Row label="noGrowth" value={String(active?.noGrowthBlocked ?? false)} />
          <Row label="expecting" value={String(active?.expectingPage ?? false)} />
          <Row label="isLoadingMore" value={String(active?.isLoadingMore ?? false)} />
          <Row label="footer" value={active?.footer ?? "—"} />
          <Row label="sentinel" value={String(active?.sentinelPresent ?? false)} />
          <Row label="observer" value={String(active?.observerAttached ?? false)} />
          <Row label="near end" value={String(active?.sentinelNearEnd ?? false)} />
          <Row
            label="last IO"
            value={fmtAgo(active?.lastObserverEventAt, nowMs)}
          />
          <Row label="last rearm" value={fmtAgo(active?.lastRearmAt, nowMs)} />
          <Row
            label="last page"
            value={
              active
                ? `consumed=${active.lastPageConsumedOffset ?? "—"} delivered=${active.lastPageDeliveredCount ?? "—"}`
                : "—"
            }
          />
          <Row
            label="bottom Δ"
            value={
              active?.bottomDistancePx == null
                ? "—"
                : `${active.bottomDistancePx}px`
            }
          />
        </Section>

        <Section title="Requests (sanitized)">
          <Row label="executing" value={rm.executingCount ?? 0} />
          <Row label="queued" value={queued} />
          <Row label="pending map" value={rm.pendingCount ?? 0} />
          <Row
            label="feedRpc in-flight"
            value={String(bundle?.requests?.feedRpcInFlightCount ?? 0)}
          />
          {(rm.active ?? []).slice(0, 4).map((e, i) => (
            <div
              key={`a-${i}`}
              style={{
                marginTop: 4,
                padding: 6,
                borderRadius: 6,
                background: "rgba(37,99,235,0.12)",
              }}
            >
              <div>{String(e.status)} · {String(e.key)}</div>
              <div style={{ color: "#94a3b8" }}>
                wait={String(e.queueWaitMs ?? "—")}ms exec={String(e.executionMs ?? "—")}ms
                shared={String(e.sharedHits ?? 0)}
              </div>
            </div>
          ))}
          {(rm.recent ?? []).slice(-3).map((e, i) => (
            <div
              key={`r-${i}`}
              style={{
                marginTop: 4,
                padding: 6,
                borderRadius: 6,
                background: "rgba(100,116,139,0.15)",
              }}
            >
              <div>
                recent {String(e.status)} · {String(e.key)}
              </div>
              <div style={{ color: "#94a3b8" }}>
                exec={String(e.executionMs ?? "—")}ms
              </div>
            </div>
          ))}
        </Section>

        <Section title={`Incidents (${bundle?.incidents?.length ?? 0})`}>
          {(bundle?.incidents ?? []).length === 0 ? (
            <div style={{ color: "#64748b" }}>None yet (stalls confirm after ~500ms)</div>
          ) : (
            (bundle?.incidents ?? []).slice(0, 8).map((inc) => (
              <IncidentCard key={inc.id} inc={inc} />
            ))
          )}
        </Section>

        <Section title="Timeline">
          {(bundle?.events ?? [])
            .slice()
            .reverse()
            .slice(0, 24)
            .map((ev, i) => (
              <EventLine key={`${ev.t}-${ev.type}-${i}`} ev={ev} nowMs={nowMs} />
            ))}
        </Section>

        <Section title="Instances">
          {(bundle?.feeds ?? []).map((f) => (
            <Row
              key={f.feedId}
              label={f.feedId}
              value={`${f.tabId} vis=${String(f.visible)} active=${String(f.active)}`}
            />
          ))}
        </Section>

        <div style={{ display: "flex", gap: 8, marginTop: 10, flexWrap: "wrap" }}>
          <button type="button" data-echo-nodrag onClick={copySnapshot} style={primaryBtn}>
            Copy snapshot
          </button>
          <button type="button" data-echo-nodrag onClick={copyIncidents} style={chipBtn}>
            Copy incidents
          </button>
          <button
            type="button"
            data-echo-nodrag
            onClick={() => {
              window.__echoDebug?.clear();
              refresh();
            }}
            style={chipBtn}
          >
            Clear events
          </button>
        </div>
        {copyNote ? (
          <div style={{ marginTop: 6, color: "#86efac" }}>{copyNote}</div>
        ) : (
          <div style={{ marginTop: 6, color: "#64748b" }}>
            Console: __echoDebug.bundle() / .incidents()
          </div>
        )}
      </div>
    </div>
  );
}

function IncidentCard({ inc }: { inc: EchoFeedDebugIncident }) {
  const dur =
    inc.durationMs != null
      ? `${inc.durationMs}ms`
      : inc.recovered
        ? "—"
        : "ongoing";
  return (
    <div
      style={{
        marginTop: 6,
        padding: 8,
        borderRadius: 8,
        background: inc.recovered
          ? "rgba(100,116,139,0.18)"
          : "rgba(220,38,38,0.18)",
        border: `1px solid ${
          inc.recovered ? "rgba(148,163,184,0.35)" : "rgba(248,113,113,0.45)"
        }`,
      }}
    >
      <div style={{ fontWeight: 700, color: "#f8fafc" }}>
        {inc.recovered ? "RECOVERED" : "ONGOING"} · {dur}
      </div>
      <div style={{ color: "#fecaca", marginTop: 2 }}>{inc.reason}</div>
      <div style={{ color: "#94a3b8", marginTop: 2 }}>
        {inc.tabId}/{inc.surface} · {inc.feedId}
      </div>
      <div style={{ color: "#64748b", marginTop: 2, fontSize: 10 }}>
        {inc.startedAt}
        {inc.endedAt ? ` → ${inc.endedAt}` : ""}
      </div>
      <div style={{ color: "#94a3b8", marginTop: 2, fontSize: 10 }}>
        off={inc.summary.offset} items={inc.summary.itemsLength} obs=
        {String(inc.summary.observerAttached)} expect=
        {String(inc.summary.expectingPage)} footer={inc.summary.footer}
      </div>
    </div>
  );
}

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div style={{ marginBottom: 10 }}>
      <div
        style={{
          fontSize: 10,
          letterSpacing: 0.04,
          textTransform: "uppercase",
          color: "#64748b",
          marginBottom: 4,
        }}
      >
        {title}
      </div>
      {children}
    </div>
  );
}

const chipBtn: React.CSSProperties = {
  border: "1px solid rgba(148,163,184,0.35)",
  background: "rgba(51,65,85,0.8)",
  color: "#e2e8f0",
  borderRadius: 6,
  padding: "4px 8px",
  fontSize: 11,
  cursor: "pointer",
};

const primaryBtn: React.CSSProperties = {
  ...chipBtn,
  background: "rgba(37,99,235,0.85)",
  borderColor: "rgba(96,165,250,0.5)",
  flex: 1,
};
