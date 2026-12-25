package org.mochi.mobile;

import android.app.Activity;
import android.content.res.Configuration;
import android.content.res.TypedArray;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.Locale;

/**
 * Reader immersion bridge for the bundled Mochi SPA.
 *
 * Owns edge-to-edge layout, system bar visibility/appearance, keep-screen-on and
 * an ordered hardware Back handshake. The JS wrapper arms the back intercept only
 * while a reader or one of its overlays is mounted; when disarmed, MainActivity
 * falls back to the original WebView history behaviour.
 */
@CapacitorPlugin(name = "MochiImmersive")
public class MochiImmersivePlugin extends Plugin {
    private static final long BACK_FALLBACK_MS = 350L;

    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private boolean immersiveRequested;
    private boolean lightBars = true;
    private Integer backgroundColor;
    private boolean keepScreenOn;
    private boolean backIntercept;
    private boolean awaitingBack;
    private long backGeneration;
    private Runnable pendingFallback;
    private Runnable pendingTimeout;

    private boolean trusted(PluginCall call) {
        // Same origin restriction as MochiStreamPlugin: only the bundled app may
        // drive system chrome or intercept hardware Back.
        if (bridge == null || bridge.getWebView() == null) {
            call.reject("Mochi is closing.");
            return false;
        }
        String current = bridge.getWebView().getUrl();
        if (current == null) {
            call.reject("Mochi is not ready.");
            return false;
        }
        Uri url = Uri.parse(current);
        if (url.getPort() != -1 || !"https".equals(url.getScheme()) || !"localhost".equals(url.getHost())) {
            call.reject("Native immersion is available only to the bundled Mochi app.");
            return false;
        }
        return true;
    }

    private Window currentWindow() {
        Activity activity = getActivity();
        return activity == null ? null : activity.getWindow();
    }

    private WindowInsetsControllerCompat controller(Window window) {
        if (window == null) return null;
        return WindowCompat.getInsetsController(window, window.getDecorView());
    }

    /** Applies the requested chrome state to the current window. Main thread only. */
    private void applyWindowState(boolean forceHidden) {
        Window window = currentWindow();
        if (window == null) return;
        View decor = window.getDecorView();

        // Always lay out edge-to-edge; Capacitor's SystemBars plugin (css mode)
        // converts the resulting insets into env()/--safe-area-inset-* values.
        WindowCompat.setDecorFitsSystemWindows(window, false);
        if (Build.VERSION.SDK_INT >= 29) {
            window.setNavigationBarContrastEnforced(false);
        }
        if (Build.VERSION.SDK_INT < 35) {
            // Deprecated no-ops on Android 15+, but required for transparent
            // edge-to-edge bars on older releases.
            setBarColorsTransparent(window);
        }

        WindowInsetsControllerCompat bars = controller(window);
        if (bars != null) {
            bars.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
            bars.setAppearanceLightStatusBars(lightBars);
            bars.setAppearanceLightNavigationBars(lightBars);
            boolean hide = forceHidden || immersiveRequested;
            if (hide) {
                bars.hide(WindowInsetsCompat.Type.systemBars());
            } else {
                bars.show(WindowInsetsCompat.Type.systemBars());
            }
        }

        if (backgroundColor != null) {
            decor.setBackgroundColor(backgroundColor);
        }
        // Let Capacitor's SystemBars insets listener recompute safe-area variables
        // for the new system bar visibility.
        decor.requestApplyInsets();

        if (keepScreenOn && !forceHidden) {
            window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        } else {
            window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        }
    }

    @SuppressWarnings("deprecation")
    private static void setBarColorsTransparent(Window window) {
        window.setStatusBarColor(Color.TRANSPARENT);
        window.setNavigationBarColor(Color.TRANSPARENT);
    }

