import { defineConfig } from "vitest/config";

/**
 * Same compile-time rule as vite.config.ts.
 * Web tests keep internal tools. Android, iOS, and ECHOTOO_INTERNAL_TOOLS=0 omit them.
 */
const IS_IOS_BUILD = process.env.ECHOTOO_BUILD_TARGET === "ios";
const IS_ANDROID_BUILD = process.env.ECHOTOO_BUILD_TARGET === "android";
const INCLUDE_INTERNAL_TOOLS =
  process.env.ECHOTOO_INTERNAL_TOOLS === "0"
    ? false
    : !IS_IOS_BUILD && !IS_ANDROID_BUILD;

export default defineConfig({
  // Mirrors vite.config.ts define (tests use the non-iOS build).
  define: {
    __ECHOTOO_IOS_BUILD__: "false",
    __ECHOTOO_NATIVE_CANDIDATE__: "false",
    __ECHOTOO_INTERNAL_TOOLS__: JSON.stringify(INCLUDE_INTERNAL_TOOLS),
    __ECHOTOO_IOS_STABILITY_DIAGNOSTICS__: "false",
    __ECHOTOO_SOURCE_CHECKPOINT__: JSON.stringify("test"),
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts", "src/**/*.test.tsx"],
  },
});
