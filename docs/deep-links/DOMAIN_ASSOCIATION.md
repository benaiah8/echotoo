# EchoToo — Domain association (App Links / Universal Links)

**Canonical host:** `https://www.echotoo.com`  
**Do not invent** Android signing SHA-256 fingerprints or Apple Team IDs.

Phase 1 (this workstream) prepares Vercel so association files under `/.well-known/` can be served as static JSON with the correct `Content-Type`, without SPA fallback. Real association documents are **blocked** until verified signing inputs exist.

## Hosting behavior (already configured)

- Vite copies `public/` → `dist/` at build time.
- `vercel.json` SPA rewrite matches only paths **without a `.`**, so:
  - `/.well-known/assetlinks.json` is **not** rewritten to `index.html`
  - `/.well-known/apple-app-site-association` is **not** rewritten (path contains `.well-known`)
  - `/hangout/:uuid` and `/experience/:uuid` continue to SPA
- Explicit `Content-Type: application/json` headers are set for both well-known association paths.

## Blocked until verified credentials

| Input | Where to obtain | Used in |
|-------|-----------------|---------|
| Android release SHA-256 cert fingerprint(s) | `keytool -list -v -keystore <release.keystore> -alias echotoo` (see `RELEASE_SIGNING_GUIDE.md`). Also include Play App Signing cert SHA-256 from Play Console → App integrity if Play re-signs. | `assetlinks.json` → `sha256_cert_fingerprints` |
| Apple Team ID (10-char) | [Apple Developer](https://developer.apple.com/account) → Membership details, or Xcode team settings | `apple-app-site-association` → `appID` prefix |
| Package / bundle ID | Already known: `com.echotoo.app` | Both files |
| Canonical host | Prefer `www.echotoo.com`. Apex `echotoo.com` must either serve the **same** association files or redirect in a way that does not break OS verification — decide before native phase. | Association hosting |

## Final file locations (when unblocked)

Place **verified** files only (not templates) here so Vite ships them:

```
public/.well-known/assetlinks.json
public/.well-known/apple-app-site-association
```

Templates (examples only — **not** under `public/`, not deployed):

```
docs/deep-links/templates/assetlinks.json.example
docs/deep-links/templates/apple-app-site-association.example
```

## Exact final document shapes

### `assetlinks.json`

JSON array. Replace `REPLACE_WITH_RELEASE_SHA256` (and optionally Play App Signing SHA-256) with real uppercase hex fingerprints (colon-separated as returned by keytool, or colonless — both accepted by Google; keep consistent with Play Console format).

```json
[
  {
    "relation": ["delegate_permission/common.handle_all_urls"],
    "target": {
      "namespace": "android_app",
      "package_name": "com.echotoo.app",
      "sha256_cert_fingerprints": [
        "REPLACE_WITH_RELEASE_SHA256"
      ]
    }
  }
]
```

Path statements are not required in assetlinks for basic App Links; path allowlisting is done in the Android intent-filter (later native phase).

### `apple-app-site-association`

No file extension. Replace `REPLACE_WITH_APPLE_TEAM_ID`. Keep paths aligned with existing share URLs only.

```json
{
  "applinks": {
    "apps": [],
    "details": [
      {
        "appID": "REPLACE_WITH_APPLE_TEAM_ID.com.echotoo.app",
        "paths": [
          "/hangout/*",
          "/experience/*"
        ]
      }
    ]
  }
}
```

Optional later (not Phase 1): `/u/*` if profile Universal Links are desired.

## HTTPS deployment checks (after real files are published)

```bash
curl -sI https://www.echotoo.com/.well-known/assetlinks.json
curl -s https://www.echotoo.com/.well-known/assetlinks.json

curl -sI https://www.echotoo.com/.well-known/apple-app-site-association
curl -s https://www.echotoo.com/.well-known/apple-app-site-association
```

Expect HTTP 200, `Content-Type` containing `application/json`, valid JSON body, **no** HTML SPA shell.

Google: [Statement List Generator / Tester](https://developers.google.com/digital-asset-links/tools/generator)  
Apple: device Associated Domains diagnostics / CDN cache may take time.

## Out of scope for Phase 1

- Native Android intent-filters / iOS Associated Domains entitlements
- Capacitor `appUrlOpen` HTTPS handling
- Mobile web install banner
- Auth return-path / OAuth / push changes
- Commits, pushes, deployments, `cap sync`
