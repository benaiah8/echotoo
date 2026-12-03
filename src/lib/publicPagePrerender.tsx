/**
 * Phase 2D.2 — build-time bodies for verified public sitemap routes.
 * Uses authoritative React documents via renderToStaticMarkup (no content rewrite).
 */
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Paths } from "../router/Paths";
import LinksPage from "../pages/LinksPage";
import SupportEchoTooPage from "../pages/SupportEchoTooPage";
import { PrivacyPolicyDocument } from "../pages/policy/PrivacyPage";
import { TermsPolicyDocument } from "../pages/policy/TermsPage";
import { CommunityGuidelinesPolicyDocument } from "../pages/policy/CommunityGuidelinesPage";
import { ChildSafetyPolicyDocument } from "../pages/policy/ChildSafetyPage";
import { ReportingPolicyDocument } from "../pages/policy/ReportingPage";
import { SupportPolicyDocument } from "../pages/policy/SupportPage";
import { SafetyPolicyDocument } from "../pages/policy/SafetyPage";
import { DeleteAccountPolicyDocument } from "../pages/policy/DeleteAccountPolicyDocument";
import {
  resolvePublicSeo,
  type PublicSeoDocument,
} from "./siteSeo";
import {
  buildPublicHtmlDocument,
  publicPrerenderOutputRelPath,
} from "./buildPublicHtmlDocument";
import {
  buildMarketingLandingHtmlDocument,
  MARKETING_HTML_FILENAME,
} from "./buildMarketingHtml";

export type PublicPrerenderRoute = {
  path: string;
  outputRelPath: string;
  seo: PublicSeoDocument;
  /** True only for homepage JSON-LD. */
  includeHomeJsonLd: boolean;
  renderBody: () => string;
};

function markup(node: ReactElement): string {
  return renderToStaticMarkup(node);
}

/** Sitemap public routes excluding `/` (handled by 2D.1 landing.html). */
export const PUBLIC_PRERENDER_ROUTES: PublicPrerenderRoute[] = [
  {
    path: Paths.links,
    outputRelPath: publicPrerenderOutputRelPath(Paths.links),
    seo: resolvePublicSeo(Paths.links),
    includeHomeJsonLd: false,
    renderBody: () => markup(createElement(LinksPage)),
  },
  {
    path: Paths.supportEchoToo,
    outputRelPath: publicPrerenderOutputRelPath(Paths.supportEchoToo),
    seo: resolvePublicSeo(Paths.supportEchoToo),
    includeHomeJsonLd: false,
    renderBody: () => markup(createElement(SupportEchoTooPage)),
  },
  {
    path: Paths.privacy,
    outputRelPath: publicPrerenderOutputRelPath(Paths.privacy),
    seo: resolvePublicSeo(Paths.privacy),
    includeHomeJsonLd: false,
    renderBody: () => markup(createElement(PrivacyPolicyDocument)),
  },
  {
    path: Paths.terms,
    outputRelPath: publicPrerenderOutputRelPath(Paths.terms),
    seo: resolvePublicSeo(Paths.terms),
    includeHomeJsonLd: false,
    renderBody: () => markup(createElement(TermsPolicyDocument)),
  },
  {
    path: Paths.communityGuidelines,
    outputRelPath: publicPrerenderOutputRelPath(Paths.communityGuidelines),
    seo: resolvePublicSeo(Paths.communityGuidelines),
    includeHomeJsonLd: false,
    renderBody: () =>
      markup(createElement(CommunityGuidelinesPolicyDocument)),
  },
  {
    path: Paths.childSafety,
    outputRelPath: publicPrerenderOutputRelPath(Paths.childSafety),
    seo: resolvePublicSeo(Paths.childSafety),
    includeHomeJsonLd: false,
    renderBody: () => markup(createElement(ChildSafetyPolicyDocument)),
  },
  {
    path: Paths.reporting,
    outputRelPath: publicPrerenderOutputRelPath(Paths.reporting),
    seo: resolvePublicSeo(Paths.reporting),
    includeHomeJsonLd: false,
    renderBody: () => markup(createElement(ReportingPolicyDocument)),
  },
  {
    path: Paths.support,
    outputRelPath: publicPrerenderOutputRelPath(Paths.support),
    seo: resolvePublicSeo(Paths.support),
    includeHomeJsonLd: false,
    renderBody: () => markup(createElement(SupportPolicyDocument)),
  },
  {
    path: Paths.safety,
    outputRelPath: publicPrerenderOutputRelPath(Paths.safety),
    seo: resolvePublicSeo(Paths.safety),
    includeHomeJsonLd: false,
    renderBody: () => markup(createElement(SafetyPolicyDocument)),
  },
  {
    path: Paths.deleteAccount,
    outputRelPath: publicPrerenderOutputRelPath(Paths.deleteAccount),
    seo: resolvePublicSeo(Paths.deleteAccount),
    includeHomeJsonLd: false,
    /** Web / Play compliance wording for public crawl HTML. */
    renderBody: () =>
      markup(createElement(DeleteAccountPolicyDocument, { variant: "web" })),
  },
];

export function buildPublicRouteHtmlDocument(
  route: PublicPrerenderRoute,
  assets: { styleTags: string[]; moduleScriptTags: string[] }
): string {
  return buildPublicHtmlDocument({
    seo: route.seo,
    bodyHtml: route.renderBody(),
    styleTags: assets.styleTags,
    moduleScriptTags: assets.moduleScriptTags,
    jsonLdScript: null,
    prerenderAttr: "data-echotoo-prerender-public",
  });
}

export function buildAllPublicPrerenderDocuments(assets: {
  styleTags: string[];
  moduleScriptTags: string[];
}): Array<{ path: string; outputRelPath: string; html: string }> {
  const landing = {
    path: Paths.home,
    outputRelPath: MARKETING_HTML_FILENAME,
    html: buildMarketingLandingHtmlDocument({
      styleTags: assets.styleTags,
      moduleScriptTags: assets.moduleScriptTags,
    }),
  };

  const pages = PUBLIC_PRERENDER_ROUTES.map((route) => ({
    path: route.path,
    outputRelPath: route.outputRelPath,
    html: buildPublicRouteHtmlDocument(route, assets),
  }));

  return [landing, ...pages];
}
