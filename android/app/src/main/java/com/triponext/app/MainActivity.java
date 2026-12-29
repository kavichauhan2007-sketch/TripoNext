package com.triponext.app;

import android.Manifest;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.speech.RecognizerIntent;
import android.view.View;
import android.view.Window;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.WebView;
import androidx.core.app.ActivityCompat;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import androidx.core.content.FileProvider;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebChromeClient;
import java.io.BufferedInputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.ArrayList;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {
    private static final String PREFS_NAME = "triponext_ui_prefs";
    private static final String KEY_IS_DARK = "is_dark_mode";
    private static final String APK_DIR = "updates";
    private static final String APK_NAME = "TripoNext-latest.apk";
    private static final int REQ_RECORD_AUDIO = 4201;
    private static final int REQ_SPEECH_RECOGNIZER = 4202;
    private static final int REQ_POST_NOTIFICATIONS = 4203;
    private static final String NOTIF_CHANNEL_ID = "triponext_alerts";

    private volatile boolean pendingInstallAfterPermission = false;
    private volatile boolean downloadInProgress = false;
    private volatile String pendingVoiceLang = "en-IN";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
        boolean isDark = prefs.getBoolean(KEY_IS_DARK, false);
        createNotificationChannel();
        applySystemBars(
            isDark ? "#0B0B0C" : "#8DB9F0",
            isDark ? "#0B0B0C" : "#CFE2FA",
            isDark
        );

        if (this.bridge != null && this.bridge.getWebView() != null) {
            WebView webView = this.bridge.getWebView();
            webView.addJavascriptInterface(new ThemeBridge(), "TripoNextNative");
            webView.setWebChromeClient(new BridgeWebChromeClient(this.bridge) {
                @Override
                public void onPermissionRequest(final PermissionRequest request) {
                    runOnUiThread(() -> {
                        try {
                            String[] resources = request.getResources();
                            boolean wantsAudio = false;
                            for (String r : resources) {
                                if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(r)) {
                                    wantsAudio = true;
                                }
                            }
                            if (wantsAudio && ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
                                request.grant(resources);
                                return;
                            }
                        } catch (Exception ignored) {}
                        super.onPermissionRequest(request);
                    });
                }
            });
        }
    }

    private void emitVoiceResult(String text) {
        runOnUiThread(() -> {
            if (this.bridge == null || this.bridge.getWebView() == null) return;
            String safe = JSONObject.quote(text != null ? text : "");
            this.bridge.getWebView().evaluateJavascript(
                "if(window.__onTripoNextVoiceResult){window.__onTripoNextVoiceResult(" + safe + ");}",
                null
            );
        });
    }

    private void emitVoiceError(String message) {
        runOnUiThread(() -> {
            if (this.bridge == null || this.bridge.getWebView() == null) return;
            String safe = JSONObject.quote(message != null ? message : "Voice input failed.");
            this.bridge.getWebView().evaluateJavascript(
                "if(window.__onTripoNextVoiceError){window.__onTripoNextVoiceError(" + safe + ");}",
                null
            );
        });
    }

    private void launchNativeSpeechRecognizer(String langCode) {
        runOnUiThread(() -> {
            try {
                Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
                intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
                intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, (langCode != null && !langCode.isEmpty()) ? langCode : "en-IN");
                intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, (langCode != null && !langCode.isEmpty()) ? langCode : "en-IN");
                intent.putExtra(RecognizerIntent.EXTRA_PROMPT, "Speak: From, To, Days & Budget");
                startActivityForResult(intent, REQ_SPEECH_RECOGNIZER);
            } catch (ActivityNotFoundException e) {
                emitVoiceError("Google Voice Search is not installed on this phone.");
            } catch (Exception e) {
                emitVoiceError("Could not start microphone: " + e.getMessage());
            }
        });
    }

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            try {
                NotificationChannel channel = new NotificationChannel(
                    NOTIF_CHANNEL_ID,
                    "TripoNext Updates & Alerts",
                    NotificationManager.IMPORTANCE_HIGH
                );
                channel.setDescription("Buddy messages, trip requests, booking updates & alerts");
                channel.enableVibration(true);
                NotificationManager mgr = getSystemService(NotificationManager.class);
                if (mgr != null) mgr.createNotificationChannel(channel);
            } catch (Exception ignored) {}
        }
    }

    private void emitNotifPermission(boolean granted) {
        runOnUiThread(() -> {
            if (this.bridge == null || this.bridge.getWebView() == null) return;
            this.bridge.getWebView().evaluateJavascript(
                "if(window.__onTripoNextNotifPermission){window.__onTripoNextNotifPermission(" + (granted ? "true" : "false") + ");}",
                null
            );
        });
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == REQ_RECORD_AUDIO) {
            if (grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED) {
                launchNativeSpeechRecognizer(pendingVoiceLang);
            } else {
                emitVoiceError("Microphone permission denied. Allow mic in App Settings.");
            }
        } else if (requestCode == REQ_POST_NOTIFICATIONS) {
            boolean ok = grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED;
            emitNotifPermission(ok);
        }
    }

    @Override
    @SuppressWarnings("deprecation")
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == REQ_SPEECH_RECOGNIZER) {
            if (resultCode == RESULT_OK && data != null) {
                ArrayList<String> results = data.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS);
                if (results != null && !results.isEmpty() && results.get(0) != null && !results.get(0).trim().isEmpty()) {
                    emitVoiceResult(results.get(0).trim());
                } else {
                    emitVoiceError("Could not hear anything. Please speak clearly and try again.");
                }
            } else {
                emitVoiceError("");
            }
        }
    }

    @Override
    public void onResume() {
        super.onResume();
        if (pendingInstallAfterPermission) {
            pendingInstallAfterPermission = false;
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O || getPackageManager().canRequestPackageInstalls()) {
                File apk = getCachedApkFile();
                if (apk.exists() && apk.length() > 100000L) {
                    launchNativeInstaller(apk);
                }
            } else {
                emitUpdateProgress(100, "permission_denied", "Please allow 'Install unknown apps' for TripoNext to finish updating.");
            }
        }
    }

    private File getCachedApkFile() {
        File dir = new File(getCacheDir(), APK_DIR);
        if (!dir.exists()) dir.mkdirs();
        return new File(dir, APK_NAME);
    }

    private void emitUpdateProgress(int percent, String status, String message) {
        runOnUiThread(() -> {
            if (this.bridge == null) return;
            WebView webView = this.bridge.getWebView();
            if (webView == null) return;
            String safeStatus = JSONObject.quote(status != null ? status : "");
            String safeMsg = JSONObject.quote(message != null ? message : "");
            String js = "if(window.__onTripoNextUpdateProgress){window.__onTripoNextUpdateProgress("
                + percent + "," + safeStatus + "," + safeMsg + ");}";
            webView.evaluateJavascript(js, null);
        });
    }

    private void launchNativeInstaller(File apkFile) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !getPackageManager().canRequestPackageInstalls()) {
                pendingInstallAfterPermission = true;
                emitUpdateProgress(100, "permission_required", "Allow 'Install unknown apps' for TripoNext once — the update will open automatically.");
                Intent settingsIntent = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES);
                settingsIntent.setData(Uri.parse("package:" + getPackageName()));
                settingsIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(settingsIntent);
                return;
            }

            String authority = getPackageName() + ".fileprovider";
            Uri apkUri = FileProvider.getUriForFile(this, authority, apkFile);
            Intent intent = new Intent(Intent.ACTION_VIEW);
            intent.setDataAndType(apkUri, "application/vnd.android.package-archive");
            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            emitUpdateProgress(100, "installing", "Opening Android update dialog...");
            startActivity(intent);
        } catch (Exception e) {
            emitUpdateProgress(0, "error", "Could not open installer: " + e.getMessage());
        }
    }

    private HttpURLConnection openFollowingRedirects(String initialUrl) throws Exception {
        String currentUrl = initialUrl;
        for (int i = 0; i < 6; i++) {
            URL url = new URL(currentUrl);
            if (!"https".equalsIgnoreCase(url.getProtocol())) {
                throw new SecurityException("Only HTTPS update URLs are allowed.");
            }
            HttpURLConnection conn = (HttpURLConnection) url.openConnection();
            conn.setInstanceFollowRedirects(false);
            conn.setConnectTimeout(15000);
            conn.setReadTimeout(30000);
            conn.setRequestProperty("User-Agent", "TripoNext-Android-Updater");
            conn.connect();

            int code = conn.getResponseCode();
            if (code == HttpURLConnection.HTTP_MOVED_PERM
                || code == HttpURLConnection.HTTP_MOVED_TEMP
                || code == HttpURLConnection.HTTP_SEE_OTHER
                || code == 307
                || code == 308) {
                String location = conn.getHeaderField("Location");
                conn.disconnect();
                if (location == null || location.isEmpty()) {
                    throw new Exception("Redirect without Location header");
                }
                currentUrl = new URL(url, location).toString();
                continue;
            }
            if (code < 200 || code >= 300) {
                conn.disconnect();
                throw new Exception("Download failed (HTTP " + code + ")");
            }
            return conn;
        }
        throw new Exception("Too many redirects while downloading update");
    }

    @SuppressWarnings("deprecation")
    private void applySystemBars(String statusHex, String navHex, boolean isDark) {
        runOnUiThread(() -> {
            Window window = getWindow();
            if (window == null) return;
            try {
                int statusColor = Color.parseColor(statusHex);
                int navColor = Color.parseColor(navHex);
                window.setStatusBarColor(statusColor);
                window.setNavigationBarColor(navColor);
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    window.setNavigationBarContrastEnforced(false);
                }
                View decor = window.getDecorView();
                decor.setBackgroundColor(navColor);
                WindowInsetsControllerCompat controller = new WindowInsetsControllerCompat(window, decor);
                controller.setAppearanceLightStatusBars(!isDark);
                controller.setAppearanceLightNavigationBars(!isDark);
            } catch (Exception ignored) {}
        });
    }

    public class ThemeBridge {
        @JavascriptInterface
        public void setSystemBars(String statusHex, String navHex, boolean isDark) {
            getSharedPreferences(PREFS_NAME, MODE_PRIVATE)
                .edit()
                .putBoolean(KEY_IS_DARK, isDark)
                .apply();
            applySystemBars(statusHex, navHex, isDark);
        }

        @JavascriptInterface
        @SuppressWarnings("deprecation")
        public long getAppVersionCode() {
            try {
                PackageInfo info = getPackageManager().getPackageInfo(getPackageName(), 0);
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                    return info.getLongVersionCode();
                }
                return info.versionCode;
            } catch (Exception e) {
                return 0L;
            }
        }

        @JavascriptInterface
        public String getAppVersionName() {
            try {
                PackageInfo info = getPackageManager().getPackageInfo(getPackageName(), 0);
                return info.versionName != null ? info.versionName : "0.0.0";
            } catch (Exception e) {
                return "0.0.0";
            }
        }

        @JavascriptInterface
        public boolean canInstallPackages() {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return true;
            return getPackageManager().canRequestPackageInstalls();
        }

        @JavascriptInterface
        public boolean hasCachedApk() {
            File apk = getCachedApkFile();
            return apk.exists() && apk.length() > 500000L;
        }

        @JavascriptInterface
        public boolean areNotificationsEnabled() {
            try {
                boolean enabled = NotificationManagerCompat.from(MainActivity.this).areNotificationsEnabled();
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    return enabled && ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED;
                }
                return enabled;
            } catch (Exception e) {
                return false;
            }
        }

        @JavascriptInterface
        public void requestNotificationPermission() {
            runOnUiThread(() -> {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    if (ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED) {
                        emitNotifPermission(true);
                        return;
                    }
                    ActivityCompat.requestPermissions(
                        MainActivity.this,
                        new String[]{Manifest.permission.POST_NOTIFICATIONS},
                        REQ_POST_NOTIFICATIONS
                    );
                } else {
                    boolean enabled = NotificationManagerCompat.from(MainActivity.this).areNotificationsEnabled();
                    if (!enabled) {
                        try {
                            Intent i = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS);
                            i.putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName());
                            startActivity(i);
                        } catch (Exception ignored) {}
                    }
                    emitNotifPermission(enabled);
                }
            });
        }

        @JavascriptInterface
        public boolean showLocalNotification(final String title, final String body, final int notifId) {
            try {
                if (!areNotificationsEnabled()) return false;
                createNotificationChannel();
                Intent openIntent = new Intent(MainActivity.this, MainActivity.class);
                openIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
                int piFlags = Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
                    ? (PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE)
                    : PendingIntent.FLAG_UPDATE_CURRENT;
                PendingIntent pi = PendingIntent.getActivity(MainActivity.this, notifId, openIntent, piFlags);

                NotificationCompat.Builder builder = new NotificationCompat.Builder(MainActivity.this, NOTIF_CHANNEL_ID)
                    .setSmallIcon(getApplicationInfo().icon)
                    .setContentTitle(title != null && !title.isEmpty() ? title : "TripoNext")
                    .setContentText(body != null ? body : "")
                    .setStyle(new NotificationCompat.BigTextStyle().bigText(body != null ? body : ""))
                    .setPriority(NotificationCompat.PRIORITY_HIGH)
                    .setAutoCancel(true)
                    .setContentIntent(pi);

                NotificationManagerCompat.from(MainActivity.this).notify(notifId, builder.build());
                return true;
            } catch (Exception e) {
                return false;
            }
        }

        @JavascriptInterface
        public void startNativeVoiceInput(final String langCode) {
            pendingVoiceLang = (langCode != null && !langCode.trim().isEmpty()) ? langCode.trim() : "en-IN";
            runOnUiThread(() -> {
                if (ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
                    ActivityCompat.requestPermissions(MainActivity.this, new String[]{Manifest.permission.RECORD_AUDIO}, REQ_RECORD_AUDIO);
                    return;
                }
                launchNativeSpeechRecognizer(pendingVoiceLang);
            });
        }

        @JavascriptInterface
        public void clearCachedApk() {
            try {
                File apk = getCachedApkFile();
                if (apk.exists()) apk.delete();
            } catch (Exception ignored) {}
        }

        @JavascriptInterface
        public void installCachedApk() {
            File apk = getCachedApkFile();
            if (!apk.exists() || apk.length() <= 500000L) {
                emitUpdateProgress(0, "error", "No downloaded update found. Please tap Update Now.");
                return;
            }
            launchNativeInstaller(apk);
        }

        @JavascriptInterface
        public boolean savePdfBase64(final String base64Data, final String rawFilename) {
            try {
                if (base64Data == null || base64Data.trim().isEmpty()) return false;
                String cleanBase64 = base64Data;
                int comma = cleanBase64.indexOf(',');
                if (comma >= 0) cleanBase64 = cleanBase64.substring(comma + 1);
                byte[] pdfBytes = android.util.Base64.decode(cleanBase64, android.util.Base64.DEFAULT);
                String safeName = (rawFilename != null && !rawFilename.trim().isEmpty())
                    ? rawFilename.replaceAll("[^a-zA-Z0-9._-]", "_")
                    : "TripoNext_Itinerary.pdf";
                if (!safeName.toLowerCase().endsWith(".pdf")) safeName += ".pdf";

                Uri fileUri = null;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    android.content.ContentValues values = new android.content.ContentValues();
                    values.put(android.provider.MediaStore.Downloads.DISPLAY_NAME, safeName);
                    values.put(android.provider.MediaStore.Downloads.MIME_TYPE, "application/pdf");
                    values.put(android.provider.MediaStore.Downloads.RELATIVE_PATH, android.os.Environment.DIRECTORY_DOWNLOADS);
                    Uri inserted = getContentResolver().insert(android.provider.MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                    if (inserted != null) {
                        java.io.OutputStream os = getContentResolver().openOutputStream(inserted);
                        if (os != null) {
                            os.write(pdfBytes);
                            os.flush();
                            os.close();
                            fileUri = inserted;
                        }
                    }
                }

                // Always keep a shareable cache copy for immediate open via FileProvider
                File pdfDir = new File(getCacheDir(), "pdfs");
                if (!pdfDir.exists()) pdfDir.mkdirs();
                File pdfFile = new File(pdfDir, safeName);
                FileOutputStream fos = new FileOutputStream(pdfFile);
                fos.write(pdfBytes);
                fos.flush();
                fos.close();

                final Uri openUri = FileProvider.getUriForFile(MainActivity.this, getPackageName() + ".fileprovider", pdfFile);
                final String finalName = safeName;
                runOnUiThread(() -> {
                    android.widget.Toast.makeText(MainActivity.this, "PDF saved to Downloads: " + finalName, android.widget.Toast.LENGTH_LONG).show();
                    try {
                        Intent viewIntent = new Intent(Intent.ACTION_VIEW);
                        viewIntent.setDataAndType(openUri, "application/pdf");
                        viewIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                        startActivity(Intent.createChooser(viewIntent, "Open " + finalName));
                    } catch (Exception ignored) {}
                });
                return fileUri != null || pdfFile.exists();
            } catch (Exception e) {
                runOnUiThread(() -> android.widget.Toast.makeText(MainActivity.this, "PDF save error: " + e.getMessage(), android.widget.Toast.LENGTH_LONG).show());
                return false;
            }
        }

        @JavascriptInterface
        public void downloadAndInstallApk(final String apkUrl) {
            if (downloadInProgress) return;
            downloadInProgress = true;
            emitUpdateProgress(2, "downloading", "Connecting to update server...");

            new Thread(() -> {
                HttpURLConnection conn = null;
                InputStream in = null;
                FileOutputStream out = null;
                File tempFile = null;
                try {
                    conn = openFollowingRedirects(apkUrl);
                    long total = conn.getContentLengthLong();
                    in = new BufferedInputStream(conn.getInputStream(), 16384);

                    File targetFile = getCachedApkFile();
                    tempFile = new File(targetFile.getParentFile(), APK_NAME + ".part");
                    if (tempFile.exists()) tempFile.delete();
                    out = new FileOutputStream(tempFile);

                    byte[] buf = new byte[16384];
                    long downloaded = 0L;
                    int lastPercent = -1;
                    int n;
                    while ((n = in.read(buf)) != -1) {
                        out.write(buf, 0, n);
                        downloaded += n;
                        int pct = total > 0 ? (int) Math.min(99L, (downloaded * 100L) / total) : 50;
                        if (pct != lastPercent) {
                            lastPercent = pct;
                            String mbDone = String.format(java.util.Locale.US, "%.1f", downloaded / 1048576.0);
                            String msg = total > 0
                                ? "Downloading inside app... " + mbDone + " / " + String.format(java.util.Locale.US, "%.1f", total / 1048576.0) + " MB"
                                : "Downloading inside app... " + mbDone + " MB";
                            emitUpdateProgress(pct, "downloading", msg);
                        }
                    }
                    out.flush();
                    out.close();
                    out = null;

                    if (targetFile.exists()) targetFile.delete();
                    if (!tempFile.renameTo(targetFile)) {
                        throw new Exception("Could not save downloaded update");
                    }

                    emitUpdateProgress(100, "ready", "Download complete! Launching installer...");
                    launchNativeInstaller(targetFile);
                } catch (Exception e) {
                    if (tempFile != null && tempFile.exists()) tempFile.delete();
                    emitUpdateProgress(0, "error", "Update failed: " + (e.getMessage() != null ? e.getMessage() : "network error"));
                } finally {
                    downloadInProgress = false;
                    try { if (out != null) out.close(); } catch (Exception ignored) {}
                    try { if (in != null) in.close(); } catch (Exception ignored) {}
                    if (conn != null) conn.disconnect();
                }
            }).start();
        }
    }
}
