/**
 * Canonical People deck empty-state card (Duo / Discover / Plans / Groups New).
 * Same Mine front-frame footprint, edge-card surface, and stack peeks as a
 * real candidate — not a larger independent panel.
 */
import {
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
} from "react";
import {
  PEOPLE_MINE_CARD_RADIUS,
  PEOPLE_MINE_CARD_TRANSFORM_ORIGIN,
  PEOPLE_MINE_DEPTH_SHADOW,
  PEOPLE_MINE_Z_SETTLED,
  computePeopleDiscoverCardMetrics,
  peopleMineCardTransform,
  peopleMineUnseenEdgeRingStyle,
  type PeopleMineStackRole,
} from "../../lib/people/peopleCandidateMediaPresentation";
import { InviteFriendsInline } from "../discovery/InviteFriendsInline";
import {
  presentPeopleDiscoveryEmpty,
  type PeopleEmptyPresentation,
} from "../../lib/discoveryEmpty";
import {
  getDiscoveryLocationState,
  subscribeDiscoveryLocation,
} from "../../lib/discoveryLocation";
import {
  getForegroundDiscoverySnapshot,
  subscribeForegroundDiscovery,
} from "../../lib/discoveryLocationSelector";
import {
  isMatchDeckHostSizeValid,
  resolveMatchDeckHostSize,
  type MatchDeckHostSize,
} from "../../lib/people/matchDeckHostSize";

export type PeopleDeckEmptyKind = "duo" | "discover" | "plans" | "groups_new";

const EMPTY_EMOJI: Record<PeopleDeckEmptyKind, string> = {
  duo: "🤝",
  discover: "✨",
  plans: "🗓️",
  groups_new: "👥",
};

/**
 * Same geometry as MineEdgeNavCards. Light mode uses a soft neutral gray
 * so an empty deck does not read as a bright cream panel.
 */
const PEOPLE_EDGE_CARD_SURFACE_CLASS = [
  "border border-[color-mix(in_oklab,var(--text)_14%,transparent)]",
  "bg-[color-mix(in_oklab,var(--text)_7%,#2a2c31)] text-[var(--text)]",
  "shadow-[0_2px_8px_rgba(0,0,0,0.18)]",
  "app-light:border-black/[0.08] app-light:bg-[#d5d8de] app-light:text-[#1c1d21]",
].join(" ");

const STACK_BACKING_ROLES: Exclude<PeopleMineStackRole, "front">[] = [
  "left",
  "right",
];

export type PeopleDeckEmptyCardProps = {
  kind: PeopleDeckEmptyKind;
  title?: string;
  body?: string;
  ctaLabel?: string;
  onCta?: () => void;
  ctaDisabled?: boolean;
  secondaryLabel?: string;
  onSecondary?: () => void;
  textActionLabel?: string;
  onTextAction?: () => void;
  inviteInline?: boolean;
  discovery?: {
    base: PeopleEmptyPresentation;
    geographic?: boolean;
  };
};

/**
 * Centered empty plate. Decorative layers are pointer-events: none so vertical
 * pull-to-refresh still receives touches over the card surface.
 */
