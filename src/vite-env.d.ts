/// <reference types="vite/client" />

/** True only for the iOS App Store web build (ECHOTOO_BUILD_TARGET=ios). See vite.config.ts. */
declare const __ECHOTOO_IOS_BUILD__: boolean;

/** True only for an explicitly authorized native interest-preference testing candidate. */
declare const __ECHOTOO_NATIVE_CANDIDATE__: boolean;

/** False for Android and iOS release builds. Web keeps internal tools. */
declare const __ECHOTOO_INTERNAL_TOOLS__: boolean;

/** True only for the diagnostic iOS TestFlight candidate. */
declare const __ECHOTOO_IOS_STABILITY_DIAGNOSTICS__: boolean;

/** Source checkpoint stamped into diagnostic TestFlight reports. */
declare const __ECHOTOO_SOURCE_CHECKPOINT__: string;

interface ImportMetaEnv {
  readonly VITE_GOOGLE_WEB_CLIENT_ID?: string;
  readonly VITE_GOOGLE_IOS_CLIENT_ID?: string;
  readonly VITE_GOOGLE_IOS_URL_SCHEME?: string;
  /** Bunny Stream CDN hostname (public, non-secret). HLS: https://{host}/{videoId}/playlist.m3u8 */
  readonly VITE_BUNNY_STREAM_CDN_HOST?: string;
  /**
   * Combined Discover RPC. Default ON when unset.
   * Set to "false" (or "0") to restore the dual-deck Combined feed. Rebuild required.
   */
  readonly VITE_PEOPLE_COMBINED_DISCOVER_RPC?: string;
  /**
   * Discover staged presentation. Default ON when unset.
   * Set to "false" (or "0") to paint the accepted page in one pass. Rebuild required.
   */
  readonly VITE_DISCOVER_STAGED_PRESENT?: string;
  /**
   * Combined staged presentation. Default ON when unset.
   * Set to "false" (or "0") to paint the accepted RPC page in one pass. Rebuild required.
   */
  readonly VITE_COMBINED_STAGED_PRESENT?: string;
  /**
   * Development-server write lab. Exact value "1" allows profile, preference,
   * and geographic publish writes from `npm run dev` only.
   * Production and store builds ignore it.
   */
  readonly VITE_GEOGRAPHIC_PERSISTENCE_LOCAL?: string;
  /** Nonce returned by the disposable lab's echotoo_lab_marker function. */
  readonly VITE_GEOGRAPHIC_LAB_MARKER?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

declare module "swiper/css/zoom";
