# ASO Store Android APK

This is a small native Android WebView shell for the **ASO Store** storefront, packaged with the Android app name **ASO Store**.
It has no third-party Android dependencies.

- The current bilingual store is copied into the APK as `assets/store/` during
  `prepareStoreAssets` and `prepareStoreHtml`, so the app opens even offline.
- `MainActivity` exposes a narrow `AsoNative.getCatalog()` bridge. It retrieves
  `https://yassin-amr-s-works.vercel.app/api/store` with an HTTPS `HttpURLConnection`;
  the web app uses that response instead of a cross-origin browser request.
- If the live catalog cannot be reached, `AsoNative.getFallbackCatalog()` reads the
  bundled `catalog.json` directly from APK assets. This avoids relying on `fetch`
  from a `file:` WebView page and keeps offline mode functional.
- External app links open in the phone browser; the store itself stays in the app.
- Update alerts use the native notification bridge and a 30-second catalog snapshot
  check. Android 13+ requests `POST_NOTIFICATIONS`; notification destinations are
  restricted to the three approved app URLs.

## Build

Use JDK 17, Android SDK platform 34 and build-tools 34.0.0:

```bash
cd android
./gradlew :app:assembleDebug
```

The Gradle debug output is `app/build/outputs/apk/debug/app-debug.apk`; the
workflow copies it to **`app/build/outputs/apk/debug/ASO-Store.apk`** before
uploading the `aso-store-apk` artifact.

The workflow `.github/workflows/aso-store-apk.yml` performs the same build on GitHub
Actions and uploads `aso-store-apk` as an Actions artifact. Debug signing is
suitable for installation and testing. For Google Play or a public release, create
a release keystore and configure a release signing config; do not reuse a debug
keystore for a production release.
