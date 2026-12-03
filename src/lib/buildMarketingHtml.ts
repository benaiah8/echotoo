/**
 * Phase 2D.1 — build-time marketing HTML helpers (shared by tests + Node writer).
 * Does not import React, Feed, Supabase, or app routers.
 */
import copyJson from "./landingMarketingCopy.json";
import { buildPublicHtmlDocument } from "./buildPublicHtmlDocument";

export { extractSpaAssetsFromIndexHtml } from "./buildPublicHtmlDocument";

export const MARKETING_HTML_FILENAME = "landing.html";

type MarketingCopy = typeof copyJson;

function escapeHtml(value: string): string {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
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

export function buildMarketingBodyHtml(
  copy: MarketingCopy = copyJson
): string {
  const steps = copy.steps
    .map(
      (step) => `<li>
  <h3>${escapeHtml(step.title)}</h3>
  <p>${escapeHtml(step.body)}</p>
</li>`
    )
    .join("\n");

  const features = copy.features
    .map(
      (feature) => `<article id="feature-${escapeHtml(feature.id)}">
  <h3>${escapeHtml(feature.title)}</h3>
  <p>${escapeHtml(feature.body)}</p>
</article>`
    )
    .join("\n");

  const audiences = copy.audiences
    .map((item) => `<li>${escapeHtml(item)}</li>`)
    .join("\n");

  const faq = copy.faq
    .map(
      (item) => `<details>
  <summary>${escapeHtml(item.q)}</summary>
  <p>${escapeHtml(item.a)}</p>
</details>`
    )
    .join("\n");

  const nav = copy.nav
    .map(
      (item) =>
        `<a href="${escapeHtml(item.href)}">${escapeHtml(item.label)}</a>`
    )
    .join(" · ");

  return `<main id="main" data-echotoo-prerender-marketing="true">
  <header>
    <p><strong>${escapeHtml(copy.brand)}</strong></p>
    <nav aria-label="Marketing">${nav}</nav>
  </header>

  <section id="top" aria-labelledby="landing-hero-heading">
    <p>${escapeHtml(copy.brand)}</p>
    <h1 id="landing-hero-heading">${escapeHtml(copy.h1)}</h1>
    <p>${escapeHtml(copy.heroSupport)}</p>
    <p>
      <a href="/app">${escapeHtml(copy.openWebAppLabel)}</a>
      ·
      <a href="${escapeHtml(copy.store.appStoreUrl)}">${escapeHtml(copy.store.appStoreLabel)}</a>
      ·
      <a href="${escapeHtml(copy.store.playStoreUrl)}">${escapeHtml(copy.store.playStoreLabel)}</a>
    </p>
  </section>

  <section id="how-it-works" aria-labelledby="how-heading">
    <h2 id="how-heading">${escapeHtml(copy.howHeading)}</h2>
    <p>${escapeHtml(copy.howSupport)}</p>
    <ol>
${steps}
    </ol>
  </section>

  <section id="features" aria-labelledby="features-heading">
    <h2 id="features-heading">${escapeHtml(copy.featuresHeading)}</h2>
    <p>${escapeHtml(copy.featuresSupport)}</p>
${features}
  </section>

  <section id="who" aria-labelledby="who-heading">
    <h2 id="who-heading">${escapeHtml(copy.audiencesHeading)}</h2>
    <p>${escapeHtml(copy.audiencesSupport)}</p>
    <ul>
${audiences}
    </ul>
  </section>

  <section id="about" aria-labelledby="about-heading">
    <h2 id="about-heading">${escapeHtml(copy.aboutHeading)}</h2>
    <p>${escapeHtml(copy.aboutBody)}</p>
  </section>

  <section id="download" aria-labelledby="download-heading">
    <h2 id="download-heading">${escapeHtml(copy.downloadHeading)}</h2>
    <p>${escapeHtml(copy.downloadSupport)}</p>
    <p>
      <a href="/app">${escapeHtml(copy.openWebAppLabel)}</a>
      ·
      <a href="${escapeHtml(copy.store.appStoreUrl)}">${escapeHtml(copy.store.appStoreLabel)}</a>
      ·
      <a href="${escapeHtml(copy.store.playStoreUrl)}">${escapeHtml(copy.store.playStoreLabel)}</a>
    </p>
  </section>

  <section id="faq" aria-labelledby="faq-heading">
    <h2 id="faq-heading">${escapeHtml(copy.faqHeading)}</h2>
${faq}
  </section>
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
