# EchoToo — Native App Links / Universal Links

**Canonical host:** `www.echotoo.com`  
**Application / bundle ID:** `com.echotoo.app`  
**Content paths:** `/hangout/*`, `/experience/*`

This document records the **native** side of verified HTTPS links. Domain association files (`assetlinks.json` / `apple-app-site-association`) still require real signing credentials (see `DOMAIN_ASSOCIATION.md`).

## iOS (tracked)

File: `ios/App/App/App.entitlements`

```xml
<key>com.apple.developer.associated-domains</key>
<array>
  <string>applinks:www.echotoo.com</string>
</array>
```

Preserve existing `aps-environment` and Sign in with Apple keys.  
`npx cap sync ios` normally keeps this file; a full `cap add ios` / regenerated `ios/` tree may drop it — re-check after regeneration.

## Android (local / gitignored)

The `android/` directory is **gitignored**. The HTTPS App Links filter lives only on machines that have a generated Android project.

### Exact intent-filter (MainActivity)

File: `android/app/src/main/AndroidManifest.xml`  
Keep the existing OAuth `com.echotoo.app://auth/callback` filter. Add this **separate** filter:

```xml
<!-- HTTPS App Links: www.echotoo.com hangout/experience only -->
<intent-filter android:autoVerify="true">
    <action android:name="android.intent.action.VIEW" />
    <category android:name="android.intent.category.DEFAULT" />
    <category android:name="android.intent.category.BROWSABLE" />
    <data
        android:scheme="https"
        android:host="www.echotoo.com"
        android:pathPrefix="/hangout/" />
    <data
        android:scheme="https"
        android:host="www.echotoo.com"
        android:pathPrefix="/experience/" />
</intent-filter>
```

Do **not** change `applicationId` (`com.echotoo.app`), namespace, OAuth filter, or unrelated services.

### Preserve / reapply after regeneration

1. After `npx cap add android` or any wipe of `android/`, open `android/app/src/main/AndroidManifest.xml`.
2. Confirm OAuth custom-scheme filter is still present (Capacitor may not restore customizations).
3. Paste the HTTPS `intent-filter` above into `MainActivity` (alongside OAuth; do not merge into the LAUNCHER filter).
4. Confirm `android/app/build.gradle` still has `applicationId "com.echotoo.app"`.
5. Optional check: search the manifest for `android:autoVerify="true"` and `pathPrefix="/hangout/"`.

`npx cap sync android` usually **does not** overwrite custom `AndroidManifest` intent-filters, but treat a fresh platform add as a reapply event. Keep this file as the source of truth for the snippet.

## Activation still required

1. Publish real `public/.well-known/assetlinks.json` and `apple-app-site-association` with verified SHA-256 / Team ID.
2. Deploy to `https://www.echotoo.com` and verify with curl / Google Statement List Tester.
3. Rebuild and install release (or Play/TestFlight) builds; confirm Associated Domains capability is enabled for the Apple team.
4. Device-test cold/warm opens of `/hangout/:uuid` and `/experience/:uuid`.
