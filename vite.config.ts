import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import * as esbuild from "esbuild";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const DIR = path.dirname(fileURLToPath(import.meta.url));

/**
 * iOS App Store build (set ECHOTOO_BUILD_TARGET=ios, used by ios-testflight.yml).
 * Compiles out Google Play / Play Store copy and links so they never ship in the
 * iOS binary (App Review 2.3.10). Web and Android builds are unchanged.
 */
const IS_IOS_BUILD = process.env.ECHOTOO_BUILD_TARGET === "ios";
const IS_ANDROID_BUILD = process.env.ECHOTOO_BUILD_TARGET === "android";
/**
 * Interest-preference persistence for an explicitly authorized native testing
 * candidate. Ordinary public iOS/Android builds stay off unless this flag is 1.
 * Local Vite development still enables the feature through import.meta.env.DEV.
 */
const INCLUDE_INTEREST_PREFS_CANDIDATE =
  (IS_IOS_BUILD || IS_ANDROID_BUILD) &&
  process.env.ECHOTOO_INTEREST_PREFS_CANDIDATE === "1";
/**
 * Web keeps internal tools. Set ECHOTOO_INTERNAL_TOOLS=0 to disable them.
 * Android and iOS release targets omit them.
 */
const INCLUDE_INTERNAL_TOOLS =
  process.env.ECHOTOO_INTERNAL_TOOLS === "0"
    ? false
    : !IS_IOS_BUILD && !IS_ANDROID_BUILD;
/** Diagnostic TestFlight candidate only. Ordinary iOS, Android, and web builds omit it. */
const INCLUDE_IOS_STABILITY_DIAGNOSTICS =
  IS_IOS_BUILD && process.env.ECHOTOO_IOS_STABILITY_DIAGNOSTICS === "1";
const SOURCE_CHECKPOINT =
  process.env.GITHUB_SHA || process.env.ECHOTOO_SOURCE_CHECKPOINT || "local";

/** Android-only WebView fallback page mentions Google Play; drop it from iOS web assets. */
function stripAndroidOnlyPublicFilesForIos(): Plugin {
  let outDir = "dist";
  return {
    name: "strip-android-only-public-files-for-ios",
    apply: "build",
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir);
    },
    closeBundle() {
      if (!IS_IOS_BUILD) return;
      fs.rmSync(path.join(outDir, "unsupported-webview.html"), { force: true });
    },
  };
}

/**
 * Phase 2D.1 — after Vite emits the SPA shell, write dist/landing.html for web `/`.
 * Capacitor continues to boot dist/index.html.
 */
function generateMarketingLandingHtmlPlugin(): Plugin {
  let outDir = "dist";
  return {
    name: "echotoo-generate-marketing-landing-html",
    apply: "build",
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir);
    },
    async closeBundle() {
      // Web-only: prerender always embeds Play Store links. Capacitor boots index.html.
      if (IS_IOS_BUILD) return;
      const tmp = path.join(
        outDir,
        `_echotoo_write_marketing_${Date.now()}.mjs`
      );
      await esbuild.build({
        entryPoints: [path.join(DIR, "scripts/writeMarketingHtmlEntry.ts")],
        bundle: true,
        platform: "node",
        format: "esm",
        outfile: tmp,
        jsx: "automatic",
        logLevel: "silent",
        // Keep node_modules external so Node loads react-dom/server correctly.
        packages: "external",
        // Web public prerender always uses non-iOS / Play-facing build defines.
        define: {
          __ECHOTOO_IOS_BUILD__: "false",
          __ECHOTOO_NATIVE_CANDIDATE__: "false",
          __ECHOTOO_INTERNAL_TOOLS__: "false",
          __ECHOTOO_IOS_STABILITY_DIAGNOSTICS__: "false",
          __ECHOTOO_SOURCE_CHECKPOINT__: JSON.stringify("prerender"),
          "import.meta.env": JSON.stringify({
            DEV: false,
            PROD: true,
            MODE: "production",
            SSR: true,
          }),
        },
      });
      process.env.ECHOTOO_OUT_DIR = outDir;
      try {
        await import(`${pathToFileURL(tmp).href}?t=${Date.now()}`);
      } finally {
        fs.rmSync(tmp, { force: true });
      }
    },
  };
}

const PUBLIC_PREVIEW_DIR_ROUTES = new Set([
  "/links",
  "/support-echotoo",
  "/privacy",
  "/terms",
  "/community-guidelines",
  "/child-safety",
  "/reporting",
  "/support",
  "/safety",
  "/delete-account",
]);

/** Local preview parity with Vercel: public HTML + SPA shell isolation. */
function marketingPreviewRewritePlugin(): Plugin {
  return {
    name: "echotoo-marketing-preview-rewrite",
    configurePreviewServer(server) {
      server.middlewares.use((req, _res, next) => {
        const raw = req.url ?? "/";
        const pathname = (raw.split("?")[0] || "/").replace(/\/+$/, "") || "/";
        const suffix = raw.includes("?") ? raw.slice(raw.indexOf("?")) : "";
        if (pathname === "/") {
          req.url = `/landing.html${suffix}`;
        } else if (PUBLIC_PREVIEW_DIR_ROUTES.has(pathname)) {
          req.url = `${pathname}/index.html${suffix}`;
        }
        next();
      });
    },
  };
}