export default function PeopleDeckEmptyCard({
  kind,
  title,
  body,
  ctaLabel,
  onCta,
  ctaDisabled = false,
  secondaryLabel,
  onSecondary,
  textActionLabel,
  onTextAction,
  inviteInline = false,
  discovery,
}: PeopleDeckEmptyCardProps) {
  useSyncExternalStore(subscribeDiscoveryLocation, getDiscoveryLocationState, getDiscoveryLocationState);
  useSyncExternalStore(
    subscribeForegroundDiscovery,
    getForegroundDiscoverySnapshot,
    getForegroundDiscoverySnapshot
  );
  const presented = discovery
    ? presentPeopleDiscoveryEmpty(discovery.base, { geographic: discovery.geographic })
    : {
        title: title ?? "",
        body: body ?? "",
        ctaLabel,
        onCta,
        ctaDisabled,
        secondaryLabel,
        onSecondary,
        textActionLabel,
        onTextAction,
        inviteInline,
      };
  const emoji = EMPTY_EMOJI[kind];
  const showCta = Boolean(presented.ctaLabel && presented.onCta);
  const showSecondary = Boolean(presented.secondaryLabel && presented.onSecondary);
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [hostSize, setHostSize] = useState<MatchDeckHostSize>({ w: 0, h: 0 });

  useLayoutEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    const apply = (w: number, h: number) => {
      setHostSize((prev) => {
        const resolved = resolveMatchDeckHostSize(prev, w, h);
        return resolved.changed ? resolved.next : prev;
      });
    };
    apply(el.clientWidth, el.clientHeight);
    const ro = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const cr = entry.contentRect;
      apply(cr.width, cr.height);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const metrics = useMemo(
    () =>
      computePeopleDiscoverCardMetrics({
        hostW: hostSize.w,
        hostH: hostSize.h,
        reserveInFlowChrome: true,
        distributeVerticalSurplus: true,
        upwardPeekPad: false,
        fullWidthSlide: true,
        chromeProfile: "mine",
      }),
    [hostSize.w, hostSize.h]
  );

  const ready =
    isMatchDeckHostSizeValid(hostSize) &&
    metrics.frameW > 0 &&
    metrics.frameH > 0;

  const hostStyle = {
    ["--people-mine-portrait-w" as string]: ready
      ? `${metrics.portraitW}px`
      : undefined,
    ["--people-mine-portrait-h" as string]: ready
      ? `${metrics.portraitH}px`
      : undefined,
    ["--people-mine-frame-w" as string]: ready
      ? `${metrics.frameW}px`
      : undefined,
    ["--people-mine-frame-h" as string]: ready
      ? `${metrics.frameH}px`
      : undefined,
  } as CSSProperties;

  return (
    <div
      ref={hostRef}
      className="relative flex min-h-0 w-full flex-1 flex-col items-center justify-center"
      data-people-deck-empty="true"
      data-people-deck-empty-kind={kind}
      data-people-deck-carousel-host="true"
      style={hostStyle}
    >
      {ready ? (
        <div
          className="relative shrink-0 overflow-visible"
          data-people-deck-empty-portrait="true"
          data-people-duo-portrait="true"
          style={{
            width: metrics.portraitW,
            height: metrics.portraitH,
            paddingTop: metrics.stackPadY,
            paddingBottom: metrics.stackPadY,
            paddingLeft: metrics.stackPadX,
            paddingRight: metrics.stackPadX,
            boxSizing: "border-box",
          }}
        >
          <div
            className="relative h-full w-full"
            data-people-mine-stack="true"
            data-people-deck-empty-stack="true"
          >
            {STACK_BACKING_ROLES.map((role) => (
              <div
                key={role}
                aria-hidden
                data-people-deck-empty-backing={role}
                data-people-mine-card={role}
                className={[
                  "pointer-events-none absolute left-1/2 top-1/2 h-full w-full overflow-hidden",
                  PEOPLE_EDGE_CARD_SURFACE_CLASS,
                ].join(" ")}
                style={{
                  borderRadius: PEOPLE_MINE_CARD_RADIUS,
                  zIndex: PEOPLE_MINE_Z_SETTLED[role],
                  transformOrigin: PEOPLE_MINE_CARD_TRANSFORM_ORIGIN,
                  transform: peopleMineCardTransform(role),
                  boxShadow: PEOPLE_MINE_DEPTH_SHADOW,
                }}
              />
            ))}

            <div
              className={[
                "absolute left-1/2 top-1/2 flex h-full w-full flex-col items-center justify-center overflow-hidden",
                PEOPLE_EDGE_CARD_SURFACE_CLASS,
              ].join(" ")}
              data-people-deck-empty-plate="true"
              data-people-mine-card="front"
              style={{
                borderRadius: PEOPLE_MINE_CARD_RADIUS,
                zIndex: PEOPLE_MINE_Z_SETTLED.front,
                transformOrigin: PEOPLE_MINE_CARD_TRANSFORM_ORIGIN,
                transform: peopleMineCardTransform("front"),
                boxShadow: PEOPLE_MINE_DEPTH_SHADOW,
              }}
            >
              <div
                aria-hidden
                data-people-mine-unseen-edge="true"
                data-people-deck-empty-edge="true"
                className="absolute inset-0 z-[1]"
                style={peopleMineUnseenEdgeRingStyle(PEOPLE_MINE_CARD_RADIUS)}
              />
              <div
                aria-hidden
                className="pointer-events-none absolute inset-x-4 top-[3px] z-[1] h-px rounded-full"
                style={{
                  background:
                    "linear-gradient(90deg, transparent 0%, color-mix(in oklab, #fff 55%, transparent) 50%, transparent 100%)",
                  opacity: 0.55,
                }}
              />
              <div
                className="relative z-[2] flex max-w-[15.5rem] flex-col items-center px-4 py-4 text-center"
                data-people-deck-empty-content="true"
              >
                <span
                  className="mb-2 select-none leading-none"
                  style={{ fontSize: 30 }}
                  aria-hidden
                >
                  {emoji}
                </span>
                <h2 className="m-0 text-[16px] font-semibold leading-snug tracking-tight">
                  {presented.title}
                </h2>
                <p className="mt-2 m-0 text-[13px] font-medium leading-snug opacity-75">
                  {presented.body}
                </p>
                {showCta ? (
                  <button
                    type="button"
                    data-people-deck-empty-cta="true"
                    disabled={presented.ctaDisabled}
                    onClick={presented.onCta}
                    className={[
                      "mt-3 inline-flex min-h-8 items-center justify-center rounded-full px-3",
                      "bg-[var(--text)] text-[12px] font-semibold text-[var(--bg)] disabled:opacity-60",
                    ].join(" ")}
                  >
                    {presented.ctaLabel}
                  </button>
                ) : null}
                {presented.textActionLabel && presented.onTextAction ? (
                  <button
                    type="button"
                    data-people-deck-empty-text-action="true"
                    onClick={presented.onTextAction}
                    className="mt-2 text-[12px] font-semibold underline-offset-2 hover:underline"
                  >
                    {presented.textActionLabel}
                  </button>
                ) : null}
                {presented.inviteInline ? <InviteFriendsInline /> : null}
                {showSecondary ? (
                  <button
                    type="button"
                    data-people-deck-empty-secondary="true"
                    onClick={() => presented.onSecondary?.()}
                    className="mt-2 inline-flex min-h-8 items-center justify-center px-2 text-[12px] font-semibold underline-offset-2 hover:underline"
                  >
                    {presented.secondaryLabel}
                  </button>
                ) : null}
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
