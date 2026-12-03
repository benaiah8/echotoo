/**
 * Phase 2C — route-aware document SEO for the shared Vite SPA entry.
 * Clears homepage canonical/robots claims when leaving indexable public routes.
 * No-op on native shells (app-first; marketing meta is web-only).
 */
import { useEffect } from "react";
import { useLocation } from "react-router-dom";
import { applyDocumentSeo } from "../lib/siteSeo";
import { isNativeAppShell } from "../lib/webAppRouting";

export default function PublicDocumentSeo() {
  const { pathname } = useLocation();

  useEffect(() => {
    if (isNativeAppShell()) return;
    applyDocumentSeo(pathname);
  }, [pathname]);

  return null;
}