/**
 * Old setups referenced `../../logo2.svg` from `src/index.css`, which resolves to
 * `<repo-parent>/experience/logo2.svg` — outside `public/` and often missing after cleanup.
 * Rewire that path to the current owl mark so Vite/Tailwind CSS analysis never ENOENTs.
 */
function legacyLogo2SvgAlias(): Plugin {
  return {
    name: "legacy-logo2-svg-alias",
    enforce: "pre",
    resolveId(id, importer) {
      const norm = id.replace(/\\/g, "/");
      if (/\/experience\/logo2\.svg$/i.test(norm)) {
        return path.join(DIR, "public", "owlicon.svg");
      }
      if (id === "../../logo2.svg" || norm.endsWith("/../../logo2.svg")) {
        if (
          importer &&
          /[/\\]src[/\\]index\.css$/i.test(importer.replace(/\\/g, "/"))
        ) {
          return path.join(DIR, "public", "owlicon.svg");
        }
      }
      return undefined;
    },
  };
}


/**
 * iOS App Store build: landingMarketingCopy.json is bundled as one module, so the
 * runtime __ECHOTOO_IOS_BUILD__ FAQ swap still leaves the authored "Google Play"
 * CTA labels, Play Store URL, and download FAQ answer in the iOS web assets.
 * Rewrite that JSON at transform time for ECHOTOO_BUILD_TARGET=ios only.
 * Web and Android builds load the authored copy unchanged.
 */
function stripGooglePlayMarketingCopyForIos(): Plugin {
  const authoredDownloadFaqAnswer =
    "Download EchoToo from the App Store and Google Play using the official links on this page, or open the web app directly.";
  const iosDownloadFaqAnswer =
    "Download EchoToo using the official links on this page, or open the web app directly.";

  function scrub(value: unknown): unknown {
    if (Array.isArray(value)) {
      return value
        .filter((item) => {
          if (!item || typeof item !== "object") return true;
          const cta = item as { hrefRef?: unknown; id?: unknown };
          return (
            cta.hrefRef !== "playStore" &&
            cta.id !== "play-store" &&
            cta.id !== "download-play-store"
          );
        })
        .map(scrub);
    }
    if (value && typeof value === "object") {
      const out: Record<string, unknown> = {};
      for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
        if (key === "playStoreUrl" || key === "playStoreLabel") {
          out[key] = "";
          continue;
        }
        out[key] = scrub(child);
      }
      return out;
    }
    if (typeof value === "string" && value === authoredDownloadFaqAnswer) {
      return iosDownloadFaqAnswer;
    }
    return value;
  }

  return {
    name: "strip-google-play-marketing-copy-for-ios",
    enforce: "pre",
    transform(code, id) {
      if (!IS_IOS_BUILD) return undefined;
      const norm = id.split("?")[0].replace(/\\/g, "/");
      if (!norm.endsWith("/src/lib/landingMarketingCopy.json")) return undefined;
      const parsed = JSON.parse(code) as unknown;
      return { code: JSON.stringify(scrub(parsed)), map: null };
    },
  };
}

export default defineConfig({
  plugins: [
    legacyLogo2SvgAlias(),
    react(),
    tailwindcss(),
    stripGooglePlayMarketingCopyForIos(),
    stripAndroidOnlyPublicFilesForIos(),
    generateMarketingLandingHtmlPlugin(),
    marketingPreviewRewritePlugin(),
  ],
  define: {
    __ECHOTOO_IOS_BUILD__: JSON.stringify(IS_IOS_BUILD),
    __ECHOTOO_NATIVE_CANDIDATE__: JSON.stringify(INCLUDE_INTEREST_PREFS_CANDIDATE),
    __ECHOTOO_INTERNAL_TOOLS__: JSON.stringify(INCLUDE_INTERNAL_TOOLS),
    __ECHOTOO_IOS_STABILITY_DIAGNOSTICS__: JSON.stringify(
      INCLUDE_IOS_STABILITY_DIAGNOSTICS,
    ),
    __ECHOTOO_SOURCE_CHECKPOINT__: JSON.stringify(SOURCE_CHECKPOINT),
  },
  server: {
    // Auth redirects use this origin. A second server must not move to 5174.
    port: 5173,
    strictPort: true,
    // Check builds land inside the repo. Watching them makes Tailwind attach
    // hashed assets to src/index.css, which 404 after the folder is removed.
    watch: {
      ignored: ["**/dist-check-*/**", "**/graphify-out/**"],
    },
  },
  // Avoid two React copies (would break Context — e.g. useCreateChooser always null → crash before fix).
  resolve: {
    dedupe: ["react", "react-dom"],
  },
  // Pin Vite 6 "modules" so a later Vite upgrade cannot silently raise the Android WebView floor.
  build: {
    target: ["es2020", "edge88", "firefox78", "chrome87", "safari14"],
  },
});
