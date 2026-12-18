/**
 * Phase 2B / 3C.2 / 4C.1 — marketing website body from shared homepage sections.
 * No app tab tree. Theme/chrome preserved; content from LANDING_HOMEPAGE_*.
 */
import { useEffect, useId, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import {
  PiAppleLogo,
  PiCalendarBlank,
  PiChatCircle,
  PiCompass,
  PiConfetti,
  PiGooglePlayLogo,
  PiMapTrifold,
  PiUsers,
  PiUsersThree,
  PiXBold,
  PiList,
} from "react-icons/pi";
import { getOwlLogoPath } from "../../lib/assets";
import {
  LANDING_BRAND,
  LANDING_FOOTER_POLICY,
  LANDING_H1,
  LANDING_HOMEPAGE_FAQ,
  LANDING_HOMEPAGE_NAV,
  LANDING_HOMEPAGE_SECTIONS,
  LANDING_OPEN_WEB_APP_LABEL,
  LANDING_SOCIAL,
  SUPPORT_EMAIL,
  type LandingHomepageCta,
  type LandingHomepageSection,
  getLandingGeneralMailto,
  resolveLandingHomepageCtaHref,
} from "../../lib/landingMarketingContent";
import { openExternalUrl } from "../../lib/openExternalUrl";
import { isNativeApp } from "../../lib/storage/utils/capacitorDetection";
import {
  APP_STORE_URL,
  PLAY_STORE_URL,
  hasAppStoreUrl,
  hasPlayStoreUrl,
} from "../../lib/storeLinks";
import {
  WEB_APP_HOME_PATH,
  clearWebWebsiteIntent,
} from "../../lib/webAppRouting";
import "./landingMarketing.css";

/** Real product screenshots (marketing). */
const HERO_SHOTS = {
  feed: "/marketing/hero-home-feed.png",
  people: "/marketing/hero-people.png",
  event: "/marketing/hero-event-detail.png",
} as const;

const BLOCK_ICONS: Record<string, ReactNode> = {
  events: <PiConfetti className="text-xl" aria-hidden />,
  posts: <PiMapTrifold className="text-xl" aria-hidden />,
  duo: <PiUsers className="text-xl" aria-hidden />,
  "group-up": <PiUsersThree className="text-xl" aria-hidden />,
  "open-plans": <PiCalendarBlank className="text-xl" aria-hidden />,
  messaging: <PiChatCircle className="text-xl" aria-hidden />,
  "safety-note": <PiCompass className="text-xl" aria-hidden />,
};

function useLandingReveals(enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const nodes = document.querySelectorAll<HTMLElement>("[data-landing-reveal]");
    if (reduce) {
      nodes.forEach((el) => el.classList.add("is-visible"));
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-visible");
            io.unobserve(entry.target);
          }
        }
      },
      { rootMargin: "0px 0px -8% 0px", threshold: 0.12 }
    );
    nodes.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [enabled]);
}

function StoreButtons({ className = "" }: { className?: string }) {
  if (__ECHOTOO_IOS_BUILD__ || isNativeApp()) return null;
  return (
    <div className={`landing-store-row ${className}`.trim()}>
      {hasAppStoreUrl() ? (
        <button
          type="button"
          onClick={() => void openExternalUrl(APP_STORE_URL)}
          className="landing-btn landing-btn-secondary"
        >
          <PiAppleLogo className="text-lg" aria-hidden />
          App Store
        </button>
      ) : null}
      {hasPlayStoreUrl() ? (
        <button
          type="button"
          onClick={() => void openExternalUrl(PLAY_STORE_URL)}
          className="landing-btn landing-btn-secondary"
        >
          <PiGooglePlayLogo className="text-lg" aria-hidden />
          Google Play
        </button>
      ) : null}
    </div>
  );
}

function DeviceFrame({
  src,
  className = "",
  eager = false,
}: {
  src: string;
  className?: string;
  eager?: boolean;
}) {
  return (
    <div className={`landing-device ${className}`.trim()} aria-hidden>
      <div className="landing-device-bezel">
        <img
          src={src}
          alt=""
          width={390}
          height={844}
          className="landing-device-shot"
          loading={eager ? "eager" : "lazy"}
          decoding="async"
          {...(eager ? { fetchPriority: "high" as const } : {})}
          draggable={false}
        />
      </div>
    </div>
  );
}

