/**
 * Phase 2C / 3D.2 — public marketing SEO/AEO constants and document-head helpers.
 * Homepage title/description are sourced from landingMarketingCopy.json (shared with
 * marketing prerender). Route helpers keep client updates from inventing a global
 * homepage canonical on unrelated paths.
 */

import { Paths } from "../router/Paths";
import { PUBLIC_LINKS } from "./publicLinks";
import { isDesktopPolicyHelpPath } from "./desktopPolicyRoutes";
import marketingCopy from "./landingMarketingCopy.json";

export const SITE_ORIGIN = "https://www.echotoo.com";
export const SITE_NAME = "EchoToo";

/** Homepage title — single source: landingMarketingCopy.json `seo.title`. */
export const HOME_TITLE = marketingCopy.seo.title;

/** Homepage description — single source: landingMarketingCopy.json `seo.description`. */
export const HOME_DESCRIPTION = marketingCopy.seo.description;

/**
 * /support-echotoo meta description (Phase 3D.2).
 * Matches the page: Ethiopia CBE + US Grey bank transfer details only.
 */
export const SUPPORT_ECHOTOO_DESCRIPTION =
  "Bank transfer details to support EchoToo from Ethiopia (Commercial Bank of Ethiopia) or the US (Grey ACH).";

/**
 * Existing square brand icon (512×512). Not a 1200×630 social preview —
 * dedicated OG image is deferred; Twitter uses `summary`.
 */
export const SITE_SHARE_IMAGE_PATH = "/icons/icon-512.png";
export const SITE_SHARE_IMAGE_URL = `${SITE_ORIGIN}${SITE_SHARE_IMAGE_PATH}`;

export const HOME_CANONICAL_URL = `${SITE_ORIGIN}/`;

const SEO_ATTR = "data-echotoo-seo";

export type PublicSeoDocument = {
  title: string;
  description: string;
  canonicalUrl: string;
  robots: string;
  ogType: "website";
  twitterCard: "summary";
};

/** Verified public, indexable paths only (also listed in public/sitemap.xml). */
export const SITEMAP_PATHS = [
  Paths.home,
  Paths.links,
  Paths.supportEchoToo,
  Paths.privacy,
  Paths.terms,
  Paths.communityGuidelines,
  Paths.childSafety,
  Paths.reporting,
  Paths.support,
  Paths.safety,
  Paths.deleteAccount,
] as const;

const POLICY_SEO: Record<string, { title: string; description: string }> = {
  [Paths.privacy]: {
    title: "Privacy Policy | EchoToo",
    description:
      "Read how EchoToo collects, uses, and protects your information.",
  },
  [Paths.terms]: {
    title: "Terms of Service | EchoToo",
    description: "Terms that govern your use of EchoToo.",
  },
  [Paths.communityGuidelines]: {
    title: "Community Guidelines | EchoToo",
    description: "Community standards for respectful use of EchoToo.",
  },
  [Paths.childSafety]: {
    title: "Child Safety | EchoToo",
    description: "EchoToo child safety standards and reporting information.",
  },
  [Paths.reporting]: {
    title: "Reporting | EchoToo",
    description: "How to report concerns and content on EchoToo.",
  },
  [Paths.support]: {
    title: "Support | EchoToo",
    description: "Get help with your EchoToo account and app experience.",
  },
  [Paths.safety]: {
    title: "Safety Tips | EchoToo",
    description: "Safety tips for meeting people and making plans with EchoToo.",
  },
  [Paths.deleteAccount]: {
    title: "Delete Account | EchoToo",
    description: "How to delete your EchoToo account.",
  },
};

export function absoluteUrl(path: string): string {
  if (!path || path === "/") return HOME_CANONICAL_URL;
  const normalized = path.startsWith("/") ? path : `/${path}`;
  return `${SITE_ORIGIN}${normalized}`;
}

export function isIndexablePublicPath(pathname: string): boolean {
  const path = pathname.replace(/\/+$/, "") || "/";
  if (path === "/") return true;
  return (SITEMAP_PATHS as readonly string[]).includes(path);
}

/** App shell, auth, UGC deep links, and private surfaces — do not claim as marketing. */
export function shouldNoIndexPath(pathname: string): boolean {
  return !isIndexablePublicPath(pathname);
}

export function resolvePublicSeo(pathname: string): PublicSeoDocument {
  const path = pathname.replace(/\/+$/, "") || "/";

  if (path === "/" || path === Paths.home) {
    return {
      title: HOME_TITLE,
      description: HOME_DESCRIPTION,
      canonicalUrl: HOME_CANONICAL_URL,
      robots: "index,follow",
      ogType: "website",
      twitterCard: "summary",
    };
  }

  if (path === Paths.links) {
    return {
      title: "EchoToo | Find Your People",
      description:
        "Find your people on EchoToo. Download for Android or iPhone, or visit the website, Instagram, and TikTok.",
      canonicalUrl: absoluteUrl(Paths.links),
      robots: "index,follow",
      ogType: "website",
      twitterCard: "summary",
    };
  }

  if (path === Paths.supportEchoToo) {
    return {
      title: "Support EchoToo | EchoToo",
      description: SUPPORT_ECHOTOO_DESCRIPTION,
      canonicalUrl: absoluteUrl(Paths.supportEchoToo),
      robots: "index,follow",
      ogType: "website",
      twitterCard: "summary",
    };
  }

  if (isDesktopPolicyHelpPath(path) && POLICY_SEO[path]) {
    const page = POLICY_SEO[path];
    return {
      title: page.title,
      description: page.description,
      canonicalUrl: absoluteUrl(path),
      robots: "index,follow",
      ogType: "website",
      twitterCard: "summary",
    };
  }

  // Default: interactive / private / UGC surfaces — no marketing canonical claim.
  return {
    title: SITE_NAME,
    description: HOME_DESCRIPTION,
    canonicalUrl: "",
    robots: "noindex,nofollow",
    ogType: "website",
    twitterCard: "summary",
  };
}

