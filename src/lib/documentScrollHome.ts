/**
 * Diagnostic Document Scroll Home.
 * Ordinary Home keeps the retained tab pane as the vertical scroll owner.
 * This configuration is independent of static load states and full residency.
 */

export function isDocumentScrollHomeIsolationMode(
  mode: string | undefined,
): boolean {
  return mode === "document-scroll-home";
}