    /** Restores the decor background from the current theme's windowBackground. */
    private void restoreThemeBackground(Window window) {
        if (window == null) return;
        TypedArray attrs = getContext().obtainStyledAttributes(new int[] { android.R.attr.windowBackground });
        try {
            android.graphics.drawable.Drawable background = attrs.getDrawable(0);
            if (background != null) window.getDecorView().setBackground(background);
        } finally {
            attrs.recycle();
        }
    }

    private void clearCustomBackground() {
        backgroundColor = null;
        restoreThemeBackground(currentWindow());
    }

    /** Shows bars without dropping the remembered immersion state. */
    private void showChromeTemporarily() {
        Window window = currentWindow();
        if (window == null) return;
        WindowInsetsControllerCompat bars = controller(window);
        if (bars != null) {
            bars.show(WindowInsetsCompat.Type.systemBars());
        }
        window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    }

    private void runOnMain(Runnable action) {
        if (Looper.myLooper() == Looper.getMainLooper()) {
            action.run();
        } else {
            mainHandler.post(action);
        }
    }

    @PluginMethod
    public void setImmersive(final PluginCall call) {
        final boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled", false));
        final Boolean requestedLight = call.getBoolean("lightBars");
        final boolean colorProvided = call.getData().has("backgroundColor");
        final String colorValue = call.getString("backgroundColor");
        final Integer parsedColor;
        if (colorValue != null && !colorValue.isEmpty()) {
            try {
                parsedColor = Color.parseColor(colorValue);
            } catch (IllegalArgumentException error) {
                call.reject("Invalid backgroundColor; use #RRGGBB or #AARRGGBB.");
                return;
            }
        } else {
            parsedColor = null;
        }

        runOnMain(() -> {
            if (!trusted(call)) return;
            immersiveRequested = enabled;
            if (requestedLight != null) lightBars = requestedLight;
            if (parsedColor != null) {
                backgroundColor = parsedColor;
            } else if (colorProvided || !enabled) {
                // Explicit empty/null backgroundColor clears it; leaving immersive
                // mode also resets the decor to the app theme background.
                clearCustomBackground();
            }
            applyWindowState(false);
            call.resolve(stateObject());
        });
    }

    @PluginMethod
    public void setKeepScreenOn(final PluginCall call) {
        final boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled", false));
        runOnMain(() -> {
            if (!trusted(call)) return;
            keepScreenOn = enabled;
            Window window = currentWindow();
            if (window != null) {
                if (enabled) {
                    window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                } else {
                    window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                }
            }
            call.resolve(stateObject());
        });
    }

    /**
     * Arms/disarms the hardware Back handshake. When armed and the web side has a
     * "backButton" listener, Back is delivered to JS first; JS must acknowledge with
     * resolveBack({ handled }). If JS does not answer within BACK_FALLBACK_MS, or
     * answers handled:false, the original goBack()/finish fallback runs.
     */
    @PluginMethod
    public void setBackIntercept(final PluginCall call) {
        final boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled", false));
        runOnMain(() -> {
            if (!trusted(call)) return;
            backIntercept = enabled;
            if (!enabled) cancelPendingBack(false);
            JSObject result = new JSObject();
            result.put("enabled", backIntercept);
            call.resolve(result);
        });
    }

    /**
     * Acknowledges the most recent "backButton" event. handled:true means JS closed
     * an overlay or exited immersion; handled:false (or timeout) runs native fallback.
     */
    @PluginMethod
    public void resolveBack(final PluginCall call) {
        final boolean handled = !Boolean.FALSE.equals(call.getBoolean("handled", true));
        runOnMain(() -> {
            if (!trusted(call)) return;
            if (!awaitingBack) {
                call.resolve();
                return;
            }
            Runnable fallback = handled ? null : pendingFallback;
            cancelPendingBack(false);
            if (fallback != null) fallback.run();
            call.resolve();
        });
    }

    @PluginMethod
    public void getState(final PluginCall call) {
        runOnMain(() -> {
            if (!trusted(call)) return;
            call.resolve(stateObject());
        });
    }