function upsertMeta(
  attr: "name" | "property",
  key: string,
  content: string
): void {
  const selector = `meta[${attr}="${key}"][${SEO_ATTR}="true"]`;
  let el = document.head.querySelector<HTMLMetaElement>(selector);
  if (!el) {
    // Prefer updating static index.html tags when present (homepage bootstrap).
    const staticEl = document.head.querySelector<HTMLMetaElement>(
      `meta[${attr}="${key}"]:not([data-echotoo-links]):not([data-echotoo-support])`
    );
    if (staticEl && !staticEl.hasAttribute(SEO_ATTR)) {
      el = staticEl;
      el.setAttribute(SEO_ATTR, "true");
    }
  }
  if (!el) {
    el = document.createElement("meta");
    el.setAttribute(attr, key);
    el.setAttribute(SEO_ATTR, "true");
    document.head.appendChild(el);
  }
  el.setAttribute("content", content);
}

function upsertCanonical(href: string | null): void {
  let link = document.head.querySelector<HTMLLinkElement>(
    `link[rel="canonical"][${SEO_ATTR}="true"]`
  );
  if (!link) {
    const staticLink =
      document.head.querySelector<HTMLLinkElement>(`link[rel="canonical"]`);
    if (staticLink) {
      link = staticLink;
      link.setAttribute(SEO_ATTR, "true");
    }
  }
  if (!href) {
    link?.remove();
    return;
  }
  if (!link) {
    link = document.createElement("link");
    link.setAttribute("rel", "canonical");
    link.setAttribute(SEO_ATTR, "true");
    document.head.appendChild(link);
  }
  link.setAttribute("href", href);
}

/** Apply route-aware document SEO. Safe no-op outside the browser. */
export function applyDocumentSeo(pathname: string): void {
  if (typeof document === "undefined") return;
  const seo = resolvePublicSeo(pathname);
  document.title = seo.title;
  upsertMeta("name", "description", seo.description);
  upsertMeta("name", "robots", seo.robots);
  upsertMeta("property", "og:title", seo.title);
  upsertMeta("property", "og:description", seo.description);
  upsertMeta("property", "og:type", seo.ogType);
  upsertMeta("property", "og:site_name", SITE_NAME);
  upsertMeta("property", "og:image", SITE_SHARE_IMAGE_URL);
  if (seo.canonicalUrl) {
    upsertMeta("property", "og:url", seo.canonicalUrl);
    upsertCanonical(seo.canonicalUrl);
  } else {
    upsertCanonical(null);
    const ogUrl = document.head.querySelector(
      `meta[property="og:url"][${SEO_ATTR}="true"]`
    );
    ogUrl?.remove();
    // Also clear static homepage og:url if present without our attr after first paint.
    document.head
      .querySelectorAll('meta[property="og:url"]')
      .forEach((node) => {
        if (!(node as HTMLElement).hasAttribute("data-echotoo-links")) {
          node.remove();
        }
      });
  }
  upsertMeta("name", "twitter:card", seo.twitterCard);
  upsertMeta("name", "twitter:title", seo.title);
  upsertMeta("name", "twitter:description", seo.description);
  upsertMeta("name", "twitter:image", SITE_SHARE_IMAGE_URL);
}

/** Organization + WebSite + SoftwareApplication — verified facts only. */
export function buildSiteJsonLd(): Record<string, unknown>[] {
  const organization = {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: SITE_NAME,
    url: HOME_CANONICAL_URL,
    logo: SITE_SHARE_IMAGE_URL,
    sameAs: [PUBLIC_LINKS.instagram, PUBLIC_LINKS.tiktok],
  };

  const website = {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: SITE_NAME,
    url: HOME_CANONICAL_URL,
    description: HOME_DESCRIPTION,
    publisher: {
      "@type": "Organization",
      name: SITE_NAME,
      url: HOME_CANONICAL_URL,
    },
  };

  const software = {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: SITE_NAME,
    applicationCategory: "SocialNetworkingApplication",
    operatingSystem: "iOS, Android, Web",
    url: HOME_CANONICAL_URL,
    image: SITE_SHARE_IMAGE_URL,
    description: HOME_DESCRIPTION,
    downloadUrl: [PUBLIC_LINKS.appStore, PUBLIC_LINKS.playStore],
  };

  return [organization, website, software];
}

export function siteJsonLdScriptText(): string {
  return JSON.stringify(buildSiteJsonLd());
}
