/**
 * Public /links destinations. Plain HTTPS only — no custom app schemes.
 * Override a store URL here if a listing’s canonical address changes.
 */
export const PUBLIC_LINKS = {
  /** Empty in the iOS App Store build (__ECHOTOO_IOS_BUILD__). */
  playStore: __ECHOTOO_IOS_BUILD__
    ? ""
    : "https://play.google.com/store/apps/details?id=com.echotoo.app",
  appStore: "https://apps.apple.com/app/id6764676789",
  website: "https://www.echotoo.com/",
  instagram: "https://www.instagram.com/echotoo_app/",
  tiktok: "https://www.tiktok.com/@echotoo_app",
} as const;

export const PUBLIC_LINKS_PAGE = {
  path: "/links",
  title: "EchoToo | Find Your People",
  description:
    "Find your people on EchoToo. Download for Android or iPhone, or visit the website, Instagram, and TikTok.",
  url: "https://www.echotoo.com/links",
  /** Existing 512×512 brand icon (Phase 2C share image). Not a 1200×630 OG asset. */
  image: "https://www.echotoo.com/icons/icon-512.png",
} as const;