function PhoneMockup() {
  return (
    <div className="landing-phone mx-auto" aria-hidden>
      <div className="landing-phone-glow" />
      <div className="relative z-[1] flex h-full flex-col overflow-hidden rounded-[1.55rem]">
        <img
          src={HERO_SHOTS.feed}
          alt=""
          width={390}
          height={844}
          className="h-full w-full object-cover object-top"
          loading="lazy"
          decoding="async"
          draggable={false}
        />
      </div>
    </div>
  );
}

function OpenWebAppButton({
  label = LANDING_OPEN_WEB_APP_LABEL,
  className = "landing-btn landing-btn-primary",
}: {
  label?: string;
  className?: string;
}) {
  return (
    <Link
      to={WEB_APP_HOME_PATH}
      onClick={() => clearWebWebsiteIntent()}
      className={className}
    >
      {label}
    </Link>
  );
}

function HomepageCtaControl({ cta }: { cta: LandingHomepageCta }) {
  const href = resolveLandingHomepageCtaHref(cta);
  if (!href) return null;

  if (href === "/app" || cta.href === "/app") {
    return <OpenWebAppButton label={cta.label} />;
  }

  if (href.startsWith("mailto:") || href.startsWith("http")) {
    return (
      <button
        type="button"
        onClick={() => void openExternalUrl(href)}
        className="landing-btn landing-btn-secondary"
      >
        {cta.label}
      </button>
    );
  }

  if (href.startsWith("#")) {
    return (
      <a href={href} className="landing-btn landing-btn-secondary">
        {cta.label}
      </a>
    );
  }

  if (href.startsWith("/")) {
    return (
      <Link to={href} className="landing-btn landing-btn-secondary">
        {cta.label}
      </Link>
    );
  }

  return null;
}

function sectionToneClass(index: number): string {
  return index % 2 === 1
    ? "landing-section-tone px-4 py-16 sm:px-6 sm:py-20"
    : "landing-section-tone-alt px-4 py-16 sm:px-6 sm:py-20";
}

function HeroSection({ section }: { section: LandingHomepageSection }) {
  const primaryCta =
    section.ctas.find((cta) => cta.href === "/app") ?? section.ctas[0];
  const headlineLines = LANDING_H1.split(/(?<=\.)\s+/).filter(Boolean);

  return (
    <section
      id={section.id}
      className="landing-hero"
      aria-labelledby="landing-hero-heading"
    >
      <div className="landing-hero-inner landing-reveal is-visible">
        <div className="landing-hero-copy">
          <p className="landing-kicker">{LANDING_BRAND}</p>
          <h1 id="landing-hero-heading" className="landing-hero-h1">
            {headlineLines.map((line, index) => (
              <span key={line} className="landing-hero-h1-line">
                {index > 0 ? <br /> : null}
                {line}
              </span>
            ))}
          </h1>
          <p className="landing-hero-support">{section.support}</p>
          <div className="landing-hero-ctas">
            <OpenWebAppButton
              label={primaryCta?.label}
              className="landing-btn landing-btn-primary landing-btn-editorial"
            />
            <StoreButtons />
          </div>
        </div>
        <div className="landing-hero-visual">
          <DeviceFrame src={HERO_SHOTS.feed} className="landing-hero-device" eager />
        </div>
      </div>
    </section>
  );
}

function DiscoverStorySection({
  section,
}: {
  section: LandingHomepageSection;
}) {
  const headingId = `${section.id}-heading`;

  return (
    <section
      id={section.id}
      className="landing-story"
      aria-labelledby={headingId}
    >
      <div className="landing-chapter" aria-hidden>
        <span className="landing-echo-ring" />
      </div>

      <div
        className="landing-poster landing-reveal"
        data-landing-reveal
      >
        <div className="landing-poster-copy">
          <p className="landing-kicker landing-kicker-on-cream">Home Feed</p>
          <h2 id={headingId} className="landing-poster-h2">
            {section.heading}
          </h2>
          {section.support ? (
            <p className="landing-poster-support">{section.support}</p>
          ) : null}

          {section.blocks.length > 0 ? (
            <div className="landing-poster-points">
              {section.blocks.map((block) => (
                <div key={block.id} id={`${section.id}-${block.id}`}>
                  <h3 className="landing-poster-point-title">{block.heading}</h3>
                  <p className="landing-poster-point-body">{block.body}</p>
                </div>
              ))}
            </div>
          ) : null}

          {section.ctas.length > 0 ? (
            <div className="landing-poster-ctas">
              {section.ctas.map((cta) => (
                <HomepageCtaControl key={cta.id} cta={cta} />
              ))}
            </div>
          ) : null}
        </div>

        <div className="landing-poster-visual">
          <DeviceFrame
            src={HERO_SHOTS.feed}
            className="landing-poster-device"
          />
        </div>
      </div>
    </section>
  );
}

