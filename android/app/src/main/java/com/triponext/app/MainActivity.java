package com.triponext.app;

import android.content.SharedPreferences;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.Window;
import android.webkit.JavascriptInterface;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private static final String PREFS_NAME = "triponext_ui_prefs";
    private static final String KEY_IS_DARK = "is_dark_mode";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
        boolean isDark = prefs.getBoolean(KEY_IS_DARK, false);
        applySystemBars(
            isDark ? "#0B0B0C" : "#8DB9F0",
            isDark ? "#0B0B0C" : "#CFE2FA",
            isDark
        );

        if (this.bridge != null && this.bridge.getWebView() != null) {
            this.bridge.getWebView().addJavascriptInterface(new ThemeBridge(), "TripoNextNative");
        }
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
    }
}
