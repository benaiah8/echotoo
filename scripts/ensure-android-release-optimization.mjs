/**
 * Reapplies accepted Android release R8 settings after the gitignored
 * android/ project is regenerated. Missing platform folders are skipped.
 * Signing credentials, version identity, and shrinkResources stay untouched.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const GRADLE_PATH = "android/app/build.gradle";

export function applyAndroidReleaseOptimization(gradle) {
  let next = gradle;
  if (!/minifyEnabled\s+true/.test(next)) {
    if (/minifyEnabled\s+false/.test(next)) {
      next = next.replace(/minifyEnabled\s+false/, "minifyEnabled true");
    } else if (/buildTypes\s*\{[\s\S]*release\s*\{/.test(next)) {
      next = next.replace(
        /(buildTypes\s*\{[\s\S]*?release\s*\{)/,
        "$1\n            minifyEnabled true"
      );
    }
  }
  next = next.replace(
    /proguard-android\.txt/g,
    "proguard-android-optimize.txt"
  );
  if (
    /minifyEnabled\s+true/.test(next) &&
    !next.includes("proguard-android-optimize.txt")
  ) {
    next = next.replace(
      /(minifyEnabled\s+true)/,
      "$1\n            proguardFiles getDefaultProguardFile('proguard-android-optimize.txt'), 'proguard-rules.pro'"
    );
  }
  return next;
}

function ensureAndroidReleaseOptimization(path = GRADLE_PATH) {
  if (!existsSync(path)) return;
  const current = readFileSync(path, "utf8");
  const next = applyAndroidReleaseOptimization(current);
  if (next !== current) writeFileSync(path, next);
}

ensureAndroidReleaseOptimization();
