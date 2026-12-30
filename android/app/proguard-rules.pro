# The app intentionally uses a small WebView shell and no third-party libraries.
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}
