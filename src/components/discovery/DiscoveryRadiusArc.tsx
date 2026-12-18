import { useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";
import {
  DISCOVERY_MAX_RADIUS_METERS,
  DISCOVERY_MIN_RADIUS_METERS,
} from "../../lib/discoveryIdentity";
import { clampDiscoveryRadius, formatDiscoveryDistance } from "../../lib/discoveryLocationSelector";

/** One shallow arc. Progress, the thumb, and pointer hits all use this path. */
export const DISCOVERY_RADIUS_TRACK =
  "M 28 58 A 112 30 0 0 1 252 58";

/** Muted rose for the selected distance. Not a warning red. */
export const DISCOVERY_RADIUS_ACCENT = "#c98490";

function ratioFromMeters(meters: number): number {
  const span = DISCOVERY_MAX_RADIUS_METERS - DISCOVERY_MIN_RADIUS_METERS;
  return (clampDiscoveryRadius(meters) - DISCOVERY_MIN_RADIUS_METERS) / span;
}

function metersFromPath(path: SVGPathElement, clientX: number, clientY: number): number {
  const matrix = path.getScreenCTM();
  if (!matrix) return DISCOVERY_MIN_RADIUS_METERS;
  const point = path.ownerSVGElement?.createSVGPoint();
  if (!point) return DISCOVERY_MIN_RADIUS_METERS;
  point.x = clientX;
  point.y = clientY;
  const local = point.matrixTransform(matrix.inverse());
  const length = path.getTotalLength();
  let bestT = 0;
  let best = Number.POSITIVE_INFINITY;
  const steps = 48;
  for (let index = 0; index <= steps; index += 1) {
    const t = index / steps;
    const sample = path.getPointAtLength(t * length);
    const dx = sample.x - local.x;
    const dy = sample.y - local.y;
    const distance = dx * dx + dy * dy;
    if (distance < best) {
      best = distance;
      bestT = t;
    }
  }
  const span = DISCOVERY_MAX_RADIUS_METERS - DISCOVERY_MIN_RADIUS_METERS;
  return clampDiscoveryRadius(DISCOVERY_MIN_RADIUS_METERS + bestT * span);
}

export function DiscoveryRadiusArc({
  meters,
  countryCode,
  onChange,
  onSettle,
}: {
  meters: number;
  countryCode: string | null;
  onChange: (meters: number) => void;
  /** Fired when a drag or key adjustment finishes. Dragging itself does not settle. */
  onSettle?: (meters: number) => void;
}) {
  const pathRef = useRef<SVGPathElement | null>(null);
  const pointerRef = useRef<number | null>(null);
  const latestRef = useRef(meters);
  latestRef.current = meters;
  const ratio = ratioFromMeters(meters);
  const label = formatDiscoveryDistance(meters, countryCode);
  const [thumb, setThumb] = useState<{ x: number; y: number } | null>(null);

  useLayoutEffect(() => {
    const path = pathRef.current;
    if (!path) return;
    const point = path.getPointAtLength(ratio * path.getTotalLength());
    setThumb({ x: point.x, y: point.y });
  }, [ratio]);

  const move = (event: ReactPointerEvent<SVGSVGElement>) => {
    const path = pathRef.current;
    if (!path) return;
    const next = metersFromPath(path, event.clientX, event.clientY);
    latestRef.current = next;
    onChange(next);
  };

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? 5_000 : 1_000;
    if (event.key === "ArrowRight" || event.key === "ArrowUp") {
      event.preventDefault();
      const next = clampDiscoveryRadius(meters + step);
      latestRef.current = next;
      onChange(next);
      onSettle?.(next);
    } else if (event.key === "ArrowLeft" || event.key === "ArrowDown") {
      event.preventDefault();
      const next = clampDiscoveryRadius(meters - step);
      latestRef.current = next;
      onChange(next);
      onSettle?.(next);
    } else if (event.key === "Home") {
      event.preventDefault();
      latestRef.current = DISCOVERY_MIN_RADIUS_METERS;
      onChange(DISCOVERY_MIN_RADIUS_METERS);
      onSettle?.(DISCOVERY_MIN_RADIUS_METERS);
    } else if (event.key === "End") {
      event.preventDefault();
      latestRef.current = DISCOVERY_MAX_RADIUS_METERS;
      onChange(DISCOVERY_MAX_RADIUS_METERS);
      onSettle?.(DISCOVERY_MAX_RADIUS_METERS);
    }
  };

  return (
    <div
      className="mx-auto w-full max-w-[min(100%,22rem)] touch-none select-none"
      data-discovery-radius="true"
      role="slider"
      tabIndex={0}
      aria-label="Distance"
      aria-valuemin={DISCOVERY_MIN_RADIUS_METERS}
      aria-valuemax={DISCOVERY_MAX_RADIUS_METERS}
      aria-valuenow={clampDiscoveryRadius(meters)}
      aria-valuetext={label}
      onKeyDown={onKeyDown}
      onPointerDown={(event) => event.stopPropagation()}
    >
      <svg
        viewBox="0 0 280 72"
        className="h-16 w-full"
        onPointerDown={(event) => {
          event.stopPropagation();
          pointerRef.current = event.pointerId;
          try {
            event.currentTarget.setPointerCapture(event.pointerId);
          } catch {
            /* Capture is unavailable for some synthetic pointers. The id still tracks the drag. */
          }
          move(event);
        }}
        onPointerMove={(event) => {
          if (pointerRef.current !== event.pointerId) return;
          event.stopPropagation();
          move(event);
        }}
        onPointerUp={(event) => {
          if (pointerRef.current !== event.pointerId) return;
          pointerRef.current = null;
          onSettle?.(latestRef.current);
        }}
        onPointerCancel={(event) => {
          if (pointerRef.current === event.pointerId) pointerRef.current = null;
        }}
      >
        <path
          ref={pathRef}
          d={DISCOVERY_RADIUS_TRACK}
          fill="none"
          stroke="currentColor"
          strokeWidth="6"
          strokeLinecap="round"
          className="text-[var(--text)]/20"
        />
        <path
          d={DISCOVERY_RADIUS_TRACK}
          fill="none"
          stroke={DISCOVERY_RADIUS_ACCENT}
          strokeWidth="6"
          strokeLinecap="round"
          pathLength={1}
          strokeDasharray={`${ratio} 1`}
        />
        {thumb ? (
          <circle cx={thumb.x} cy={thumb.y} r="8" fill={DISCOVERY_RADIUS_ACCENT} stroke="var(--surface)" strokeWidth="2" />
        ) : null}
      </svg>
      <div className="flex justify-between px-1 text-[11px] text-[var(--text)]/55">
        <span>{formatDiscoveryDistance(DISCOVERY_MIN_RADIUS_METERS, countryCode)}</span>
        <span>{formatDiscoveryDistance(DISCOVERY_MAX_RADIUS_METERS, countryCode)}</span>
      </div>
    </div>
  );
}
