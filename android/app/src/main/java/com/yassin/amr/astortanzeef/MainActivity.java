package com.yassin.amr.astortanzeef;

import android.Manifest;
import android.app.Activity;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.View;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** A dependency-free native ASO Store shell with local update notifications. */
public class MainActivity extends Activity {
    private static final String STORE_URL = "file:///android_asset/store/index.html";
    private static final String CATALOG_URL = "https://yassin-amr-s-works.vercel.app/api/store";
    private static final String CHANNEL_ID = "aso_store_updates";
    private static final int REQUEST_NOTIFICATIONS = 41;
    private static final long POLL_INTERVAL_MS = 30_000L;
    private static final Set<String> ALLOWED_APP_URLS = new HashSet<>(Arrays.asList(
            "https://t-m-d-ai.vercel.app/",
            "https://nova-os-topaz-rho.vercel.app/",
            "https://muslim-wa-bas-ai-assistant-1.vercel.app/"
    ));

    private WebView webView;
    private ProgressBar progressBar;
    private SharedPreferences preferences;
    private Handler updateHandler;
    private ExecutorService catalogExecutor;
    private Runnable updatePoller;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        preferences = getSharedPreferences("aso_store", MODE_PRIVATE);
        updateHandler = new Handler(Looper.getMainLooper());
        catalogExecutor = Executors.newSingleThreadExecutor();

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(Color.rgb(245, 248, 247));

