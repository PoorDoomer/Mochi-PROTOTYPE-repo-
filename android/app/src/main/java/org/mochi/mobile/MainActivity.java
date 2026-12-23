package org.mochi.mobile;

import android.content.res.Configuration;
import android.webkit.WebView;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.PluginHandle;

public class MainActivity extends BridgeActivity {
    private final OnBackPressedCallback backCallback = new OnBackPressedCallback(true) {
        @Override public void handleOnBackPressed() {
            MochiImmersivePlugin immersive = immersivePlugin();
            if (immersive != null && immersive.handleBackPressed(MainActivity.this::fallbackBack)) return;
            fallbackBack();
        }
    };

    @Override public void onCreate(android.os.Bundle state) {
        registerPlugin(MochiStreamPlugin.class);
        registerPlugin(MochiImmersivePlugin.class);
        super.onCreate(state);
        // Android back mirrors browser back inside the bundled SPA so it returns to
        // the previous Mochi page instead of closing the activity from every route.
        // MochiImmersivePlugin may first offer the press to the reader's JS overlay
        // stack; when disarmed this is byte-for-byte the legacy behaviour.
        getOnBackPressedDispatcher().addCallback(this, backCallback);
    }

    private MochiImmersivePlugin immersivePlugin() {
        if (getBridge() == null) return null;
        PluginHandle handle = getBridge().getPlugin("MochiImmersive");
        if (handle == null) return null;
        if (handle.getInstance() instanceof MochiImmersivePlugin) {
            return (MochiImmersivePlugin) handle.getInstance();
        }
        return null;
    }

    private void fallbackBack() {
        if (isFinishing() || isDestroyed()) return;
        WebView webView = getBridge() == null ? null : getBridge().getWebView();
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
            return;
        }
        backCallback.setEnabled(false);
        getOnBackPressedDispatcher().onBackPressed();
    }

    @Override public void onResume() {
        super.onResume();
        reapplyImmersive();
    }

    @Override public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) reapplyImmersive();
    }

    @Override public void onConfigurationChanged(Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        reapplyImmersive();
    }

    private void reapplyImmersive() {
        MochiImmersivePlugin plugin = immersivePlugin();
        if (plugin != null) plugin.reapplyForActivity();
    }
}
