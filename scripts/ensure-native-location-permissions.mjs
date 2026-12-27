/**
 * Restores when-in-use location permission text after a native project is
 * regenerated. `npm run dev` and `npm run build` run this before Vite.
 * `npx cap sync` keeps an existing app manifest and Info.plist.
 * Missing platform folders are skipped. No background location is added.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const USAGE =
  "Allow location access to discover posts, events and people near you.";
const COARSE = "android.permission.ACCESS_COARSE_LOCATION";
const FINE = "android.permission.ACCESS_FINE_LOCATION";

function insertPermission(xml, permission) {
  if (xml.includes(permission)) return xml;
  const line = `    <uses-permission android:name="${permission}" />`;
  if (xml.includes("</manifest>")) {
    return xml.replace("</manifest>", `${line}\n</manifest>`);
  }
  return `${xml.trimEnd()}\n${line}\n`;
}

function ensureAndroid(path) {
  if (!existsSync(path)) return;
  const xml = readFileSync(path, "utf8");
  const next = insertPermission(insertPermission(xml, COARSE), FINE);
  if (next !== xml) writeFileSync(path, next);
}

function ensureIos(path) {
  if (!existsSync(path)) return;
  const xml = readFileSync(path, "utf8");
  const key = "<key>NSLocationWhenInUseUsageDescription</key>";
  const stringLine = `\t<string>${USAGE}</string>`;
  if (xml.includes(key)) {
    const pattern =
      /(<key>NSLocationWhenInUseUsageDescription<\/key>\s*<string>)[\s\S]*?(<\/string>)/;
    const next = xml.replace(pattern, `$1${USAGE}$2`);
    if (next !== xml) writeFileSync(path, next);
    return;
  }
  const insertion = `\t${key}\n${stringLine}\n`;
  const next = xml.includes("</dict>")
    ? xml.replace("</dict>", `${insertion}</dict>`)
    : `${xml.trimEnd()}\n${insertion}`;
  if (next !== xml) writeFileSync(path, next);
}

ensureAndroid("android/app/src/main/AndroidManifest.xml");
ensureIos("ios/App/App/Info.plist");
await import("./ensure-android-release-optimization.mjs");