        progressBar = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        progressBar.setMax(100);
        progressBar.setLayoutParams(new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, 5));
        root.addView(progressBar);

        webView = new WebView(this);
        root.addView(webView, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, 0, 1.0f));
        setContentView(root);

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setLoadsImagesAutomatically(true);
        settings.setUseWideViewPort(true);
        settings.setLoadWithOverviewMode(true);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setAllowFileAccessFromFileURLs(false);
        settings.setAllowUniversalAccessFromFileURLs(false);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        }

        webView.setBackgroundColor(Color.rgb(245, 248, 247));
        webView.addJavascriptInterface(new NativeBridge(), "AsoNative");
        webView.setWebViewClient(new StoreWebViewClient());
        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onProgressChanged(WebView view, int newProgress) {
                progressBar.setProgress(newProgress);
                progressBar.setVisibility(newProgress == 100 ? View.GONE : View.VISIBLE);
            }
        });

        if (savedInstanceState == null || webView.restoreState(savedInstanceState) == null) {
            webView.loadUrl(STORE_URL);
        }
        startCatalogPoller();
    }

    private boolean openLink(String value) {
        if (value == null) return true;
        if (value.startsWith("file:///android_asset/")) return false;
        try {
            Uri uri = Uri.parse(value);
            String scheme = uri.getScheme();
            // Do not let a compromised page turn the WebView into a file/content
            // intent launcher. Only ordinary web links leave the shell.
            if (!"https".equalsIgnoreCase(scheme) && !"http".equalsIgnoreCase(scheme)) return true;
            Intent intent = new Intent(Intent.ACTION_VIEW, uri);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(intent);
        } catch (RuntimeException exception) {
            Toast.makeText(this, "No app is available to open this link.", Toast.LENGTH_SHORT).show();
        }
        return true;
    }

    private class StoreWebViewClient extends WebViewClient {
        @Override
        public boolean shouldOverrideUrlLoading(WebView view, String url) {
            return openLink(url);
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            return openLink(request.getUrl().toString());
        }

        @Override
        public void onPageStarted(WebView view, String url, android.graphics.Bitmap favicon) {
            progressBar.setVisibility(View.VISIBLE);
        }

        @Override
        public void onPageFinished(WebView view, String url) {
            progressBar.setVisibility(View.GONE);
        }
    }

    /** Public catalog reads plus the user-controlled native notification controls. */
    public class NativeBridge {
        @JavascriptInterface
        public String getCatalog() {
            return fetchCatalog();
        }

        @JavascriptInterface
        public String getFallbackCatalog() {
            InputStream input = null;
            try {
                input = MainActivity.this.getAssets().open("store/catalog.json");
                return readCatalog(input);
            } catch (IOException | RuntimeException exception) {
                return "";
            } finally {
                if (input != null) {
                    try { input.close(); } catch (IOException ignored) { }
                }
            }
        }

        @JavascriptInterface
        public String getCatalogUrl() {
            return CATALOG_URL;
        }

        @JavascriptInterface
        public String enableNotifications() {
            ensureNotificationChannel();
            if (!hasNotificationPermission()) {
                preferences.edit().putBoolean("notifications_enabled", true).apply();
                runOnUiThread(() -> requestPermissions(
                        new String[]{Manifest.permission.POST_NOTIFICATIONS}, REQUEST_NOTIFICATIONS));
                return result(true, true, false);
            }
            preferences.edit().putBoolean("notifications_enabled", true).apply();
            return result(true, false, true);
        }

        @JavascriptInterface
        public String disableNotifications() {
            preferences.edit().putBoolean("notifications_enabled", false).apply();
            return result(true, false, false);
        }

        @JavascriptInterface
        public String areNotificationsEnabled() {
            boolean enabled = preferences.getBoolean("notifications_enabled", false) && hasNotificationPermission();
            return result(true, false, enabled);
        }

        @JavascriptInterface
        public String showUpdateNotification(String raw) {
            try {
                JSONObject payload = new JSONObject(raw);
                String url = payload.optString("url", "");
                if (!ALLOWED_APP_URLS.contains(url)) return result(false, false, false);
                String title = cleanText(payload.optString("title", "ASO Store"), 180);
                String body = cleanText(payload.optString("body", ""), 1800);
                runOnUiThread(() -> displayNotification(title, body, url));
                return result(true, false, true);
            } catch (Exception exception) {
                return result(false, false, false);
            }
        }
    }

    private static String result(boolean ok, boolean pending, boolean enabled) {
        return "{\"ok\":" + ok + ",\"pending\":" + pending + ",\"enabled\":" + enabled + "}";
    }

    private boolean hasNotificationPermission() {
        return Build.VERSION.SDK_INT < 33 || checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)
                == PackageManager.PERMISSION_GRANTED;
    }

    private void ensureNotificationChannel() {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationChannel channel = new NotificationChannel(
                CHANNEL_ID, "ASO Store updates", NotificationManager.IMPORTANCE_HIGH);
        channel.setDescription("Notifications when Aso AI, sound ASO, or HatSally is updated");
        NotificationManager manager = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (manager != null) manager.createNotificationChannel(channel);
    }

    private void displayNotification(String title, String body, String url) {
        if (!preferences.getBoolean("notifications_enabled", false) || !hasNotificationPermission()) return;
        ensureNotificationChannel();
        NotificationManager manager = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (manager == null) return;

        Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent contentIntent = PendingIntent.getActivity(
                this, url.hashCode(), intent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Notification.Builder builder = Build.VERSION.SDK_INT >= 26
                ? new Notification.Builder(this, CHANNEL_ID)
                : new Notification.Builder(this);
        builder.setSmallIcon(android.R.drawable.stat_notify_sync)
                .setContentTitle(title)
                .setContentText(body)
                .setStyle(new Notification.BigTextStyle().bigText(body))
                .setContentIntent(contentIntent)
                .setAutoCancel(true)
                .setCategory(Notification.CATEGORY_STATUS);
        manager.notify(url.hashCode(), builder.build());
    }

    private static String cleanText(String value, int maxLength) {
        if (value == null) return "";
        String clean = value.replaceAll("[\\p{Cntrl}]", " ").replaceAll("\\s+", " ").trim();
        return clean.length() > maxLength ? clean.substring(0, maxLength) : clean;
    }

    private void startCatalogPoller() {
        updatePoller = new Runnable() {
            @Override
            public void run() {
                if (catalogExecutor.isShutdown()) return;
                catalogExecutor.execute(() -> {
                    String raw = fetchCatalog();
                    if (raw != null && !raw.isEmpty()) processCatalogSnapshot(raw);
                });
                updateHandler.postDelayed(this, POLL_INTERVAL_MS);
            }
        };
        // The first snapshot establishes a baseline and never sends a burst of
        // old notifications. Later snapshots are compared by revision.
        updateHandler.postDelayed(updatePoller, 5000L);
    }

    private void processCatalogSnapshot(String raw) {
        try {
            JSONObject payload = new JSONObject(raw);
            JSONArray items = payload.optJSONArray("items");
            String revision = payload.optString("revision", "");
            if (items == null || items.length() != 3 || revision.isEmpty() || !isFixedCatalog(items)) return;

            String previousRevision = preferences.getString("catalog_revision", "");
            String previousItems = preferences.getString("catalog_items", "[]");
            if (!previousRevision.isEmpty() && !previousRevision.equals(revision)) {
                notifyChangedApps(previousItems, items);
            }
            preferences.edit()
                    .putString("catalog_revision", revision)
                    .putString("catalog_items", items.toString())
                    .apply();
        } catch (Exception exception) {
            // A malformed response must not crash the native shell.
        }
    }

    private static boolean isFixedCatalog(JSONArray items) {
        Set<String> urls = new HashSet<>();
        for (int i = 0; i < items.length(); i++) {
            JSONObject item = items.optJSONObject(i);
            if (item == null) return false;
            String url = item.optString("url", "");
            if (!ALLOWED_APP_URLS.contains(url) || !urls.add(url)) return false;
        }
        return urls.size() == 3;
    }

    private void notifyChangedApps(String previousRaw, JSONArray current) {
        Map<String, JSONObject> previous = new HashMap<>();
        try {
            JSONArray oldItems = new JSONArray(previousRaw);
            for (int i = 0; i < oldItems.length(); i++) {
                JSONObject item = oldItems.optJSONObject(i);
                if (item != null) previous.put(item.optString("id", item.optString("url", "")), item);
            }
        } catch (Exception ignored) { }

        boolean arabic = Locale.getDefault().getLanguage().equals("ar");
        String[] fields = {"title", "titleAr", "description", "descriptionAr", "image", "favicon", "category", "updatedAt"};
        for (int i = 0; i < current.length(); i++) {
            JSONObject item = current.optJSONObject(i);
            if (item == null) continue;
            String id = item.optString("id", item.optString("url", ""));
            JSONObject old = previous.get(id);
            boolean changed = old == null;
            if (old != null) {
                for (String field : fields) {
                    if (!old.optString(field, "").equals(item.optString(field, ""))) {
                        changed = true;
                        break;
                    }
                }
            }
            if (!changed) continue;

            String url = item.optString("url", "");
            if (!ALLOWED_APP_URLS.contains(url)) continue;
            String appName = cleanText(arabic
                    ? item.optString("titleAr", item.optString("title", url))
                    : item.optString("title", item.optString("titleAr", url)), 120);
            String siteName = cleanText(item.optString("host", Uri.parse(url).getHost()), 120);
            String title = arabic ? "ASO Store · تحديث " + appName : "ASO Store · " + appName + " updated";
            String body = arabic
                    ? appName + " — " + siteName + " " + url
                    : appName + " was updated on " + siteName + ". " + url;
            try {
                JSONObject notification = new JSONObject();
                notification.put("title", title);
                notification.put("body", body);
                notification.put("url", url);
                showNativeNotification(notification.toString());
            } catch (Exception ignored) { }
        }
    }

    private void showNativeNotification(String raw) {
        try {
            JSONObject payload = new JSONObject(raw);
            String url = payload.optString("url", "");
            if (!ALLOWED_APP_URLS.contains(url)) return;
            String title = cleanText(payload.optString("title", "ASO Store"), 180);
            String body = cleanText(payload.optString("body", ""), 1800);
            runOnUiThread(() -> displayNotification(title, body, url));
        } catch (Exception ignored) { }
    }

    private static String readCatalog(InputStream input) throws IOException {
        if (input == null) return "";
        ByteArrayOutputStream output = new ByteArrayOutputStream();
        byte[] buffer = new byte[8192];
        int total = 0;
        int count;
        while ((count = input.read(buffer)) != -1) {
            total += count;
            if (total > 4 * 1024 * 1024) return "";
            output.write(buffer, 0, count);
        }
        return new String(output.toByteArray(), StandardCharsets.UTF_8);
    }

    private static String fetchCatalog() {
        HttpURLConnection connection = null;
        try {
            connection = (HttpURLConnection) new URL(CATALOG_URL).openConnection();
            connection.setConnectTimeout(8000);
            connection.setReadTimeout(8000);
            // The destination is fixed; never follow an unvalidated redirect.
            connection.setInstanceFollowRedirects(false);
            connection.setRequestProperty("Accept", "application/json");
            connection.setRequestProperty("User-Agent", "ASO Store/1.0");
            int status = connection.getResponseCode();
            if (status < 200 || status >= 300) return "";
            InputStream input = connection.getInputStream();
            try {
                return readCatalog(input);
            } finally {
                if (input != null) input.close();
            }
        } catch (IOException | RuntimeException exception) {
            return "";
        } finally {
            if (connection != null) connection.disconnect();
        }
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        if (webView != null) webView.saveState(outState);
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) webView.goBack();
        else super.onBackPressed();
    }

    @Override
    protected void onPause() {
        if (webView != null) webView.onPause();
        super.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (webView != null) webView.onResume();
    }

    @Override
    protected void onDestroy() {
        if (updateHandler != null && updatePoller != null) updateHandler.removeCallbacks(updatePoller);
        if (catalogExecutor != null) catalogExecutor.shutdownNow();
        if (webView != null) {
            webView.removeJavascriptInterface("AsoNative");
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }
}
