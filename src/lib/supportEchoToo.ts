/**
 * Support account details for /support-echotoo.
 * CBE and Grey are both approved for public display.
 * ACH is the preferred Grey transfer. Wire routing matches ACH.
 * No SWIFT details are included.
 */
export const SUPPORT_ECHOTOO = {
  path: "/support-echotoo",
  ethiopia: {
    bank: "Commercial Bank of Ethiopia",
    accountHolderName: "Benaya Assefa Tadese",
    accountNumber: "1000273405538",
    currency: "ETB",
  },
  grey: {
    publishReceivingDetails: true,
    provider: "Grey",
    title: "US Bank Transfer — Grey",
    note: "US bank transfers only. ACH is recommended for smaller contributions. Receiving fees may apply.",
  },
} as const;
export const GREY_RECEIVING_DETAILS = {
  accountHolderName: "Benaya Assefa Tadesse",
  accountNumber: "212080761630",
  bank: "Lead",
  bankAddress: "1801 Main St., Kansas City, MO 64108",
  achRouting: "101019644",
  wireRouting: "101019644",
  accountType: "Checking",
  currency: "USD",
  preferredTransfer: "ACH",
} as const;

const PLACEHOLDER_NAME =
  /^(tbd|todo|placeholder|name|account holder|your name)$/i;

/** True only when a real holder name and a numeric account number are present. */
export function canCopySupportAccount(details: {
  accountHolderName: string;
  accountNumber: string;
}): boolean {
  const name = details.accountHolderName.trim();
  const number = details.accountNumber.trim();
  if (name.length < 3 || PLACEHOLDER_NAME.test(name)) return false;
  return /^\d{10,16}$/.test(number);
}
