/**
 * Phase 2B — premium marketing website body (no app tab tree).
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
  LANDING_ABOUT_BODY,
  LANDING_ABOUT_HEADING,
  LANDING_AUDIENCES,
  LANDING_BRAND,
  LANDING_FAQ,
  LANDING_FEATURES,
  LANDING_FOOTER_POLICY,
  LANDING_H1,
  LANDING_HERO_SUPPORT,
  LANDING_NAV,
  LANDING_SOCIAL,
  LANDING_STEPS,
  SUPPORT_EMAIL,
  getLandingGeneralMailto,
  getLandingInvestmentMailto,
  getLandingPartnershipMailto,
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

const FEATURE_ICONS: Record<string, ReactNode> = {
  discover: <PiCompass className="text-xl" aria-hidden />,
  duo: <PiUsers className="text-xl" aria-hidden />,
  "group-up": <PiUsersThree className="text-xl" aria-hidden />,
  "open-plans": <PiCalendarBlank className="text-xl" aria-hidden />,
  events: <PiConfetti className="text-xl" aria-hidden />,
  posts: <PiMapTrifold className="text-xl" aria-hidden />,
  messaging: <PiChatCircle className="text-xl" aria-hidden />,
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

function PhoneMockup() {
  return (
    <div className="landing-phone landing-float mx-auto" aria-hidden>
      <div className="landing-phone-glow" />
      <div className="relative z-[1] flex h-full flex-col px-4 pb-5 pt-10">
        <div className="mb-4 flex items-center gap-2">
          <img
            src={getOwlLogoPath()}
            alt=""
            width={28}
            height={28}
            className="object-contain"
            draggable={false}
          />
          <span className="text-xs font-semibold tracking-tight">EchoToo</span>
        </div>
        <div className="mb-3 rounded-2xl border border-[var(--brand)]/25 bg-[rgba(247,208,71,0.1)] px-3 py-3">
          <p className="text-[11px] font-semibold text-[var(--brand)]">Today near you</p>
          <p className="mt-1 text-[12px] leading-snug text-white/85">
            Discover events &amp; posts worth showing up for
          </p>
        </div>
        <div className="grid flex-1 gap-2">
          {["Discover", "Duo", "Group Up", "Open Plans"].map((label) => (
            <div
              key={label}
              className="rounded-xl border border-white/[0.08] bg-white/[0.04] px-3 py-2.5 text-[11px] font-medium text-white/80"
            >
              {label}
            </div>
          ))}
        </div>
        <p className="mt-3 text-center text-[10px] text-white/45">
          Product preview illustration
        </p>
      </div>
    </div>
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

      <header className="sticky top-0 z-50 border-b border-white/[0.06] bg-[rgba(12,12,14,0.82)] backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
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
              className="object-contain drop-shadow-[0_4px_18px_rgba(247,208,71,0.3)]"
              draggable={false}
            />
          </a>

          <nav
            className="hidden items-center gap-1 lg:flex"
            aria-label="Marketing"
          >
            {LANDING_NAV.map((item) => (
              <a
                key={item.href}
                href={item.href}
                className="rounded-full px-3 py-2 text-sm font-medium text-white/70 transition hover:bg-white/[0.05] hover:text-white"
              >
                {item.label}
              </a>
            ))}
          </nav>

          <div className="landing-header-actions">
            <Link
              to={WEB_APP_HOME_PATH}
              onClick={() => clearWebWebsiteIntent()}
              className="landing-btn landing-btn-primary"
            >
              Open Web App
            </Link>
            <button
              type="button"
              className="landing-btn landing-btn-icon lg:hidden"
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
            className="landing-nav-panel border-t border-white/[0.06] px-4 py-3 lg:hidden"
          >
            <nav className="flex flex-col gap-1" aria-label="Marketing mobile">
              {LANDING_NAV.map((item) => (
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
        {/* Hero — phone mockup desktop-only; mobile uses download showcase */}
        <section
          id="top"
          className="relative overflow-hidden px-4 pb-16 pt-10 sm:px-6 sm:pb-20 sm:pt-14"
          aria-labelledby="landing-hero-heading"
        >
          <div className="mx-auto grid max-w-6xl items-center gap-12 lg:grid-cols-[1.15fr_0.85fr]">
            <div className="landing-reveal is-visible text-center lg:text-left">
              <p className="mb-4 text-sm font-semibold uppercase tracking-[0.16em] text-[var(--brand)]/90">
                {LANDING_BRAND}
              </p>
              <h1
                id="landing-hero-heading"
                className="landing-display text-balance text-4xl font-bold leading-[1.08] tracking-tight sm:text-5xl lg:text-[3.35rem]"
              >
                {LANDING_H1}
              </h1>
              <p className="mx-auto mt-5 max-w-xl text-base leading-relaxed text-white/78 sm:text-lg lg:mx-0">
                {LANDING_HERO_SUPPORT}
              </p>
              <div className="landing-cta-stack landing-cta-stack-row landing-cta-stack-start mt-8">
                <Link
                  to={WEB_APP_HOME_PATH}
                  onClick={() => clearWebWebsiteIntent()}
                  className="landing-btn landing-btn-primary"
                >
                  Open Web App
                </Link>
                <StoreButtons />
              </div>
            </div>
            <div className="landing-reveal is-visible hidden justify-end lg:flex">
              <PhoneMockup />
            </div>
          </div>
        </section>

        {/* How it works */}
        <section
          id="how-it-works"
          className="landing-section-tone px-4 py-16 sm:px-6 sm:py-20"
          aria-labelledby="how-heading"
        >
          <div className="mx-auto max-w-6xl">
            <div
              className="landing-reveal mb-10 max-w-2xl"
              data-landing-reveal
            >
              <h2
                id="how-heading"
                className="landing-display text-3xl font-bold tracking-tight sm:text-4xl"
              >
                How EchoToo works
              </h2>
              <p className="mt-3 text-base text-white/72">
                Four simple steps from discovery to showing up in real life.
              </p>
            </div>
            <ol className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {LANDING_STEPS.map((step) => (
                <li
                  key={step.step}
                  className="landing-reveal landing-glass rounded-3xl p-5 shadow-[0_20px_50px_-28px_rgba(0,0,0,0.55)]"
                  data-landing-reveal
                >
                  <span className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-[var(--brand)]/35 bg-[rgba(247,208,71,0.1)] text-sm font-bold text-[var(--brand)]">
                    {step.step}
                  </span>
                  <h3 className="mt-4 text-lg font-semibold tracking-tight">
                    {step.title}
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-white/72">
                    {step.body}
                  </p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* Features */}
        <section
          id="features"
          className="landing-section-tone-alt px-4 py-16 sm:px-6 sm:py-20"
          aria-labelledby="features-heading"
        >
          <div className="mx-auto max-w-6xl">
            <div
              className="landing-reveal mb-10 max-w-2xl"
              data-landing-reveal
            >
              <h2
                id="features-heading"
                className="landing-display text-3xl font-bold tracking-tight sm:text-4xl"
              >
                Features built for going out
              </h2>
              <p className="mt-3 text-base text-white/72">
                Grounded tools for discovery, company, plans, and conversation —
                Events for what’s happening, Posts for what’s worth sharing.
              </p>
            </div>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {LANDING_FEATURES.map((feature) => (
                <article
                  key={feature.id}
                  className="landing-reveal landing-glass group rounded-3xl p-5 transition duration-200 hover:-translate-y-0.5 hover:border-[var(--brand)]/35"
                  data-landing-reveal
                >
                  <div className="mb-4 inline-flex h-11 w-11 items-center justify-center rounded-xl border border-white/10 bg-[rgba(247,208,71,0.08)] text-[var(--brand)] transition group-hover:border-[var(--brand)]/30">
                    {FEATURE_ICONS[feature.id]}
                  </div>
                  <h3 className="text-lg font-semibold tracking-tight">
                    {feature.title}
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-white/72">
                    {feature.body}
                  </p>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* Who it's for */}
        <section
          id="who"
          className="landing-section-tone px-4 py-16 sm:px-6 sm:py-20"
          aria-labelledby="who-heading"
        >
          <div className="mx-auto max-w-6xl">
            <div
              className="landing-reveal landing-glass overflow-hidden rounded-[2rem] p-6 sm:p-10"
              data-landing-reveal
            >
              <h2
                id="who-heading"
                className="landing-display text-3xl font-bold tracking-tight sm:text-4xl"
              >
                Who EchoToo is for
              </h2>
              <p className="mt-3 max-w-2xl text-base text-white/72">
                Inclusive, welcoming spaces for people who want company for real
                life — not another endless feed.
              </p>
              <ul className="mt-8 grid gap-3 sm:grid-cols-2">
                {LANDING_AUDIENCES.map((item) => (
                  <li
                    key={item}
                    className="rounded-2xl border border-white/[0.08] bg-black/20 px-4 py-3.5 text-sm leading-relaxed text-white/82"
                  >
                    {item}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>

        {/* Download showcase — sole phone mockup on mobile */}
        <section
          id="download"
          className="landing-section-tone-alt px-4 py-16 sm:px-6 sm:py-20"
          aria-labelledby="download-heading"
        >
          <div className="mx-auto grid max-w-6xl items-center gap-10 lg:grid-cols-2">
            <div
              className="landing-reveal order-2 text-center lg:order-1"
              data-landing-reveal
            >
              <div className="mx-auto flex justify-center">
                <PhoneMockup />
              </div>
              <p className="mt-4 text-center text-xs text-white/45">
                Illustration using EchoToo branding. Official screenshots may be
                added when available.
              </p>
            </div>
            <div
              className="landing-reveal order-1 text-center lg:order-2 lg:text-left"
              data-landing-reveal
            >
              <h2
                id="download-heading"
                className="landing-display text-3xl font-bold tracking-tight sm:text-4xl"
              >
                Get EchoToo
              </h2>
              <p className="mx-auto mt-3 max-w-lg text-base text-white/72 lg:mx-0">
                Download for iPhone or Android, or open the interactive web app
                right away.
              </p>
              <div className="landing-cta-stack landing-cta-stack-row landing-cta-stack-start mt-8">
                <Link
                  to={WEB_APP_HOME_PATH}
                  onClick={() => clearWebWebsiteIntent()}
                  className="landing-btn landing-btn-primary"
                >
                  Open Web App
                </Link>
                <StoreButtons />
              </div>
            </div>
          </div>
        </section>

        {/* About */}
        <section
          id="about"
          className="px-4 py-16 sm:px-6 sm:py-20"
          aria-labelledby="about-heading"
        >
          <div
            className="landing-reveal mx-auto max-w-3xl text-center"
            data-landing-reveal
          >
            <h2
              id="about-heading"
              className="landing-display text-3xl font-bold tracking-tight sm:text-4xl"
            >
              {LANDING_ABOUT_HEADING}
            </h2>
            <p className="mt-5 text-base leading-relaxed text-white/78 sm:text-lg">
              {LANDING_ABOUT_BODY}
            </p>
          </div>
        </section>

        {/* Contact */}
        <section
          id="contact"
          className="px-4 py-16 sm:px-6 sm:py-20"
          aria-labelledby="contact-heading"
        >
          <div className="mx-auto max-w-6xl">
            <div
              className="landing-reveal mb-8 max-w-2xl"
              data-landing-reveal
            >
              <h2
                id="contact-heading"
                className="landing-display text-3xl font-bold tracking-tight sm:text-4xl"
              >
                Contact &amp; investment interest
              </h2>
              <p className="mt-3 text-base text-white/72">
                Reach the EchoToo team for questions, partnerships, business
                inquiries, or investment interest. We use our verified support
                inbox — no invented contact channels.
              </p>
            </div>
            <div className="grid gap-4 sm:grid-cols-3">
              {[
                {
                  title: "General questions",
                  body: "Product questions, feedback, and everyday support.",
                  cta: "Email support",
                  href: getLandingGeneralMailto(),
                },
                {
                  title: "Partnerships & business",
                  body: "Collaborations, creator conversations, and business inquiries.",
                  cta: "Start a partnership note",
                  href: getLandingPartnershipMailto(),
                },
                {
                  title: "Investment interest",
                  body: "Share investment interest through the same verified inbox with a clear subject line.",
                  cta: "Express investment interest",
                  href: getLandingInvestmentMailto(),
                },
              ].map((card) => (
                <article
                  key={card.title}
                  className="landing-reveal landing-glass flex flex-col rounded-3xl p-5"
                  data-landing-reveal
                >
                  <h3 className="text-lg font-semibold tracking-tight">
                    {card.title}
                  </h3>
                  <p className="mt-2 flex-1 text-sm leading-relaxed text-white/72">
                    {card.body}
                  </p>
                  <button
                    type="button"
                    onClick={() => void openExternalUrl(card.href)}
                    className="landing-btn landing-btn-secondary mt-5 w-full"
                  >
                    {card.cta}
                  </button>
                </article>
              ))}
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

        {/* FAQ */}
        <section
          id="faq"
          className="px-4 py-16 sm:px-6 sm:py-20"
          aria-labelledby="faq-heading"
        >
          <div className="mx-auto max-w-3xl">
            <h2
              id="faq-heading"
              className="landing-display landing-reveal text-3xl font-bold tracking-tight sm:text-4xl"
              data-landing-reveal
            >
              Frequently asked questions
            </h2>
            <div className="mt-8 space-y-3">
              {LANDING_FAQ.map((item) => (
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
      </main>

      <footer className="border-t border-white/[0.06] px-4 py-12 sm:px-6">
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
                Find people. Make plans. Go out.
              </p>
              <StoreButtons className="mt-5" />
            </div>
            <div className="grid gap-8 sm:grid-cols-2">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.14em] text-white/45">
                  Explore
                </p>
                <ul className="mt-3 space-y-2">
                  {LANDING_NAV.map((item) => (
                    <li key={item.href}>
                      <a
                        href={item.href}
                        className="text-sm text-white/70 hover:text-[var(--brand)]"
                      >
                        {item.label}
                      </a>
                    </li>
                  ))}
                  <li>
                    <a
                      href="#faq"
                      className="text-sm text-white/70 hover:text-[var(--brand)]"
                    >
                      FAQ
                    </a>
                  </li>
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
