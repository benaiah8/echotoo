/**
 * Public links page for Instagram and TikTok in-app browsers.
 * Plain anchors only. No store redirects and no custom URL schemes.
 * Document SEO is owned by PublicDocumentSeo (Phase 2C).
 */
import { type ReactNode } from "react";
import {
  PiAppleLogo,
  PiArrowSquareOut,
  PiGlobe,
  PiHeart,
  PiGooglePlayLogo,
} from "react-icons/pi";
import { getOwlLogoPath } from "../lib/assets";
import { PUBLIC_LINKS } from "../lib/publicLinks";
import { Paths } from "../router/Paths";

const GLASS =
  "border border-white/15 bg-[#16161a]/85 shadow-[0_10px_28px_-18px_rgba(0,0,0,0.9)] backdrop-blur-md supports-[backdrop-filter]:bg-[#121214]/58";

const FOCUS =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F7D047]";

const TILE =
  "flex min-h-[8.5rem] min-w-0 flex-col items-center justify-center gap-1 rounded-2xl px-2.5 py-4 text-center";

const TILE_MOTION =
  "touch-manipulation transition-[border-color,transform] duration-150 motion-reduce:transition-none motion-reduce:hover:transform-none hover:-translate-y-0.5 active:scale-[0.99]";

function SectionHeading({ id, children }: { id: string; children: string }) {
  return (
    <h2
      id={id}
      className="mb-3 text-center text-[11px] font-semibold uppercase tracking-[0.2em] text-white/50"
    >
      {children}
    </h2>
  );
}

function TileLink({
  href,
  label,
  hint,
  ariaLabel,
  icon,
  surface,
}: {
  href: string;
  label: string;
  hint?: string;
  ariaLabel: string;
  icon: ReactNode;
  surface: string;
}) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={[TILE, TILE_MOTION, GLASS, FOCUS, surface].join(" ")}
      aria-label={ariaLabel}
    >
      {icon}
      <span className="text-[13px] font-semibold leading-tight text-white">{label}</span>
      <span
        className={`text-[11px] leading-none ${hint ? "text-white/55" : "invisible"}`}
        aria-hidden={hint ? undefined : true}
      >
        {hint ?? "Android"}
      </span>
    </a>
  );
}