    private JSObject stateObject() {
        JSObject result = new JSObject();
        result.put("immersive", immersiveRequested);
        result.put("lightBars", lightBars);
        result.put("keepScreenOn", keepScreenOn);
        result.put("backIntercept", backIntercept);
        result.put("sdkInt", Build.VERSION.SDK_INT);
        result.put("barsVisible", barsVisible());
        if (backgroundColor == null) {
            result.put("backgroundColor", JSObject.NULL);
        } else {
            int color = backgroundColor.intValue();
            result.put(
                "backgroundColor",
                (color >>> 24) == 0xFF
                    ? String.format(Locale.US, "#%06X", color & 0xFFFFFF)
                    : String.format(Locale.US, "#%08X", color)
            );
        }
        return result;
    }

    private boolean barsVisible() {
        Window window = currentWindow();
        if (window == null) return !immersiveRequested;
        WindowInsetsCompat insets = ViewCompat.getRootWindowInsets(window.getDecorView());
        if (insets != null) {
            return insets.isVisible(WindowInsetsCompat.Type.systemBars());
        }
        return !immersiveRequested;
    }

    /**
     * Called by MainActivity's Back callback on the main thread. Returns true when the
     * press was intercepted (event dispatched and fallback scheduled), false when the
     * caller should perform the legacy fallback immediately.
     */
    public boolean handleBackPressed(Runnable fallback) {
        if (!backIntercept || bridge == null || bridge.getWebView() == null || !hasListeners("backButton")) {
            return false;
        }
        if (awaitingBack) {
            // A second press while JS is still deciding means "fall through now".
            cancelPendingBack(false);
            fallback.run();
            return true;
        }
        awaitingBack = true;
        final long generation = ++backGeneration;
        pendingFallback = fallback;
        JSObject event = new JSObject();
        event.put("id", generation);
        notifyListeners("backButton", event);
        pendingTimeout = () -> {
            if (awaitingBack && generation == backGeneration) {
                Runnable next = pendingFallback;
                cancelPendingBack(false);
                if (next != null) next.run();
            }
        };
        mainHandler.postDelayed(pendingTimeout, BACK_FALLBACK_MS);
        return true;
    }

    private void cancelPendingBack(boolean keepFallbackReference) {
        awaitingBack = false;
        backGeneration++;
        if (pendingTimeout != null) {
            mainHandler.removeCallbacks(pendingTimeout);
            pendingTimeout = null;
        }
        if (!keepFallbackReference) pendingFallback = null;
    }

    /** Re-applies the remembered state after resume, focus gain or configuration change. */
    public void reapplyForActivity() {
        runOnMain(() -> {
            Window window = currentWindow();
            if (window == null) return;
            // Post so the window has settled after the lifecycle callback; also lets
            // Capacitor's SystemBars plugin finish its own style pass first.
            window.getDecorView().post(() -> applyWindowState(false));
        });
    }

    @Override
    protected void handleOnResume() {
        super.handleOnResume();
        reapplyForActivity();
    }

    @Override
    protected void handleOnPause() {
        super.handleOnPause();
        runOnMain(() -> {
            cancelPendingBack(false);
            showChromeTemporarily();
        });
    }

    @Override
    protected void handleOnConfigurationChanged(Configuration newConfig) {
        super.handleOnConfigurationChanged(newConfig);
        reapplyForActivity();
    }

    @Override
    protected void handleOnDestroy() {
        cancelPendingBack(false);
        mainHandler.removeCallbacksAndMessages(null);
        super.handleOnDestroy();
    }

    /** Convenience for the JS wrapper; also called by MainActivity before finishing. */
    @PluginMethod
    public void reset(final PluginCall call) {
        runOnMain(() -> {
            if (!trusted(call)) return;
            immersiveRequested = false;
            lightBars = true;
            keepScreenOn = false;
            backIntercept = false;
            cancelPendingBack(false);
            clearCustomBackground();
            applyWindowState(false);
            call.resolve(stateObject());
        });
    }
}
