# EchoToo Release Runbook (GitHub, iOS TestFlight, Android AAB & Vercel)

This runbook covers the end-to-end release workflow for **EchoToo** across GitHub (`benaiah8/echotoo`), **iOS TestFlight / App Store** (via GitHub Actions), **Android Google Play** (signed local AAB on Windows), and **Vercel** web production (`https://echotoo.com`).

Completed intended product functionality is available in ordinary development, preview, Android, iOS, and production web builds. Do not require candidate flags to turn those features on. Deployment approval is a separate owner decision.

## 0. Testing-branch isolation before production rollout

Use this path until the owner authorizes production rollout:

1. Complete and commit source locally.
2. Owner reviews the final checkpoint.
3. Push the approved checkpoint to a dedicated testing branch. Do not push `main` for this testing pass.
4. Generate TestFlight from that testing branch.
5. Test Android locally and iOS through TestFlight.
6. Use a Vercel Preview deployment of the testing branch where appropriate.
7. Merge or push the approved checkpoint to `main` only after production rollout authorization.

Pushing to `origin/main` is documented as triggering Vercel production for `https://echotoo.com`. That production deploy is not part of testing-branch verification. This repository has no Render workflow or `render.yaml`. If a Render service is connected in a dashboard, the owner must verify whether a `main` push deploys it. Do not change live Vercel or Render settings without approval.

The iOS TestFlight workflow uses `actions/checkout@v4` with no forced `main` ref. `workflow_dispatch` builds the branch selected in the GitHub UI or by `gh workflow run --ref <testing-branch>`. Confirm the workflow log prints the expected `Selected SHA`.

---

## 1. Pre-Release Checklist & Version Bumping

Before tagging or pushing a release:

1. **Confirm legal pages & effective dates** (if policy updates are included):
   - `src/pages/policy/PrivacyPage.tsx`
   - `src/pages/policy/TermsPage.tsx`
   - `src/pages/policy/DeleteAccountPolicyDocument.tsx`
2. **Bump iOS marketing version** in `.github/workflows/ios-testflight.yml`:
   - Update `MARKETING_VERSION=<new-version>` (for example, `MARKETING_VERSION=2.5`).
   - Keep `CURRENT_PROJECT_VERSION="${GITHUB_RUN_NUMBER}"` so TestFlight build numbers auto-increment on every workflow run.
3. **Bump Android version** in `android/app/build.gradle` (gitignored, lives locally on Windows):
   - Increment `versionCode` by 1 (must strictly increase for every Google Play upload, e.g., `26` -> `27`).
   - Update `versionName` to match the release version (e.g., `"2.5"`).
4. **Run tests and a clean production build** in PowerShell:
   ```powershell
   npx vitest run src/lib/geographicPrivateClient.test.ts src/lib/homeLocalAvailability.test.ts src/lib/homeLocalAvailability.source.test.ts
   npm run build
   ```
   Verify all tests pass and `tsc -b && vite build` exits `0`.

---

## 2. Pushing a testing branch, then later `main`

Until production rollout is authorized, push only the dedicated testing branch. Pushing `main` is the production step in section 0.

1. **Review `git status --short` carefully.** Stage only intentional release files, source changes, docs, and required SQL migrations.
2. **Never stage or commit:**
   - Secrets or local env files: `.env`, `.env.local`, `.env.*`, `android/keystore.properties`, `*.keystore`, `scripts/certs/`
   - Scratch/temporary artifacts: `.tmp_*`, `tmp-*`, `graphify-out/`, `review-artifacts/`, `.graphifyignore`, `scripts/_*`, ad-hoc capture or one-off verification scripts
3. **SQL migration line endings:** Keep files under `supabase/migrations/` with **LF** line endings (not CRLF) so migration hashes and tooling stay consistent across platforms. Do **not** run `supabase db push` or reapply migrations as part of a frontend/app release unless explicitly planned.
4. **Commit locally, then push the testing branch** (never force-push `main`):
   ```powershell
   git diff --cached --name-status
   git commit -m "release(<version>): <concise summary>"
   git push -u origin HEAD:testing/<checkpoint-or-build>
   ```
   After production rollout authorization only:
   ```powershell
   git checkout main
   git merge --ff-only <approved-branch>
   git push origin main
   ```

---

## 3. iOS TestFlight via GitHub Actions (`ios-testflight.yml`)

The iOS build runs on macOS in GitHub Actions (`.github/workflows/ios-testflight.yml`), builds with `ECHOTOO_BUILD_TARGET=ios` (stripping Google Play copy/links for App Review 2.3.10), syncs Capacitor iOS, archives, exports an IPA, and uploads directly to TestFlight.

