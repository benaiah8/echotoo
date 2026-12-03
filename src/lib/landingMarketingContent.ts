/**
 * Phase 2B / 2D.1 — verified marketing copy + contact helpers for the public landing page.
 * Static copy lives in landingMarketingCopy.json (shared with build-time marketing HTML).
 */

import { Paths } from "../router/Paths";
import { PUBLIC_LINKS } from "./publicLinks";
import { SUPPORT_EMAIL } from "./supportConfig";
import copy from "./landingMarketingCopy.json";

export const LANDING_BRAND = copy.brand;
export const LANDING_H1 = copy.h1;
export const LANDING_HERO_SUPPORT = copy.heroSupport;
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
const DOWNLOAD_FAQ_WEB_ANSWER =
  "Download EchoToo from the App Store and Google Play using the official links on this page, or open the web app directly.";

export const LANDING_FAQ = __ECHOTOO_IOS_BUILD__
  ? copy.faq
  : copy.faq.map((item) =>
      item.q === DOWNLOAD_FAQ_QUESTION
        ? { ...item, a: DOWNLOAD_FAQ_WEB_ANSWER }
        : item
    );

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
