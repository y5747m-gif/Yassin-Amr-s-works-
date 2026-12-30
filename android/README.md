# Astor Tanzeef Android APK

This is a small native Android WebView shell for **استور تنظيف / Astor Tanzeef**.
It has no third-party Android dependencies.

- The current bilingual store is copied into the APK as `assets/store/` during
  `prepareStoreAssets` and `prepareStoreHtml`, so the app opens even offline.
- `MainActivity` exposes a narrow `AstorNative.getCatalog()` bridge. It retrieves
  `https://yassin-amr-s-works.vercel.app/api/store` with an HTTPS `HttpURLConnection`;
  the web app uses that response instead of a cross-origin browser request.
- If the live catalog cannot be reached, `AstorNative.getFallbackCatalog()` reads the
  bundled `catalog.json` directly from APK assets. This avoids relying on `fetch`
  from a `file:` WebView page and keeps offline mode functional.
- External app links open in the phone browser; the store itself stays in the app.

## Build

Use JDK 17, Android SDK platform 34 and build-tools 34.0.0:

```bash
cd android
./gradlew :app:assembleDebug
```

The signed debug APK is written to
`app/build/outputs/apk/debug/app-debug.apk`.

The workflow `.github/workflows/astor-apk.yml` performs the same build on GitHub
Actions and uploads `astor-tanzeef-apk` as an Actions artifact. Debug signing is
suitable for installation and testing. For Google Play or a public release, create
a release keystore and configure a release signing config; do not reuse a debug
keystore for a production release.
