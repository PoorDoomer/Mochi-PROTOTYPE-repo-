package org.mochi.mobile;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.os.Bundle;
import android.text.TextUtils;
import android.view.Gravity;
import android.view.View;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import androidx.media3.common.AudioAttributes;
import androidx.media3.common.C;
import androidx.media3.common.Format;
import androidx.media3.common.MediaItem;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.Player;
import androidx.media3.common.Tracks;
import androidx.media3.common.TrackSelectionOverride;
import androidx.media3.common.TrackSelectionParameters;
import androidx.media3.datasource.DefaultHttpDataSource;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory;
import androidx.media3.ui.PlayerView;
import java.util.ArrayList;
import java.util.Locale;

/** Only opens a selected loopback file from MochiStreamPlugin. */
public class MochiPlayerActivity extends Activity {
    private ExoPlayer player;
    private PlayerView view;
    private TextView status;
    private Button retry, audio, subtitles, speedButton;
    private double position, duration;
    private boolean resumePlay;
    private TrackSelectionParameters selection;
    private float speed = 1f;
    private AlertDialog chooser;

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    private Button action(String name, View.OnClickListener onClick) {
        Button button = new Button(this);
        button.setAllCaps(false);
        button.setMinWidth(0);
        button.setMinimumWidth(0);
        button.setPadding(dp(11),0,dp(11),0);
        button.setMinHeight(dp(48));
        button.setTextSize(14);
        button.setText(name);
        button.setTextColor(0xffffd9eb);
        button.setBackgroundResource(android.R.drawable.list_selector_background);
        button.setOnClickListener(onClick);
        return button;
    }

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        position = state == null ? getIntent().getDoubleExtra("resume",0) : state.getDouble("position",0);
        resumePlay = state == null || state.getBoolean("playing",true);
        speed = state == null ? 1f : state.getFloat("speed",1f);
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.BLACK);
        view = new PlayerView(this);
        view.setShowBuffering(PlayerView.SHOW_BUFFERING_WHEN_PLAYING);
        view.setShowNextButton(false);
        view.setShowPreviousButton(false);
        root.addView(view,new FrameLayout.LayoutParams(-1,-1));

        LinearLayout bar = new LinearLayout(this);
        bar.setGravity(Gravity.CENTER_VERTICAL);
        bar.setBackground(new GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM,
            new int[]{0xf0221824,0xb8221824,0x00221824}));
        bar.setPadding(dp(4),0,dp(4),dp(16));
        bar.addView(action("‹ Back",v -> finish()));
        TextView title = new TextView(this);
        title.setText(getIntent().getStringExtra("title"));
        title.setTextColor(Color.WHITE);
        title.setSingleLine(true);
        title.setEllipsize(TextUtils.TruncateAt.END);
        bar.addView(title,new LinearLayout.LayoutParams(0,-2,1));
        audio = action("Audio", v -> choose(C.TRACK_TYPE_AUDIO));
        subtitles = action("Subtitles", v -> choose(C.TRACK_TYPE_TEXT));
        speedButton = action(speedLabel(speed), v -> chooseSpeed());
        bar.addView(speedButton);
        bar.addView(audio);
        bar.addView(subtitles);
        root.addView(bar,new FrameLayout.LayoutParams(-1,-2,Gravity.TOP));
        view.setControllerVisibilityListener((PlayerView.ControllerVisibilityListener) visibility -> {
            bar.setVisibility(visibility);
            setSystemBarsVisible(visibility == View.VISIBLE);
        });

        LinearLayout message = new LinearLayout(this);
        message.setOrientation(LinearLayout.VERTICAL);
        message.setGravity(Gravity.CENTER);
        status = new TextView(this);
        status.setTextColor(Color.WHITE);
        status.setPadding(dp(16),dp(8),dp(16),dp(8));
        status.setBackgroundColor(0xe0231927);
        status.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        message.addView(status);
        retry = action("Retry playback",v -> {
            if(player != null) { notice("",false); player.prepare(); player.play(); }
        });
        message.addView(retry);
        notice("",false);
        root.addView(message,new FrameLayout.LayoutParams(-2,-2,Gravity.CENTER));
        setContentView(root);
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        setSystemBarsVisible(false);
        ViewCompat.setOnApplyWindowInsetsListener(root,(v,insets)->{
            androidx.core.graphics.Insets bars=insets.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout());
            bar.setPadding(dp(4)+bars.left,bars.top,dp(4)+bars.right,dp(16));
            return insets;
        });
    }

    private void setSystemBarsVisible(boolean visible) {
        WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        if (controller == null) return;
        controller.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
        if (visible) controller.show(WindowInsetsCompat.Type.systemBars());
        else controller.hide(WindowInsetsCompat.Type.systemBars());
    }

    private String speedLabel(float value) {
        return value == 1f ? "1×" : String.format(Locale.US, "%.2g×", value);
    }

    private void chooseSpeed() {
        if (player == null || chooser != null) return;
        final float[] speeds = new float[]{0.75f, 1f, 1.25f, 1.5f, 2f};
        String[] labels = new String[]{"0.75×", "1× (Normal)", "1.25×", "1.5×", "2×"};
        int selected = 1;
        for (int i = 0; i < speeds.length; i++) if (Math.abs(speeds[i] - speed) < 0.05f) selected = i;
        chooser = new AlertDialog.Builder(this)
            .setTitle("Playback speed")
            .setSingleChoiceItems(labels, selected, (d, index) -> {
                speed = speeds[index];
                if (player != null) player.setPlaybackSpeed(speed);
                if (speedButton != null) speedButton.setText(speedLabel(speed));
                d.dismiss();
            })
            .setNegativeButton("Close", null)
            .create();
        chooser.setOnDismissListener(d -> chooser = null);
        chooser.show();
    }

    private void notice(String text, boolean failed) {
        status.setText(text);
        status.setVisibility(text.isEmpty() ? View.GONE : View.VISIBLE);
        retry.setVisibility(failed ? View.VISIBLE : View.GONE);
    }

    private void choose(int type) {
        if (player == null || chooser != null) return;
        boolean sound = type == C.TRACK_TYPE_AUDIO;
        ArrayList<String> labels = new ArrayList<>();
        ArrayList<TrackSelectionOverride> tracks = new ArrayList<>();
        labels.add(sound ? "Automatic" : "Off");
        int selected = 0, unsupported = 0;
        for (Tracks.Group group : player.getCurrentTracks().getGroups()) {
            if (group.getType() != type) continue;
            for (int i=0; i<group.length; i++) {
                if (!group.isTrackSupported(i)) { unsupported++; continue; }
                Format f = group.getTrackFormat(i);
                String name = f.language == null ? "" : Locale.forLanguageTag(f.language).getDisplayLanguage();
                if (f.label != null && !f.label.equalsIgnoreCase(name)) name += (name.isEmpty() ? "" : " · ") + f.label;
                if (name.isEmpty()) name = "Track " + labels.size();
                if (sound && f.channelCount > 0) name += " · " + f.channelCount + " ch";
                if (group.isTrackSelected(i)) selected = labels.size();
                labels.add(name);
                tracks.add(new TrackSelectionOverride(group.getMediaTrackGroup(),i));
            }
        }
        AlertDialog.Builder dialog = new AlertDialog.Builder(this)
            .setTitle(sound ? "Audio" : "Subtitles")
            .setNegativeButton("Close",null);
        if (tracks.isEmpty()) {
            dialog.setMessage(unsupported > 0
                ? "This device cannot decode the available tracks. Choose a different release."
                : "No tracks available yet. Wait for the file to load or choose another release.");
        } else {
            dialog.setSingleChoiceItems(labels.toArray(new String[0]),selected,(d,index)->{
                if (player != null) {
                    TrackSelectionParameters.Builder builder = player.getTrackSelectionParameters()
                        .buildUpon().clearOverridesOfType(type).setTrackTypeDisabled(type,!sound && index == 0);
                    if (index > 0) builder.setOverrideForType(tracks.get(index-1));
                    player.setTrackSelectionParameters(builder.build());
                }
                d.dismiss();
            });
        }
        chooser = dialog.create();
        chooser.setOnDismissListener(d -> chooser = null);
        chooser.show();
    }

    @Override protected void onStart() {
        super.onStart();
        DefaultHttpDataSource.Factory http = new DefaultHttpDataSource.Factory()
            .setConnectTimeoutMs(15000).setReadTimeoutMs(35000)
            .setDefaultRequestProperties(java.util.Collections.singletonMap("x-mochi-native-token",getIntent().getStringExtra("token")));
        player = new ExoPlayer.Builder(this)
            .setAudioAttributes(AudioAttributes.DEFAULT,true)
            .setHandleAudioBecomingNoisy(true)
            .setMediaSourceFactory(new DefaultMediaSourceFactory(http)).build();
        if (selection != null) player.setTrackSelectionParameters(selection);
        player.setPlaybackSpeed(speed);
        view.setPlayer(player);
        player.addListener(new Player.Listener(){
            @Override public void onPlayerError(PlaybackException error) {
                notice("Could not play this file. Retry or change source. " + error.getErrorCodeName(),true);
                view.showController();
            }
            @Override public void onTracksChanged(Tracks tracks) {
                boolean unsupported = tracks.containsType(C.TRACK_TYPE_AUDIO) && !tracks.isTypeSupported(C.TRACK_TYPE_AUDIO);
                audio.setText(unsupported ? "Audio unavailable" : "Audio");
                audio.setContentDescription(unsupported ? "Audio unavailable. Choose another release." : "Choose audio track");
                subtitles.setContentDescription("Choose subtitles");
            }
            @Override public void onPlaybackStateChanged(int state) {
                if(state==Player.STATE_READY) notice("",false);
            }
            @Override public void onIsPlayingChanged(boolean playing) { view.setKeepScreenOn(playing); }
        });
        player.setMediaItem(MediaItem.fromUri(getIntent().getStringExtra("url")),(long)(position*1000));
        player.prepare();
        player.setPlayWhenReady(resumePlay);
    }

    private void snapshot() {
        if (player == null) return;
        position = player.getCurrentPosition()/1000.0;
        long d = player.getDuration();
        if(d!=C.TIME_UNSET && d>0) duration=d/1000.0;
        resumePlay = player.getPlayWhenReady();
        selection = player.getTrackSelectionParameters();
        speed = player.getPlaybackParameters().speed;
    }
    @Override protected void onStop() {
        snapshot();
        if (chooser != null) chooser.dismiss();
        view.setPlayer(null);
        if (player != null) { player.release(); player=null; }
        super.onStop();
    }
    @Override protected void onSaveInstanceState(Bundle state) {
        snapshot();
        state.putDouble("position",position);
        state.putBoolean("playing",resumePlay);
        state.putFloat("speed",speed);
        super.onSaveInstanceState(state);
    }
    @Override public void finish() {
        snapshot();
        Intent result=new Intent();
        result.putExtra("seconds",position);
        result.putExtra("duration",duration);
        setResult(RESULT_OK,result);
        super.finish();
    }
}
