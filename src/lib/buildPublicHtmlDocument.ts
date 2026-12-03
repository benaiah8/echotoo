/**
 * Phase 2D.1 / 2D.2 — shared public HTML document shell for prerendered routes.
 */

import {
  SITE_NAME,
  SITE_SHARE_IMAGE_URL,
  type PublicSeoDocument,
} from "./siteSeo";

function escapeHtml(value: string): string {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export type PublicHtmlDocumentOptions = {
  seo: PublicSeoDocument;
  bodyHtml: string;
  styleTags?: string[];
  moduleScriptTags?: string[];
  /** Homepage-only Organization/WebSite/SoftwareApplication JSON-LD. */
  jsonLdScript?: string | null;
  bodyClassName?: string;
  prerenderAttr?: string;
};

export function buildPublicHtmlDocument(
  options: PublicHtmlDocumentOptions
): string {
  const {
    seo,
    bodyHtml,
    styleTags = [],
    moduleScriptTags = [],
    jsonLdScript = null,
    bodyClassName = "",
    prerenderAttr = "data-echotoo-prerender-public",
  } = options;

  const title = escapeHtml(seo.title);
  const description = escapeHtml(seo.description);
  const canonical = escapeHtml(seo.canonicalUrl);
  const image = escapeHtml(SITE_SHARE_IMAGE_URL);

  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <link rel="icon" type="image/svg+xml" href="/owlicon.svg" />
    <link rel="icon" type="image/x-icon" href="/favicon.ico" />
    <meta
      name="viewport"
      content="width=device-width, initial-scale=1.0, viewport-fit=cover"
    />
    <meta name="theme-color" content="#F7D047" />
    <link rel="manifest" href="/manifest.json" />
    <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
    <title>${title}</title>
    <meta name="description" content="${description}" />
    <meta name="robots" content="${escapeHtml(seo.robots)}" />
    <link rel="canonical" href="${canonical}" />
    <meta property="og:site_name" content="${escapeHtml(SITE_NAME)}" />
    <meta property="og:type" content="${escapeHtml(seo.ogType)}" />
    <meta property="og:title" content="${title}" />
    <meta property="og:description" content="${description}" />
    <meta property="og:url" content="${canonical}" />
    <meta property="og:image" content="${image}" />
    <meta name="twitter:card" content="${escapeHtml(seo.twitterCard)}" />
    <meta name="twitter:title" content="${title}" />
    <meta name="twitter:description" content="${description}" />
    <meta name="twitter:image" content="${image}" />
${
  jsonLdScript
    ? `    <script type="application/ld+json">
${jsonLdScript}
    </script>`
    : ""
}
    <style>
      body { margin: 0; font-family: system-ui, sans-serif; line-height: 1.5; color: #f5f5f5; background: #0b0b0c; }
      main, article { max-width: 48rem; margin: 0 auto; padding: 1.25rem; }
      h1, h2, h3 { line-height: 1.2; }
      a { color: #f7d047; }
      details { margin: 0.5rem 0; }
      ul, ol { padding-left: 1.25rem; }
    </style>
${styleTags.join("\n")}
  </head>
  <body class="${escapeHtml(bodyClassName)}">
    <div id="root" ${prerenderAttr}="true">
${bodyHtml}
    </div>
${moduleScriptTags.join("\n")}
  </body>
</html>
`;
}

export function extractSpaAssetsFromIndexHtml(indexHtml: string): {
  styles: string[];
  moduleScripts: string[];
} {
  const styles = [
    ...indexHtml.matchAll(/<link\b[^>]*rel=["']stylesheet["'][^>]*>/gi),
  ].map((m) => m[0]);
  const moduleScripts = [
    ...indexHtml.matchAll(
      /<script\b[^>]*type=["']module["'][^>]*>\s*<\/script>/gi
    ),
  ].map((m) => m[0]);
  return { styles, moduleScripts };
}

/** Relative output path under dist/ for a public pathname. */
export function publicPrerenderOutputRelPath(pathname: string): string {
  const path = pathname.replace(/\/+$/, "") || "/";
  if (path === "/") return "landing.html";
  const slug = path.replace(/^\//, "");
  return `${slug}/index.html`;
}
