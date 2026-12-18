/**
 * Phase 2B / 2D.1 / 3C.1 — verified marketing copy + contact helpers.
 * Static copy lives in landingMarketingCopy.json (shared with build-time marketing HTML).
 * Phase 3C.1 adds homepageSections (approved IA) without changing React/prerender consumers yet.
 */

import { Paths } from "../router/Paths";
import { PUBLIC_LINKS } from "./publicLinks";
import { SUPPORT_EMAIL } from "./supportConfig";
import copy from "./landingMarketingCopy.json";

export const LANDING_BRAND = copy.brand;
export const LANDING_H1 = copy.h1;
export const LANDING_HERO_SUPPORT = copy.heroSupport;

/** Homepage document SEO (authoritative; consumed by siteSeo + prerender). */
export const LANDING_SEO = copy.seo;
export const LANDING_SEO_TITLE = copy.seo.title;
export const LANDING_SEO_DESCRIPTION = copy.seo.description;
export const LANDING_ABOUT_HEADING = copy.aboutHeading;
export const LANDING_ABOUT_BODY = copy.aboutBody;
export const LANDING_HOW_HEADING = copy.howHeading;
export const LANDING_HOW_SUPPORT = copy.howSupport;
export const LANDING_FEATURES_HEADING = copy.featuresHeading;
export const LANDING_FEATURES_SUPPORT = copy.featuresSupport;
export const LANDING_AUDIENCES_HEADING = copy.audiencesHeading;
export const LANDING_AUDIENCES_SUPPORT = copy.audiencesSupport;
export const LANDING_FAQ_HEADING = copy.faqHeading;
export const LANDING_DOWNLOAD_HEADING = copy.downloadHeading;
export const LANDING_DOWNLOAD_SUPPORT = copy.downloadSupport;
export const LANDING_OPEN_WEB_APP_LABEL = copy.openWebAppLabel;

export type LandingNavItem = {
  href: string;
  label: string;
};

export const LANDING_NAV: LandingNavItem[] = copy.nav;

export const LANDING_STEPS = copy.steps;

export const LANDING_FEATURES = copy.features;

export const LANDING_AUDIENCES = copy.audiences;

const DOWNLOAD_FAQ_QUESTION = "Where can I download it?";
/** iOS App Store build: avoid Play-specific download FAQ wording. */
const DOWNLOAD_FAQ_IOS_ANSWER =
  "Download EchoToo using the official links on this page, or open the web app directly.";

export const LANDING_FOOTER_POLICY = [
  { path: Paths.support, label: "Support" },
  { path: Paths.privacy, label: "Privacy" },
  { path: Paths.terms, label: "Terms" },
  { path: Paths.communityGuidelines, label: "Guidelines" },
  { path: Paths.links, label: "Links" },
] as const;

/** Prefer verified PUBLIC_LINKS destinations for the React landing. */
export const LANDING_SOCIAL = [
  { href: PUBLIC_LINKS.instagram, label: "Instagram" },
  { href: PUBLIC_LINKS.tiktok, label: "TikTok" },
] as const;

function mailto(subject: string, body?: string): string {
  const q = new URLSearchParams();
  q.set("subject", subject);
  if (body) q.set("body", body);
  return `mailto:${SUPPORT_EMAIL}?${q.toString()}`;
}

export function getLandingGeneralMailto(): string {
  return mailto("EchoToo inquiry");
}

export function getLandingPartnershipMailto(): string {
  return mailto(
    "EchoToo partnership inquiry",
    "Hi EchoToo team,\n\nI'd like to discuss a partnership.\n\n"
  );
}

export function getLandingInvestmentMailto(): string {
  return mailto(
    "EchoToo investment interest",
    "Hi EchoToo team,\n\nI'm interested in learning more about EchoToo from an investment perspective.\n\n"
  );
}

export { SUPPORT_EMAIL };

/* -------------------------------------------------------------------------- */
/* Phase 3C.1 — approved eight-section homepage model (not wired to UI yet)   */
/* -------------------------------------------------------------------------- */

export const LANDING_HOMEPAGE_SECTION_IDS = [
  "top",
  "discover",
  "people",
  "plans",
  "who",
  "download",
  "faq",
  "about",
] as const;

export type LandingHomepageSectionId =
  (typeof LANDING_HOMEPAGE_SECTION_IDS)[number];

export type LandingHomepageHrefRef =
  | "appStore"
  | "playStore"
  | "mailtoGeneral"
  | "mailtoPartnership"
  | "mailtoInvestment";

export type LandingHomepageCta = {
  id: string;
  label: string;
  /** Path, hash, or absolute https URL when known at authoring time. */
  href?: string;
  /** Resolved via verified helpers (store links / support mailto). */
  hrefRef?: LandingHomepageHrefRef;
};

export type LandingHomepageBlock = {
  id: string;
  heading: string;
  body: string;
};

export type LandingHomepageSection = {
  id: LandingHomepageSectionId;
  heading: string;
  /** When true, page H1 comes from LANDING_H1 (section heading may be empty). */
  usesSiteH1: boolean;
  support: string;
  blocks: LandingHomepageBlock[];
  listItems: string[];
  ctas: LandingHomepageCta[];
};

export type LandingHomepageFaqItem = {
  q: string;
  a: string;
};

const homepage = copy.homepage;

export const LANDING_HOMEPAGE_VERSION = homepage.version;

/** Eight-section homepage nav anchors (Phase 3C.2 live). */
export const LANDING_HOMEPAGE_NAV: LandingNavItem[] = homepage.nav;

export const LANDING_HOMEPAGE_SECTIONS: LandingHomepageSection[] =
  homepage.sections as LandingHomepageSection[];

/**
 * Approved FAQ for the eight-section homepage.
 * Exception: iOS App Store builds use DOWNLOAD_FAQ_IOS_ANSWER (no Play-specific copy).
 * Web prerender is always non-iOS and uses homepage.faq as authored.
 */
export const LANDING_HOMEPAGE_FAQ: LandingHomepageFaqItem[] =
  __ECHOTOO_IOS_BUILD__
    ? homepage.faq.map((item) =>
        item.q === DOWNLOAD_FAQ_QUESTION
          ? { ...item, a: DOWNLOAD_FAQ_IOS_ANSWER }
          : item
      )
    : homepage.faq;

/** Live FAQ export — same approved homepage FAQ (Phase 3C.2). */
export const LANDING_FAQ = LANDING_HOMEPAGE_FAQ;

export function getLandingHomepageSection(
  id: LandingHomepageSectionId
): LandingHomepageSection | undefined {
  return LANDING_HOMEPAGE_SECTIONS.find((section) => section.id === id);
}

/** Resolve CTA destinations from verified store / support helpers. */
export function resolveLandingHomepageCtaHref(
  cta: LandingHomepageCta
): string {
  if (cta.hrefRef === "appStore") return PUBLIC_LINKS.appStore;
  if (cta.hrefRef === "playStore") return PUBLIC_LINKS.playStore;
  if (cta.hrefRef === "mailtoGeneral") return getLandingGeneralMailto();
  if (cta.hrefRef === "mailtoPartnership") return getLandingPartnershipMailto();
  if (cta.hrefRef === "mailtoInvestment") return getLandingInvestmentMailto();
  return cta.href ?? "";
}