function DownloadSection({
  section,
  toneClass,
}: {
  section: LandingHomepageSection;
  toneClass: string;
}) {
  const headingId = `${section.id}-heading`;
  return (
    <section
      id={section.id}
      className={toneClass}
      aria-labelledby={headingId}
    >
      <div className="mx-auto grid max-w-6xl items-center gap-10 lg:grid-cols-2">
        <div
          className="landing-reveal order-2 text-center lg:order-1"
          data-landing-reveal
        >
          <div className="mx-auto flex justify-center">
            <PhoneMockup />
          </div>
        </div>
        <div
          className="landing-reveal order-1 text-center lg:order-2 lg:text-left"
          data-landing-reveal
        >
          <h2
            id={headingId}
            className="landing-display text-3xl font-bold tracking-tight sm:text-4xl"
          >
            {section.heading}
          </h2>
          {section.support ? (
            <p className="mx-auto mt-3 max-w-lg text-base text-white/72 lg:mx-0">
              {section.support}
            </p>
          ) : null}
          <div className="landing-cta-stack landing-cta-stack-row landing-cta-stack-start mt-8">
            <OpenWebAppButton />
            <StoreButtons />
          </div>
        </div>
      </div>
    </section>
  );
}

function FaqSection({
  section,
  toneClass,
}: {
  section: LandingHomepageSection;
  toneClass: string;
}) {
  const headingId = `${section.id}-heading`;
  return (
    <section
      id={section.id}
      className={toneClass}
      aria-labelledby={headingId}
    >
      <div className="mx-auto max-w-3xl">
        <h2
          id={headingId}
          className="landing-display landing-reveal text-3xl font-bold tracking-tight sm:text-4xl"
          data-landing-reveal
        >
          {section.heading}
        </h2>
        <div className="mt-8 space-y-3">
          {LANDING_HOMEPAGE_FAQ.map((item) => (
            <details
              key={item.q}
              className="landing-reveal landing-glass group rounded-2xl px-4 py-1 open:pb-4"
              data-landing-reveal
            >
              <summary className="cursor-pointer list-none py-4 text-left text-base font-semibold tracking-tight marker:content-none [&::-webkit-details-marker]:hidden">
                <span className="flex items-start justify-between gap-3">
                  {item.q}
                  <span className="mt-0.5 text-white/40 transition group-open:rotate-45">
                    +
                  </span>
                </span>
              </summary>
              <p className="pr-6 text-sm leading-relaxed text-white/72">
                {item.a}
              </p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}

function AboutSection({
  section,
  toneClass,
}: {
  section: LandingHomepageSection;
  toneClass: string;
}) {
  const headingId = `${section.id}-heading`;
  const safety = section.blocks.find((b) => b.id === "safety-note");
  const contactBlocks = section.blocks.filter((b) =>
    b.id.startsWith("contact-")
  );
  const policyCtas = section.ctas.filter((c) => c.href?.startsWith("/"));
  const mailtoCtas = section.ctas.filter((c) =>
    c.hrefRef?.startsWith("mailto")
  );

  return (
    <section
      id={section.id}
      className={toneClass}
      aria-labelledby={headingId}
    >
      <div className="mx-auto max-w-6xl">
        <div className="landing-reveal mb-8 max-w-2xl" data-landing-reveal>
          <h2
            id={headingId}
            className="landing-display text-3xl font-bold tracking-tight sm:text-4xl"
          >
            {section.heading}
          </h2>
          {section.support ? (
            <p className="mt-3 text-base text-white/72">{section.support}</p>
          ) : null}
        </div>

        {safety ? (
          <article
            className="landing-reveal landing-glass mb-6 rounded-3xl p-5"
            data-landing-reveal
            id={`${section.id}-${safety.id}`}
          >
            <div className="mb-3 inline-flex h-11 w-11 items-center justify-center rounded-xl border border-white/10 bg-[rgba(247,208,71,0.08)] text-[var(--brand)]">
              {BLOCK_ICONS[safety.id]}
            </div>
            <h3 className="text-lg font-semibold tracking-tight">
              {safety.heading}
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-white/72">
              {safety.body}
            </p>
            {policyCtas.length > 0 ? (
              <div className="mt-4 flex flex-wrap gap-2">
                {policyCtas.map((cta) => (
                  <HomepageCtaControl key={cta.id} cta={cta} />
                ))}
              </div>
            ) : null}
          </article>
        ) : null}

        <div className="grid gap-4 sm:grid-cols-3">
          {contactBlocks.map((block, index) => {
            const mailto = mailtoCtas[index];
            return (
              <article
                key={block.id}
                id={`${section.id}-${block.id}`}
                className="landing-reveal landing-glass flex flex-col rounded-3xl p-5"
                data-landing-reveal
              >
                <h3 className="text-lg font-semibold tracking-tight">
                  {block.heading}
                </h3>
                <p className="mt-2 flex-1 text-sm leading-relaxed text-white/72">
                  {block.body}
                </p>
                {mailto ? (
                  <div className="mt-5">
                    <HomepageCtaControl cta={mailto} />
                  </div>
                ) : null}
              </article>
            );
          })}
        </div>

        <p className="mt-6 text-sm text-white/55">
          Contact email:{" "}
          <button
            type="button"
            className="font-medium text-[var(--brand)] underline-offset-2 hover:underline"
            onClick={() => void openExternalUrl(getLandingGeneralMailto())}
          >
            {SUPPORT_EMAIL}
          </button>
        </p>
      </div>
    </section>
  );
}

function ContentSection({
  section,
  index,
}: {
  section: LandingHomepageSection;
  index: number;
}) {
  const toneClass = sectionToneClass(index);
  const headingId = `${section.id}-heading`;

  if (section.usesSiteH1) return <HeroSection section={section} />;
  if (section.id === "discover") {
    return <DiscoverStorySection section={section} />;
  }
  if (section.id === "download") {
    return <DownloadSection section={section} toneClass={toneClass} />;
  }
  if (section.id === "faq") {
    return <FaqSection section={section} toneClass={toneClass} />;
  }
  if (section.id === "about") {
    return <AboutSection section={section} toneClass={toneClass} />;
  }

  const isWho = section.id === "who";

  return (
    <section
      id={section.id}
      className={toneClass}
      aria-labelledby={headingId}
    >
      <div className="mx-auto max-w-6xl">
        <div
          className={`landing-reveal mb-10 max-w-2xl${
            isWho ? " landing-glass overflow-hidden rounded-[2rem] p-6 sm:p-10 mb-0" : ""
          }`}
          data-landing-reveal
        >
          <h2
            id={headingId}
            className="landing-display text-3xl font-bold tracking-tight sm:text-4xl"
          >
            {section.heading}
          </h2>
          {section.support ? (
            <p className="mt-3 text-base text-white/72">{section.support}</p>
          ) : null}

          {section.listItems.length > 0 ? (
            <ul className="mt-8 grid gap-3 sm:grid-cols-2">
              {section.listItems.map((item) => (
                <li
                  key={item}
                  className="rounded-2xl border border-white/[0.08] bg-black/20 px-4 py-3.5 text-sm leading-relaxed text-white/82"
                >
                  {item}
                </li>
              ))}
            </ul>
          ) : null}
        </div>

        {section.blocks.length > 0 ? (
          <div
            className={`grid gap-4 ${
              section.blocks.length >= 3
                ? "sm:grid-cols-2 lg:grid-cols-3"
                : "sm:grid-cols-2"
            }${isWho ? " mt-6" : ""}`}
          >
            {section.blocks.map((block) => (
              <article
                key={block.id}
                id={`${section.id}-${block.id}`}
                className="landing-reveal landing-glass group rounded-3xl p-5 transition duration-200 hover:-translate-y-0.5 hover:border-[var(--brand)]/35"
                data-landing-reveal
              >
                {BLOCK_ICONS[block.id] ? (
                  <div className="mb-4 inline-flex h-11 w-11 items-center justify-center rounded-xl border border-white/10 bg-[rgba(247,208,71,0.08)] text-[var(--brand)] transition group-hover:border-[var(--brand)]/30">
                    {BLOCK_ICONS[block.id]}
                  </div>
                ) : null}
                <h3 className="text-lg font-semibold tracking-tight">
                  {block.heading}
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-white/72">
                  {block.body}
                </p>
              </article>
            ))}
          </div>
        ) : null}

        {section.ctas.length > 0 ? (
          <div className="landing-cta-stack landing-cta-stack-row mt-8">
            {section.ctas.map((cta) => (
              <HomepageCtaControl key={cta.id} cta={cta} />
            ))}
          </div>
        ) : null}
      </div>
    </section>
  );
}

export default function MarketingLandingView() {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuId = useId();
  useLandingReveals(true);

  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [menuOpen]);

  return (
    <div className="landing-marketing min-h-dvh" data-echotoo-landing="true">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-[60] focus:rounded-lg focus:bg-[var(--brand)] focus:px-3 focus:py-2 focus:text-[var(--brand-ink)]"
      >
        Skip to content
      </a>

      <header className="landing-site-header sticky top-0 z-50">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-2.5 sm:px-6">
          <a
            href="#top"
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full"
            aria-label={`${LANDING_BRAND} home`}
          >
            <img
              src={getOwlLogoPath()}
              alt=""
              width={36}
              height={36}
              className="object-contain"
              draggable={false}
            />
          </a>

          <nav
            className="landing-site-header-nav hidden items-center gap-1 md:flex"
            aria-label="Marketing"
          >
            {LANDING_HOMEPAGE_NAV.map((item) => (
              <a
                key={item.href}
                href={item.href}
                className="rounded-lg px-3 py-2 text-sm font-medium text-white/70 transition hover:bg-white/[0.05] hover:text-white"
              >
                {item.label}
              </a>
            ))}
          </nav>

          <div className="landing-header-actions">
            <OpenWebAppButton className="landing-btn landing-btn-primary landing-site-header-cta" />
            <button
              type="button"
              className="landing-btn landing-btn-icon md:hidden"
              aria-expanded={menuOpen}
              aria-controls={menuId}
              aria-label={menuOpen ? "Close menu" : "Open menu"}
              onClick={() => setMenuOpen((v) => !v)}
            >
              {menuOpen ? <PiXBold size={20} /> : <PiList size={20} />}
            </button>
          </div>
        </div>

        {menuOpen ? (
          <div
            id={menuId}
            className="landing-nav-panel border-t border-white/[0.08] px-4 py-3 md:hidden"
          >
            <nav className="flex flex-col gap-1" aria-label="Marketing mobile">
              {LANDING_HOMEPAGE_NAV.map((item) => (
                <a
                  key={item.href}
                  href={item.href}
                  className="rounded-xl px-3 py-3 text-sm font-medium text-white/85 hover:bg-white/[0.05]"
                  onClick={() => setMenuOpen(false)}
                >
                  {item.label}
                </a>
              ))}
            </nav>
          </div>
        ) : null}
      </header>

      <main id="main">
        {LANDING_HOMEPAGE_SECTIONS.map((section, index) => (
          <ContentSection
            key={section.id}
            section={section}
            index={index}
          />
        ))}
      </main>

      <footer className="border-t border-white/[0.08] px-4 py-12 sm:px-6">
        <div className="mx-auto flex max-w-6xl flex-col gap-10">
          <div className="flex flex-col gap-6 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <div className="flex items-center gap-2.5">
                <img
                  src={getOwlLogoPath()}
                  alt=""
                  width={32}
                  height={32}
                  draggable={false}
                />
                <span className="landing-display text-lg font-bold">
                  {LANDING_BRAND}
                </span>
              </div>
              <p className="mt-3 max-w-sm text-sm text-white/60">
                {LANDING_H1}
              </p>
              <StoreButtons className="mt-5" />
            </div>
            <div className="grid gap-8 sm:grid-cols-2">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.14em] text-white/45">
                  Explore
                </p>
                <ul className="mt-3 space-y-2">
                  {LANDING_HOMEPAGE_NAV.map((item) => (
                    <li key={item.href}>
                      <a
                        href={item.href}
                        className="text-sm text-white/70 hover:text-[var(--brand)]"
                      >
                        {item.label}
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.14em] text-white/45">
                  Policies &amp; links
                </p>
                <ul className="mt-3 space-y-2">
                  {LANDING_FOOTER_POLICY.map((item) => (
                    <li key={item.path}>
                      <Link
                        to={item.path}
                        className="text-sm text-white/70 hover:text-[var(--brand)]"
                      >
                        {item.label}
                      </Link>
                    </li>
                  ))}
                  {LANDING_SOCIAL.map((item) => (
                    <li key={item.href}>
                      <button
                        type="button"
                        onClick={() => void openExternalUrl(item.href)}
                        className="text-sm text-white/70 hover:text-[var(--brand)]"
                      >
                        {item.label}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
          <p className="text-xs text-white/40">
            © {new Date().getFullYear()} {LANDING_BRAND}. All rights reserved.
          </p>
        </div>
      </footer>
    </div>
  );
}
