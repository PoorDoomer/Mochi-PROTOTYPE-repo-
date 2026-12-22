package org.mochi.mobile;

import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import androidx.activity.result.ActivityResult;
import androidx.webkit.WebViewFeature;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import org.json.JSONArray;
import org.json.JSONObject;
import java.util.concurrent.Executors;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.atomic.AtomicLong;

@CapacitorPlugin(name = "MochiStream")
public class MochiStreamPlugin extends Plugin {
    private final ExecutorService worker = Executors.newFixedThreadPool(2);
    private final AtomicLong generation = new AtomicLong();
    private volatile JSObject session;
    private boolean playing;

    private boolean trusted(PluginCall call) {
        // Require Capacitor's origin-restricted message bridge. Its legacy
        // JavaScriptInterface fallback is accessible from untrusted frames.
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)
                || bridge.getConfig().isUsingLegacyBridge()) {
            call.reject("Update Android System WebView to use native streaming."); return false;
        }
        String current = bridge.getWebView().getUrl();
        if (current == null || worker.isShutdown()) { call.reject("Mochi is closing."); return false; }
        Uri url = Uri.parse(current);
        if (url.getPort() != -1 || !"https".equals(url.getScheme()) || !"localhost".equals(url.getHost())) {
            call.reject("Native streaming is available only to the bundled Mochi app."); return false;
        }
        return true;
    }

    @PluginMethod public void streamTorrent(PluginCall call) {
        // Capacitor dispatches plugins on a background thread. WebView and activity APIs require main.
        bridge.executeOnMainThread(() -> streamTorrentOnMain(call));
    }
    private void streamTorrentOnMain(PluginCall call) {
        if (!trusted(call)) return;
        String hash = call.getString("hash", "");
        if (!hash.matches("[a-fA-F0-9]{40}")) {call.reject("Invalid torrent hash.");return;}
        final long request;
        try {request = StreamNative.nextRequest();} catch(LinkageError e) {call.reject("This build is missing Mochi Stream libraries.");return;}
        generation.set(request); session = null;
        worker.execute(() -> {
            if (request != generation.get()) {call.reject("Torrent startup superseded.");return;}
            try {
                JSObject result = new JSObject(StreamNative.start(hash, request));
                if (!result.has("error") && result.has("url")) {
                    result.put("base", result.getString("url"));
                }
                bridge.executeOnMainThread(() -> {
                    if (request != generation.get()) {call.reject("Torrent startup superseded.");return;}
                    if (result.has("error")) {call.reject(result.getString("error"));return;}
                    session = result;
                    call.resolve(result);
                });
            } catch (Exception | LinkageError error) {call.reject("Mochi Stream could not start: " + error.getMessage());}
        });
    }
    @PluginMethod public void stopTorrent(PluginCall call) {
        // Capacitor dispatches plugins on a background thread. WebView and activity APIs require main.
        bridge.executeOnMainThread(() -> stopTorrentOnMain(call));
    }
    private void stopTorrentOnMain(PluginCall call) {
        if (!trusted(call)) return;
        final long request;
        try {request = StreamNative.nextRequest();} catch(LinkageError missing) {call.resolve();return;}
        generation.set(request); session = null;
        worker.execute(() -> {StreamNative.stop(request);call.resolve();});
    }
    @PluginMethod public void playTorrent(PluginCall call) {
        // Capacitor dispatches plugins on a background thread. WebView and activity APIs require main.
        bridge.executeOnMainThread(() -> playTorrentOnMain(call));
    }
    private void playTorrentOnMain(PluginCall call) {
        if (!trusted(call)) return;
        JSObject current = session;
        Integer index = call.getInt("index");
        String token = call.getString("token", "");
        if (playing || current == null || index == null || !token.equals(current.getString("token"))) {call.reject("Select an active torrent first.");return;}
        try {
            JSONArray files = current.getJSONArray("files"); boolean found = false;
            for (int i=0;i<files.length();i++) if (files.getJSONObject(i).getInt("index")==index) found=true;
            if (!found) {call.reject("Unknown torrent video file.");return;}
            Intent intent = new Intent(getActivity(), MochiPlayerActivity.class);
            intent.putExtra("url", current.getString("url") + "/?index=" + index);
            intent.putExtra("token", token);
            String title = call.getString("title", "Mochi");
            intent.putExtra("title", title);
            String logo = call.getString("logo", "");
            String background = call.getString("background", "");
            if (safeArtwork(logo)) intent.putExtra("logo", logo);
            if (safeArtwork(background)) intent.putExtra("background", background);
            String positionKey = call.getString("positionKey", title + "|" + index);
            if (positionKey == null || positionKey.isEmpty()) positionKey = title + "|" + index;
            if (positionKey.length() > 300) positionKey = positionKey.substring(0, 300);
            intent.putExtra("positionKey", positionKey);
            double resume = call.getDouble("resume", 0.0);
            if (!Double.isFinite(resume) || resume <= 0) {
                float saved = getContext().getSharedPreferences("mochi_player", Context.MODE_PRIVATE)
                    .getFloat("position:" + positionKey, 0f);
                if (Float.isFinite(saved) && saved > 0) resume = saved;
            }
            intent.putExtra("resume", Double.isFinite(resume) ? Math.max(0, Math.min(resume, 604800)) : 0);
            try {
                JSONArray subtitles = call.getArray("subtitles");
                if (subtitles != null) {
                    JSONArray clean = new JSONArray();
                    for (int i = 0; i < subtitles.length() && clean.length() < 30; i++) {
                        JSONObject item = subtitles.optJSONObject(i);
                        if (item == null) continue;
                        String url = item.optString("url", "");
                        if (!url.startsWith("https://") || url.length() > 4000) continue;
                        String lang = item.optString("lang", "");
                        String label = item.optString("label", "");
                        if (lang.length() > 35) lang = lang.substring(0, 35);
                        if (label.length() > 120) label = label.substring(0, 120);
                        JSONObject entry = new JSONObject();
                        entry.put("url", url);
                        entry.put("lang", lang);
                        entry.put("label", label);
                        clean.put(entry);
                    }
                    if (clean.length() > 0) intent.putExtra("subtitles", clean.toString());
                }
            } catch (Exception ignored) {}
            playing = true;
            startActivityForResult(call, intent, "playbackReturned");
        } catch (Exception error) {playing=false;call.reject("Native player could not open.");}
    }
    /** Only remote HTTPS artwork is handed to the native player loader. */
    private static boolean safeArtwork(String value) {
        if (value == null || value.isEmpty() || value.length() > 4000) return false;
        Uri uri = Uri.parse(value);
        return "https".equalsIgnoreCase(uri.getScheme())
            && uri.getHost() != null
            && uri.getUserInfo() == null;
    }
    @ActivityCallback private void playbackReturned(PluginCall call, ActivityResult result) {
        playing = false;
        if (call == null) return;
        Intent data = result.getData(); JSObject response = new JSObject();
        if (data != null) {
            response.put("seconds", data.getDoubleExtra("seconds", 0));
            response.put("duration", data.getDoubleExtra("duration", 0));
            if (data.hasExtra("error")) response.put("error",data.getStringExtra("error"));
        }
        call.resolve(response);
    }
    @Override protected void handleOnDestroy() {
        try {
            long request=StreamNative.nextRequest();generation.set(request);session=null;
            worker.execute(() -> StreamNative.stop(request));
        } catch (LinkageError missing) { /* No native session to release. */ }
        finally { worker.shutdown(); }
    }
}
