import { createElement } from "react";
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import SupportEchoTooPage from "../pages/SupportEchoTooPage";
import {
  canCopySupportAccount,
  GREY_RECEIVING_DETAILS,
  SUPPORT_ECHOTOO,
} from "./supportEchoToo";

const root = join(__dirname, "../..");

describe("support echotoo page", () => {
  it("shows the CBE account and the approved Grey transfer details", () => {
    expect(SUPPORT_ECHOTOO.path).toBe("/support-echotoo");
    expect(SUPPORT_ECHOTOO.ethiopia.bank).toBe("Commercial Bank of Ethiopia");
    expect(SUPPORT_ECHOTOO.ethiopia.currency).toBe("ETB");
    expect(canCopySupportAccount(SUPPORT_ECHOTOO.ethiopia)).toBe(true);
    expect(SUPPORT_ECHOTOO.grey.publishReceivingDetails).toBe(true);
    expect(GREY_RECEIVING_DETAILS.currency).toBe("USD");
    expect(GREY_RECEIVING_DETAILS.accountType).toBe("Checking");
    expect(GREY_RECEIVING_DETAILS.preferredTransfer).toBe("ACH");
    expect(GREY_RECEIVING_DETAILS.achRouting).toBe(
      GREY_RECEIVING_DETAILS.wireRouting
    );
    expect(canCopySupportAccount(GREY_RECEIVING_DETAILS)).toBe(true);
    expect(SUPPORT_ECHOTOO.grey.note).toBe(
      "US bank transfers only. ACH is recommended for smaller contributions. Receiving fees may apply."
    );

    const html = renderToStaticMarkup(
      createElement(MemoryRouter, null, createElement(SupportEchoTooPage))
    );
    expect(html).toContain("Support EchoToo");
    expect(html).toContain("Help EchoToo connect more people.");
    expect(html).toContain(SUPPORT_ECHOTOO.ethiopia.bank);
    expect(html).toContain(SUPPORT_ECHOTOO.ethiopia.accountHolderName);
    expect(html).toContain(SUPPORT_ECHOTOO.ethiopia.accountNumber);
    expect(html).toContain(SUPPORT_ECHOTOO.ethiopia.currency);
    expect(html).toContain(SUPPORT_ECHOTOO.grey.title);
    expect(html).toContain(GREY_RECEIVING_DETAILS.accountHolderName);
    expect(html).toContain(GREY_RECEIVING_DETAILS.bank);
    expect(html).toContain(GREY_RECEIVING_DETAILS.accountNumber);
    expect(html).toContain(GREY_RECEIVING_DETAILS.achRouting);
    expect(html).toContain(GREY_RECEIVING_DETAILS.accountType);
    expect(html).toContain(GREY_RECEIVING_DETAILS.currency);
    expect(html).toContain(GREY_RECEIVING_DETAILS.bankAddress);
    expect(html).toContain("same routing number as ACH");
    expect(html).toContain("Copy ACH routing");
    expect(html).toContain(SUPPORT_ECHOTOO.grey.note);
    expect(html).toContain("Every contribution is voluntary.");
    expect(html).not.toContain("Awaiting confirmation");
    expect(html).not.toContain("SWIFT");
    expect(html).not.toContain("password");
    expect(html).not.toContain("telegram");
    expect(html.match(/Copy account number/g)?.length).toBe(2);
  });

  it("is a separate public route from the existing help page", () => {
    const router = readFileSync(join(root, "src/router/AppRouter.tsx"), "utf8");
    expect(router).toContain('path={Paths.support} element={<SupportPage />}');
    const route = router.slice(router.indexOf("Paths.supportEchoToo"));
    expect(route.startsWith("Paths.supportEchoToo")).toBe(true);
    expect(route.slice(0, 220)).not.toContain("RequireAuthRoute");
    expect(route.slice(0, 220)).not.toContain("SupportPage");
    const paths = readFileSync(join(root, "src/router/Paths.ts"), "utf8");
    expect(paths).toContain('support: "/support"');
    expect(paths).toContain('supportEchoToo: "/support-echotoo"');
    const links = readFileSync(join(root, "src/pages/LinksPage.tsx"), "utf8");
    expect(links).toContain("Paths.supportEchoToo");
    expect(links).toContain("PUBLIC_LINKS.website");
  });
});