/**
 * iOS Google callback routing and privacy-safe diagnostics.
 * Source checks only — native GIDSignIn still needs an iPhone.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const root = process.cwd();

function read(rel: string): string {
  return readFileSync(join(root, rel), "utf8");
}

describe("iOS Google sign-in callback", () => {
  it("routes Google URLs to GIDSignIn and leaves other schemes on Capacitor", () => {
    const appDelegate = read("ios/App/App/AppDelegate.swift");
    const handleIdx = appDelegate.indexOf("GIDSignIn.sharedInstance.handle(url)");
    const proxyIdx = appDelegate.indexOf(
      "ApplicationDelegateProxy.shared.application(app, open: url, options: options)",
    );
    expect(appDelegate).toContain("import GoogleSignIn");
    expect(handleIdx).toBeGreaterThan(-1);
    expect(proxyIdx).toBeGreaterThan(handleIdx);
    expect(appDelegate).toContain("if GIDSignIn.sharedInstance.handle(url)");
    expect(appDelegate).not.toContain("NSLog(\"%@\"");
    expect(appDelegate).not.toMatch(/NSLog\([^)]*url/);

    const project = read("ios/App/App.xcodeproj/project.pbxproj");
    expect(project).toContain("GoogleSignIn-iOS");
    expect(project).toContain("productName = GoogleSignIn");
    expect(project).not.toContain("SceneDelegate");

    const plist = read("ios/App/App/Info.plist");
    expect(plist).toContain("<string>com.echotoo.app</string>");
    expect(plist).toContain("com.googleusercontent.apps.");
    expect(plist).not.toContain("UIApplicationSceneManifest");
  });

  it("retries a failed iOS SocialLogin.initialize without clearing a successful one", () => {
    const native = read("src/lib/nativeGoogleSignIn.ts");
    expect(native).toContain('logGoogleAuth("init_started"');
    expect(native).toContain('logGoogleAuth("init_completed"');
    expect(native).toContain('logGoogleAuth("init_failed"');
    const clearIdx = native.indexOf("initializePromise = null;");
    const failIdx = native.indexOf('logGoogleAuth("init_failed"');
    const completedIdx = native.indexOf('logGoogleAuth("init_completed"');
    expect(clearIdx).toBeGreaterThan(completedIdx);
    expect(clearIdx).toBeLessThan(failIdx);
    expect(native.split("initializePromise = null;")).toHaveLength(2);
  });

  it("logs iOS Google stages without tokens, emails, or raw callback URLs", () => {
    const modal = read("src/components/modal/AuthModal.tsx");
    const iosStart = modal.indexOf("if (canUseNativeGoogleSignInIOS())");
    const appleStart = modal.indexOf("const handleApple");
    const ios = modal.slice(iosStart, appleStart);
    expect(ios).toContain('logGoogleAuth("login_started"');
    expect(ios).toContain('logGoogleAuth("native_login_succeeded"');
    expect(ios).toContain('logGoogleAuth("native_login_cancelled"');
    expect(ios).toContain('logGoogleAuth("native_login_failed"');
    expect(ios).toContain('logGoogleAuth("oauth_fallback_started"');
    expect(ios).toContain('logGoogleAuth("supabase_exchange_started"');
    expect(ios).toContain('"supabase_exchange_succeeded"');
    expect(ios).toContain('"supabase_exchange_failed"');
    expect(ios).not.toContain("console.warn");
    expect(ios).not.toMatch(/console\.(log|info|warn|error)\([\s\S]*idToken/);

    const androidStart = modal.indexOf("if (canUseNativeGoogleSignInAndroid())");
    const android = modal.slice(androidStart, iosStart);
    expect(android).toContain('logGoogleAuth("native_start", { platform: "android" })');
    expect(android).not.toContain('platform: "ios"');
    expect(android).not.toContain("oauth_fallback_started");

    const listener = read("src/components/CapacitorOAuthListener.tsx");
    expect(listener).toContain('logGoogleAuth("callback_received"');
    expect(listener).toContain("if (isIOS())");
    expect(listener).not.toContain("url: event.url");
    expect(listener).toContain("summarizeAuthUrl");
    expect(listener).not.toContain("GIDSignIn");
  });
});
