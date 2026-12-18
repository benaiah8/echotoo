/**
 * Phase 2D.1 / 3C.2 — build-time marketing HTML helpers (shared by tests + Node writer).
 * Renders the approved eight-section homepage from landingMarketingCopy.json.
 * Does not import React, Feed, Supabase, or app routers.
 */
import copyJson from "./landingMarketingCopy.json";
import { buildPublicHtmlDocument } from "./buildPublicHtmlDocument";

export { extractSpaAssetsFromIndexHtml } from "./buildPublicHtmlDocument";

export const MARKETING_HTML_FILENAME = "landing.html";

/** Verified support inbox — matches supportConfig default used by React mailto helpers. */
const PRERENDER_SUPPORT_EMAIL = "support@echotoo.com";

type MarketingCopy = typeof copyJson;
type HomepageSection = MarketingCopy["homepage"]["sections"][number];
type HomepageCta = HomepageSection["ctas"][number];

function escapeHtml(value: string): string {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function mailtoHref(subject: string, body?: string): string {
  const q = new URLSearchParams();
  q.set("subject", subject);
  if (body) q.set("body", body);
  return `mailto:${PRERENDER_SUPPORT_EMAIL}?${q.toString()}`;
}

/**
 * Resolve CTA href for static HTML.
 * Web prerender is always non-iOS: Play Store URL is included from copy.store.
 */
export function resolvePrerenderCtaHref(
  cta: HomepageCta,
  copy: MarketingCopy = copyJson
): string {
  if (cta.hrefRef === "appStore") return copy.store.appStoreUrl;
  if (cta.hrefRef === "playStore") return copy.store.playStoreUrl;
  if (cta.hrefRef === "mailtoGeneral") {
    return mailtoHref("EchoToo inquiry");
  }
  if (cta.hrefRef === "mailtoPartnership") {
    return mailtoHref(
      "EchoToo partnership inquiry",
      "Hi EchoToo team,\n\nI'd like to discuss a partnership.\n\n"
    );
  }
  if (cta.hrefRef === "mailtoInvestment") {
    return mailtoHref(
      "EchoToo investment interest",
      "Hi EchoToo team,\n\nI'm interested in learning more about EchoToo from an investment perspective.\n\n"
    );
  }
  return cta.href ?? "";
}

function buildJsonLd(copy: MarketingCopy) {
  const seo = copy.seo;
  return [
    {
      "@context": "https://schema.org",
      "@type": "Organization",
      name: seo.siteName,
      url: seo.canonical,
      logo: seo.image,
      sameAs: copy.social.map((s) => s.href),
    },
    {
      "@context": "https://schema.org",
      "@type": "WebSite",
      name: seo.siteName,
      url: seo.canonical,
      description: seo.description,
      publisher: {
        "@type": "Organization",
        name: seo.siteName,
        url: seo.canonical,
      },
    },
    {
      "@context": "https://schema.org",
      "@type": "SoftwareApplication",
      name: seo.siteName,
      applicationCategory: "SocialNetworkingApplication",
      operatingSystem: "iOS, Android, Web",
      url: seo.canonical,
      image: seo.image,
      description: seo.description,
      downloadUrl: [copy.store.appStoreUrl, copy.store.playStoreUrl],
    },
  ];
}

function renderCtasHtml(
  ctas: HomepageCta[],
  copy: MarketingCopy
): string {
  const links = ctas
    .map((cta) => {
      const href = resolvePrerenderCtaHref(cta, copy);
      if (!href) return "";
      return `<a href="${escapeHtml(href)}">${escapeHtml(cta.label)}</a>`;
    })
    .filter(Boolean);
  if (links.length === 0) return "";
  return `<p>${links.join(" · ")}</p>`;
}

function renderSectionHtml(
  section: HomepageSection,
  copy: MarketingCopy
): string {
  const headingId = `${section.id}-heading`;
  const blocks = section.blocks
    .map(
      (block) => `<article id="${escapeHtml(section.id)}-${escapeHtml(block.id)}">
  <h3>${escapeHtml(block.heading)}</h3>
  <p>${escapeHtml(block.body)}</p>
</article>`
    )
    .join("\n");

  const list =
    section.listItems.length > 0
      ? `<ul>
${section.listItems.map((item) => `  <li>${escapeHtml(item)}</li>`).join("\n")}
</ul>`
      : "";

  const faqHtml =
    section.id === "faq"
      ? copy.homepage.faq
          .map(
            (item) => `<details>
  <summary>${escapeHtml(item.q)}</summary>
  <p>${escapeHtml(item.a)}</p>
</details>`
          )
          .join("\n")
      : "";

  const contactEmail =
    section.id === "about"
      ? `<p>Contact email: <a href="${escapeHtml(
          mailtoHref("EchoToo inquiry")
        )}">${escapeHtml(PRERENDER_SUPPORT_EMAIL)}</a></p>`
      : "";

  if (section.usesSiteH1) {
    return `<section id="${escapeHtml(section.id)}" aria-labelledby="landing-hero-heading">
  <p>${escapeHtml(copy.brand)}</p>
  <h1 id="landing-hero-heading">${escapeHtml(copy.h1)}</h1>
  <p>${escapeHtml(section.support)}</p>
${list}
  ${renderCtasHtml(section.ctas, copy)}
</section>`;
  }

  return `<section id="${escapeHtml(section.id)}" aria-labelledby="${escapeHtml(
    headingId
  )}">
  <h2 id="${escapeHtml(headingId)}">${escapeHtml(section.heading)}</h2>
  ${
    section.support
      ? `<p>${escapeHtml(section.support)}</p>`
      : ""
  }
${blocks}
${list}
${faqHtml}
  ${renderCtasHtml(section.ctas, copy)}
  ${contactEmail}
</section>`;
}

export function buildMarketingBodyHtml(
  copy: MarketingCopy = copyJson
): string {
  const homepage = copy.homepage;
  const nav = homepage.nav
    .map(
      (item) =>
        `<a href="${escapeHtml(item.href)}">${escapeHtml(item.label)}</a>`
    )
    .join(" · ");

  const sections = homepage.sections
    .map((section) => renderSectionHtml(section, copy))
    .join("\n\n");

  return `<main id="main" data-echotoo-prerender-marketing="true">
  <header>
    <p><strong>${escapeHtml(copy.brand)}</strong></p>
    <nav aria-label="Marketing">${nav}</nav>
  </header>

${sections}
</main>`;
}

export function buildMarketingLandingHtmlDocument(options?: {
  copy?: MarketingCopy;
  styleTags?: string[];
  moduleScriptTags?: string[];
}): string {
  const copy = options?.copy ?? copyJson;
  const styleTags = options?.styleTags ?? [];
  const moduleScriptTags = options?.moduleScriptTags ?? [];
  const seo = copy.seo;
  const jsonLd = JSON.stringify(buildJsonLd(copy), null, 2);
  const body = buildMarketingBodyHtml(copy);

  return buildPublicHtmlDocument({
    seo: {
      title: seo.title,
      description: seo.description,
      canonicalUrl: seo.canonical,
      robots: seo.robots,
      ogType: "website",
      twitterCard: "summary",
    },
    bodyHtml: body,
    styleTags,
    moduleScriptTags,
    jsonLdScript: jsonLd,
    prerenderAttr: "data-echotoo-prerender-marketing",
  });
}