export default function LinksPage() {
  return (
    <div
      className="relative min-h-dvh overflow-x-hidden bg-[#0b0b0c] text-white"
      data-echotoo-links-page="true"
    >
      <div
        className="pointer-events-none absolute inset-0 overflow-hidden"
        aria-hidden
      >
        <div
          className="absolute left-1/2 top-0 h-64 w-[36rem] -translate-x-1/2"
          style={{
            background:
              "radial-gradient(ellipse at 50% 0%, rgba(247,208,71,0.16), transparent 68%)",
          }}
        />
        <svg
          className="absolute left-1/2 top-[-4%] h-[140%] w-[140%] max-w-none -translate-x-1/2"
          viewBox="0 0 800 1100"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
        >
          <ellipse
            cx="400"
            cy="210"
            rx="250"
            ry="96"
            stroke="rgba(247,208,71,0.16)"
            strokeWidth="1"
          />
          <ellipse
            cx="400"
            cy="210"
            rx="340"
            ry="150"
            stroke="rgba(255,255,255,0.06)"
            strokeWidth="1"
          />
          <ellipse
            cx="400"
            cy="210"
            rx="430"
            ry="214"
            stroke="rgba(247,208,71,0.08)"
            strokeWidth="1"
          />
          <path
            d="M-20 620C120 540 220 700 400 640C580 580 680 760 840 680"
            stroke="rgba(247,208,71,0.09)"
            strokeWidth="1.25"
          />
          <path
            d="M-40 760C140 680 250 860 420 790C590 720 690 900 860 820"
            stroke="rgba(255,255,255,0.05)"
            strokeWidth="1"
          />
          <path
            d="M80 980C220 900 340 1040 520 960C680 890 740 1020 900 960"
            stroke="rgba(247,208,71,0.06)"
            strokeWidth="1"
          />
        </svg>
      </div>

      <main
        className="relative mx-auto flex w-full max-w-[26rem] flex-col px-4 sm:max-w-md sm:px-6 lg:max-w-lg"
        style={{
          paddingTop: "max(1.25rem, env(safe-area-inset-top))",
          paddingBottom: "max(1.75rem, env(safe-area-inset-bottom))",
        }}
      >
        <header className="flex flex-col items-center px-2 text-center">
          <img
            src={getOwlLogoPath()}
            alt="EchoToo"
            width={72}
            height={85}
            className="h-[4.5rem] w-auto"
            draggable={false}
          />
          <p className="mt-3 text-[13px] font-semibold uppercase tracking-[0.34em] text-[#F7D047]">
            EchoToo
          </p>
          <h1 className="mt-2 max-w-[18rem] text-[14px] leading-snug text-white/70">
            Find plans. Find people.
          </h1>
        </header>

        <section className="mt-8" aria-labelledby="links-get-the-app">
          <SectionHeading id="links-get-the-app">GET THE APP</SectionHeading>
          <div
            className={
              __ECHOTOO_IOS_BUILD__
                ? "grid grid-cols-1 gap-2.5"
                : "grid grid-cols-2 gap-2.5"
            }
          >
            {!__ECHOTOO_IOS_BUILD__ ? (
              <TileLink
                href={PUBLIC_LINKS.playStore}
                label="Google Play"
                hint="Android"
                ariaLabel="Google Play, Android"
                surface="bg-[linear-gradient(165deg,rgba(247,208,71,0.16),rgba(255,255,255,0.03))] hover:border-[#F7D047]/40"
                icon={
                  <span
                    className="mb-1 flex h-12 w-12 items-center justify-center rounded-2xl border border-[#F7D047]/30 bg-[#F7D047]/12 text-[#F7D047]"
                    aria-hidden
                  >
                    <PiGooglePlayLogo className="h-7 w-7" />
                  </span>
                }
              />
            ) : null}
            <TileLink
              href={PUBLIC_LINKS.appStore}
              label="App Store"
              hint="iPhone"
              ariaLabel="App Store, iPhone"
              surface="bg-[linear-gradient(165deg,rgba(255,255,255,0.1),rgba(255,255,255,0.03))] hover:border-white/30"
              icon={
                <span
                  className="mb-1 flex h-12 w-12 items-center justify-center rounded-2xl border border-white/20 bg-white/10 text-white"
                  aria-hidden
                >
                  <PiAppleLogo className="h-7 w-7" />
                </span>
              }
            />
          </div>
        </section>

        <section className="mt-8" aria-labelledby="links-follow-us">
          <SectionHeading id="links-follow-us">FOLLOW US</SectionHeading>
          <div className="grid grid-cols-2 gap-2.5">
            <TileLink
              href={PUBLIC_LINKS.instagram}
              label="Instagram"
              ariaLabel="Instagram"
              surface="bg-[linear-gradient(165deg,rgba(131,58,180,0.16),rgba(253,29,29,0.06)_48%,rgba(252,176,69,0.08))] hover:border-white/25"
              icon={
                <img
                  src="/instagram-icon.svg"
                  alt=""
                  className="mb-1 h-12 w-12"
                  draggable={false}
                />
              }
            />
            <TileLink
              href={PUBLIC_LINKS.tiktok}
              label="TikTok"
              ariaLabel="TikTok"
              surface="bg-[linear-gradient(165deg,rgba(0,247,239,0.1),rgba(255,0,79,0.08))] hover:border-white/25"
              icon={
                <img
                  src="/Tiktok-icon.svg"
                  alt=""
                  className="mb-1 h-12 w-12 rounded-full ring-1 ring-white/30"
                  draggable={false}
                />
              }
            />
          </div>
        </section>

        <section className="mt-8" aria-labelledby="links-explore-more">
          <SectionHeading id="links-explore-more">EXPLORE MORE</SectionHeading>
          <a
            href={PUBLIC_LINKS.website}
            target="_blank"
            rel="noopener noreferrer"
            className={[
              "flex min-h-14 w-full min-w-0 items-center gap-3 rounded-2xl px-3.5 py-3",
              TILE_MOTION,
              GLASS,
              FOCUS,
              "hover:border-[#F7D047]/40",
            ].join(" ")}
            aria-label="Official website"
          >
            <PiGlobe className="h-5 w-5 shrink-0 text-[#F7D047]" aria-hidden />
            <span className="min-w-0 flex-1 text-left">
              <span className="block text-[15px] font-medium leading-tight text-white">
                Official website
              </span>
              <span className="mt-0.5 block text-[12px] leading-tight text-white/50">
                Visit echotoo.com
              </span>
            </span>
            <PiArrowSquareOut className="h-4 w-4 shrink-0 text-white/45" aria-hidden />
          </a>
          <a
            href={Paths.supportEchoToo}
            className={[
              "mt-2.5 flex min-h-14 w-full min-w-0 items-center gap-3 rounded-2xl px-3.5 py-3",
              TILE_MOTION,
              GLASS,
              FOCUS,
              "hover:border-[#F7D047]/40",
            ].join(" ")}
            aria-label="Support EchoToo"
          >
            <PiHeart className="h-5 w-5 shrink-0 text-[#F7D047]" aria-hidden />
            <span className="min-w-0 flex-1 text-left">
              <span className="block text-[15px] font-medium leading-tight text-white">
                Support EchoToo
              </span>
              <span className="mt-0.5 block text-[12px] leading-tight text-white/50">
                Help EchoToo grow
              </span>
            </span>
          </a>
        </section>

        <p className="mt-10 text-center text-[12px] leading-relaxed text-white/45">
          If a store link stays inside this browser, open the page menu and
          choose Open in browser. A store does not open in every in-app
          browser.
        </p>
      </main>
    </div>
  );
}