### Required GitHub Repository Secrets
- **Vite / App env:** `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_PUBLIC_APP_URL`, `VITE_GOOGLE_MAPS_KEY`, `VITE_GOOGLE_WEB_CLIENT_ID`, `VITE_GOOGLE_IOS_CLIENT_ID` (optional/defaulted: `VITE_LOCATIONIQ_KEY`, `VITE_MEDIA_PROVIDER`, `VITE_ALLOW_CLOUDINARY`, `VITE_SUPPORT_EMAIL`).
  - If new `VITE_*` variables are added to `.env.local` for features needed on iOS (for example, Bunny Stream CDN or media host flags), mirror them in GitHub Secrets and in the `Write .env for Vite` step of `ios-testflight.yml`.
- **Apple signing:** `BUILD_CERTIFICATE_BASE64`, `BUILD_PROVISION_PROFILE_BASE64`, `P12_PASSWORD`, `PROVISION_PROFILE_UUID`, `PROVISION_PROFILE_NAME`, `APPLE_TEAM_ID`
- **App Store Connect API:** `APP_STORE_CONNECT_KEY_ID`, `APP_STORE_CONNECT_ISSUER_ID`, `APP_STORE_CONNECT_PRIVATE_KEY`

### Triggering & Monitoring
- Dispatch TestFlight from the approved testing branch until production rollout is authorized. Do not use `main` for that testing candidate.
- **Via GitHub CLI (Windows PowerShell):**
  ```powershell
  gh workflow run ios-testflight.yml --ref testing/<checkpoint-or-build>
  gh run list --workflow=ios-testflight.yml --limit 5
  ```
- **Via GitHub Web UI:** Open **Actions -> iOS TestFlight -> Run workflow -> Branch: `testing/<checkpoint-or-build>` -> Run workflow**.
- Ordinary TestFlight includes completed product functionality, including interest preferences. No candidate activation input is required.
- **Build numbering:** `CURRENT_PROJECT_VERSION` is set to `${GITHUB_RUN_NUMBER}`, so each run automatically gets the next build number.
- **TestFlight -> App Store flow:**
  1. Wait for the workflow to finish green and for Apple to finish processing the build in App Store Connect -> TestFlight.
  2. Install and smoke-test the build on a physical iOS device via TestFlight.
  3. In App Store Connect, attach the tested build to the new App Store version, confirm App Privacy declarations, update "What's New", include the App Review notes, and submit for review.

---

## 4. Building the Signed Android Release AAB Locally on Windows

`android/` is gitignored and lives locally on the Windows release machine.

### Prerequisites
- `.env` and `.env.local` present in the repo root with production `VITE_*` values.
- `android/keystore.properties` present and pointing to the release keystore (`echotoo-release.keystore`; see `RELEASE_SIGNING_GUIDE.md` — never commit either file).
- `versionCode` and `versionName` updated in `android/app/build.gradle`.
- Release R8 settings present: `minifyEnabled true` and `proguard-android-optimize.txt`. `npm run build` reapplies them through `scripts/ensure-android-release-optimization.mjs` if the gitignored Android project was regenerated. `shrinkResources` stays off.
- Java JDK / Gradle toolchain available.

### Build Commands (Windows PowerShell 5.1)
```powershell
$env:ECHOTOO_BUILD_TARGET = "android"
npm run build
if ($LASTEXITCODE -ne 0) { throw "Web build failed" }

npx cap sync android
if ($LASTEXITCODE -ne 0) { throw "Capacitor sync failed" }

Push-Location android
.\gradlew.bat bundleRelease
$gradleExit = $LASTEXITCODE
Pop-Location
if ($gradleExit -ne 0) { throw "Gradle bundleRelease failed" }
```

### Output & Verification
- **Signed AAB path:** `android\app\build\outputs\bundle\release\app-release.aab`
- Verify file exists, check timestamp/size, and optionally verify signature with `jarsigner`:
  ```powershell
  Get-Item android\app\build\outputs\bundle\release\app-release.aab | Select-Object FullName, Length, LastWriteTime
  jarsigner -verify -verbose -certs android\app\build\outputs\bundle\release\app-release.aab
  ```
- Upload `app-release.aab` to Google Play Console, confirm Data Safety / Privacy declarations, paste the "What's New" release notes, and roll out.

---

## 5. Vercel Web Deployment & Verifying Live Legal Pages

Use Vercel Preview for a testing branch. Pushing to `origin/main` triggers Vercel's production deployment for `https://echotoo.com`. Do not push `main` merely to obtain a preview. Confirm the Vercel dashboard still treats `main` as Production and other branches as Preview; this pass did not change those live settings.

After pushing `main`, wait 1–3 minutes for the Vercel build to complete and verify that the live legal pages reflect the latest effective dates:

- `https://echotoo.com/privacy`
- `https://echotoo.com/terms`
- `https://echotoo.com/delete-account`

If any page still shows an older date, check the Vercel dashboard for build status or deployment errors before submitting to Google Play or Apple App Review.
