package org.mochi.mobile;

import android.app.Activity;
import android.app.Dialog;
import android.app.PictureInPictureParams;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.res.ColorStateList;
import android.content.res.Configuration;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.ColorDrawable;
import android.graphics.drawable.Drawable;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.RippleDrawable;
import android.media.AudioManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.text.TextUtils;
import android.util.Rational;
import android.util.TypedValue;
import android.view.GestureDetector;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowManager;
import android.widget.FrameLayout;
import android.widget.ImageButton;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.ScrollView;
import android.widget.SeekBar;
import android.widget.TextView;
import androidx.core.graphics.Insets;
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
import androidx.media3.common.TrackSelectionOverride;
import androidx.media3.common.TrackSelectionParameters;
import androidx.media3.common.Tracks;
import androidx.media3.datasource.DefaultHttpDataSource;
import androidx.media3.exoplayer.DefaultLoadControl;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory;
import androidx.media3.ui.AspectRatioFrameLayout;
import androidx.media3.ui.PlayerView;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.InetAddress;
import java.net.URL;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import org.json.JSONObject;

/** Plays a selected loopback file from MochiStreamPlugin with a custom in-app transport. */
public class MochiPlayerActivity extends Activity {
    private static final int TEXT = 0xfff7f2f6;
    private static final int MUTED = 0xffb9aebf;
    private static final int PINK = 0xfff2adce;
    private static final int HIDE_DELAY_MS = 3800;
    private static final int SEEK_STEP_MS = 10000;
    private static final int SEEK_BAR_STEPS = 10000;
    private static final float GESTURE_SLOP_DP = 18f;

    private interface Picker {
        void pick(int index);
    }

    private ExoPlayer player;
    private PlayerView view;
    private FrameLayout intro;
    private ImageView backdropView;
    private ImageView logoView;
    private TextView introTitle;
    private ProgressBar introSpinner;
    private boolean introVisible = true;
    private volatile boolean destroyed;
    private final ExecutorService artworkLoader = Executors.newSingleThreadExecutor();
    private FrameLayout controls;
    private LinearLayout topBar;
    private LinearLayout bottomBar;
    private LinearLayout message;
    private TextView titleView;
    private TextView status;
    private TextView currentTime;
    private TextView durationView;
    private TextView seekHint;
    private TextView speedButton;
    private TextView retry;
    private ImageButton playPause;
    private ImageButton rewindButton;
    private ImageButton forwardButton;
    private ImageButton audioButton;
    private ImageButton subtitlesButton;
    private SeekBar seekBar;
    private ProgressBar spinner;
    private GestureDetector gestures;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Runnable hideHintRunnable = () -> {
        if (seekHint != null)
            seekHint.animate().alpha(0f).setDuration(180)
                .withEndAction(() -> { if (seekHint != null) seekHint.setVisibility(View.GONE); })
                .start();
    };
    private final Runnable hideRunnable = this::hideControls;
    private final Runnable tickRunnable = new Runnable() {
        @Override public void run() {
            updateTransport();
            handler.postDelayed(this, 500);
        }
    };
    private boolean controlsVisible = true;
    private boolean dragging;
    private boolean failed;
    private double position, duration;
    private boolean resumePlay;
    private TrackSelectionParameters selection;
    private float speed = 1f;
    private Dialog chooser;
    private float gestureStartX, gestureStartY;
    private int gestureMode = 0; // 0 none, 1 seek, 2 volume, 3 brightness
    private boolean gestureMoved = false;
    private boolean longPressActive = false;
    private float savedSpeed = 1f;
    private long gestureSeekStart = 0;
    private long gestureSeekTarget = 0;
    private int gestureStartVolume = 0;
    private float gestureStartBrightness = 0.5f;
    private boolean gestureBrightnessAbsolute = false;
    private SharedPreferences playerPrefs;
    private String positionKey = "";

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    private Drawable rounded(int fill, int strokeColor, int strokeDp, float radiusDp) {
        GradientDrawable shape = new GradientDrawable();
        shape.setColor(fill);
        if (strokeDp > 0) shape.setStroke(dp(strokeDp), strokeColor);
        shape.setCornerRadius(radiusDp * getResources().getDisplayMetrics().density);
        return shape;
    }

    private Drawable ripple(int fill, int strokeColor, float radiusDp, int rippleColor) {
        return new RippleDrawable(
            ColorStateList.valueOf(rippleColor),
            rounded(fill, strokeColor, fill == 0 ? 0 : 1, radiusDp),
            null
        );
    }

    private TextView label(String text, float sizeSp, int color, boolean bold) {
        TextView textView = new TextView(this);
        textView.setText(text);
        textView.setTextSize(TypedValue.COMPLEX_UNIT_SP, sizeSp);
        textView.setTextColor(color);
        if (bold) textView.setTypeface(null, Typeface.BOLD);
        return textView;
    }

    private ImageButton iconButton(int iconRes, String description, int iconColor, boolean accent, View.OnClickListener click) {
        ImageButton button = new ImageButton(this);
        button.setImageResource(iconRes);
        button.setColorFilter(iconColor);
        button.setScaleType(ImageView.ScaleType.CENTER_INSIDE);
        button.setPadding(dp(11), dp(11), dp(11), dp(11));
        button.setBackground(
            accent
                ? ripple(PINK, 0, 999, 0x5524141B)
                : ripple(0x66201c27, 0x33ffffff, 999, 0x44ffffff)
        );
        button.setContentDescription(description);
        button.setOnClickListener(click);
        return button;
    }

    private TextView pillButton(String text, String description, View.OnClickListener click) {
        TextView button = label(text, 13, TEXT, true);
        button.setGravity(Gravity.CENTER);
        button.setMinWidth(dp(52));
        button.setPadding(dp(13), dp(9), dp(13), dp(9));
        button.setBackground(ripple(0x66201c27, 0x33ffffff, 999, 0x44ffffff));
        button.setContentDescription(description);
        button.setOnClickListener(click);
        return button;
    }

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        playerPrefs = getSharedPreferences("mochi_player", Context.MODE_PRIVATE);
        positionKey = getIntent().getStringExtra("positionKey");
        if (positionKey == null) positionKey = "";
        position = state == null ? getIntent().getDoubleExtra("resume", 0) : state.getDouble("position", 0);
        resumePlay = state == null || state.getBoolean("playing", true);
        speed = state == null ? 1f : state.getFloat("speed", 1f);
        getWindow().setBackgroundDrawable(new ColorDrawable(Color.BLACK));
        getWindow().setStatusBarColor(Color.TRANSPARENT);
        getWindow().setNavigationBarColor(Color.TRANSPARENT);
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        buildUi();
        showControls();
        loadIntroArtwork();
    }

    private void buildUi() {
        final FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.BLACK);

        view = new PlayerView(this);
        view.setUseController(false);
        view.setResizeMode(AspectRatioFrameLayout.RESIZE_MODE_FIT);
        view.setShutterBackgroundColor(Color.BLACK);
        view.setKeepContentOnPlayerReset(true);
        view.setFocusable(true);
        root.addView(view, new FrameLayout.LayoutParams(-1, -1));

        // Stremio-style title artwork while the stream connects: blurred
        // backdrop, centered transparent logo (or title fallback), spinner.
        intro = new FrameLayout(this);
        intro.setBackgroundColor(0xff0c0a12);
        root.addView(intro, new FrameLayout.LayoutParams(-1, -1));

        backdropView = new ImageView(this);
        backdropView.setScaleType(ImageView.ScaleType.CENTER_CROP);
        backdropView.setAlpha(0.58f);
        intro.addView(backdropView, new FrameLayout.LayoutParams(-1, -1));

        View introScrim = new View(this);
        introScrim.setBackground(new GradientDrawable(
            GradientDrawable.Orientation.TOP_BOTTOM,
            new int[] {0xb80d0b14, 0xcc130e1d, 0xf20b0911}
        ));
        intro.addView(introScrim, new FrameLayout.LayoutParams(-1, -1));

        LinearLayout introCenter = new LinearLayout(this);
        introCenter.setOrientation(LinearLayout.VERTICAL);
        introCenter.setGravity(Gravity.CENTER);
        introCenter.setPadding(dp(26), dp(24), dp(26), dp(24));

        logoView = new ImageView(this);
        logoView.setScaleType(ImageView.ScaleType.FIT_CENTER);
        logoView.setAdjustViewBounds(true);
        logoView.setVisibility(View.GONE);
        LinearLayout.LayoutParams logoLp = new LinearLayout.LayoutParams(-1, dp(170));
        introCenter.addView(logoView, logoLp);

        String filmTitle = getIntent().getStringExtra("title");
        if (TextUtils.isEmpty(filmTitle)) filmTitle = "Mochi";
        introTitle = label(filmTitle, 30, TEXT, true);
        introTitle.setGravity(Gravity.CENTER);
        introTitle.setMaxLines(2);
        introTitle.setEllipsize(TextUtils.TruncateAt.END);
        LinearLayout.LayoutParams introTitleLp = new LinearLayout.LayoutParams(-1, -2);
        introTitleLp.setMargins(dp(4), dp(6), dp(4), dp(8));
        introCenter.addView(introTitle, introTitleLp);

        introSpinner = new ProgressBar(this, null, android.R.attr.progressBarStyle);
        introSpinner.setIndeterminate(true);
        introSpinner.setIndeterminateTintList(ColorStateList.valueOf(PINK));
        LinearLayout.LayoutParams introSpinnerLp = new LinearLayout.LayoutParams(dp(34), dp(34));
        introSpinnerLp.gravity = Gravity.CENTER_HORIZONTAL;
        introSpinnerLp.topMargin = dp(12);
        introCenter.addView(introSpinner, introSpinnerLp);

        intro.addView(introCenter, new FrameLayout.LayoutParams(-1, -1, Gravity.CENTER));

        controls = new FrameLayout(this);
        GradientDrawable scrim = new GradientDrawable(
            GradientDrawable.Orientation.TOP_BOTTOM,
            new int[] {0xd90d0c12, 0x590d0c12, 0x000d0c12, 0x000d0c12, 0x800d0c12, 0xe60d0c12}
        );
        controls.setBackground(scrim);

        topBar = new LinearLayout(this);
        topBar.setOrientation(LinearLayout.HORIZONTAL);
        topBar.setGravity(Gravity.CENTER_VERTICAL);
        topBar.setPadding(dp(12), dp(8), dp(12), dp(8));

        ImageButton back = iconButton(R.drawable.ic_player_back, "Back to Mochi", TEXT, false, v -> finish());
        topBar.addView(back, new LinearLayout.LayoutParams(dp(42), dp(42)));

        titleView = label(getIntent().getStringExtra("title"), 15, TEXT, true);
        if (TextUtils.isEmpty(titleView.getText())) titleView.setText("Mochi");
        titleView.setSingleLine(true);
        titleView.setEllipsize(TextUtils.TruncateAt.END);
        titleView.setPadding(dp(10), 0, dp(8), 0);
        topBar.addView(titleView, new LinearLayout.LayoutParams(0, -2, 1f));

        speedButton = pillButton(speedLabel(speed), "Playback speed", v -> chooseSpeed());
        LinearLayout.LayoutParams speedLp = new LinearLayout.LayoutParams(-2, dp(42));
        speedLp.setMargins(dp(4), 0, dp(6), 0);
        topBar.addView(speedButton, speedLp);

        audioButton = iconButton(R.drawable.ic_player_audio, "Audio tracks", TEXT, false, v -> choose(C.TRACK_TYPE_AUDIO));
        LinearLayout.LayoutParams audioLp = new LinearLayout.LayoutParams(dp(42), dp(42));
        audioLp.setMargins(dp(2), 0, dp(6), 0);
        topBar.addView(audioButton, audioLp);

        subtitlesButton = iconButton(R.drawable.ic_player_subtitles, "Subtitles", TEXT, false, v -> choose(C.TRACK_TYPE_TEXT));
        topBar.addView(subtitlesButton, new LinearLayout.LayoutParams(dp(42), dp(42)));

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            ImageButton pipButton = iconButton(R.drawable.ic_player_pip, "Picture in picture", TEXT, false, v -> enterPip());
            LinearLayout.LayoutParams pipLp = new LinearLayout.LayoutParams(dp(42), dp(42));
            pipLp.setMargins(dp(6), 0, 0, 0);
            topBar.addView(pipButton, pipLp);
        }

        controls.addView(topBar, new FrameLayout.LayoutParams(-1, -2, Gravity.TOP));

        bottomBar = new LinearLayout(this);
        bottomBar.setOrientation(LinearLayout.VERTICAL);
        bottomBar.setGravity(Gravity.CENTER_HORIZONTAL);
        bottomBar.setPadding(dp(16), dp(6), dp(16), dp(12));

        LinearLayout seekRow = new LinearLayout(this);
        seekRow.setOrientation(LinearLayout.HORIZONTAL);
        seekRow.setGravity(Gravity.CENTER_VERTICAL);
        currentTime = label("0:00", 12, MUTED, false);
        currentTime.setGravity(Gravity.CENTER);
        currentTime.setMinWidth(dp(52));
        seekRow.addView(currentTime, new LinearLayout.LayoutParams(dp(52), -2));

        seekBar = new SeekBar(this);
        seekBar.setMax(SEEK_BAR_STEPS);
        seekBar.setProgressTintList(ColorStateList.valueOf(PINK));
        seekBar.setThumbTintList(ColorStateList.valueOf(PINK));
        seekBar.setProgressBackgroundTintList(ColorStateList.valueOf(0x55ffffff));
        seekBar.setSecondaryProgressTintList(ColorStateList.valueOf(0x66ffffff));
        seekBar.setSplitTrack(false);
        seekBar.setPadding(0, 0, 0, 0);
        seekBar.setContentDescription("Seek video");
        seekBar.setEnabled(false);
        seekBar.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener() {
            @Override public void onProgressChanged(SeekBar bar, int progress, boolean fromUser) {
                if (!fromUser || player == null) return;
                long total = player.getDuration();
                if (total != C.TIME_UNSET && total > 0)
                    currentTime.setText(formatTime(total * progress / SEEK_BAR_STEPS));
            }
            @Override public void onStartTrackingTouch(SeekBar bar) {
                dragging = true;
                handler.removeCallbacks(hideRunnable);
            }
            @Override public void onStopTrackingTouch(SeekBar bar) {
                dragging = false;
                if (player != null) {
                    long total = player.getDuration();
                    if (total != C.TIME_UNSET && total > 0)
                        player.seekTo(total * bar.getProgress() / SEEK_BAR_STEPS);
                }
                showControls();
            }
        });
        LinearLayout.LayoutParams seekLp = new LinearLayout.LayoutParams(0, dp(34), 1f);
        seekLp.setMargins(dp(8), 0, dp(8), 0);
        seekRow.addView(seekBar, seekLp);

        durationView = label("--:--", 12, MUTED, false);
        durationView.setGravity(Gravity.CENTER);
        durationView.setMinWidth(dp(52));
        seekRow.addView(durationView, new LinearLayout.LayoutParams(dp(52), -2));
        bottomBar.addView(seekRow, new LinearLayout.LayoutParams(-1, -2));

        LinearLayout transport = new LinearLayout(this);
        transport.setOrientation(LinearLayout.HORIZONTAL);
        transport.setGravity(Gravity.CENTER);
        transport.setPadding(0, dp(4), 0, 0);

        rewindButton = iconButton(R.drawable.ic_player_rewind, "Rewind 10 seconds", TEXT, false, v -> seekBy(-SEEK_STEP_MS));
        transport.addView(rewindButton, new LinearLayout.LayoutParams(dp(46), dp(46)));

        playPause = iconButton(R.drawable.ic_player_play, "Play", 0xff21141b, true, v -> togglePlay());
        LinearLayout.LayoutParams playLp = new LinearLayout.LayoutParams(dp(58), dp(58));
        playLp.setMargins(dp(22), 0, dp(22), 0);
        transport.addView(playPause, playLp);

        forwardButton = iconButton(R.drawable.ic_player_forward, "Forward 10 seconds", TEXT, false, v -> seekBy(SEEK_STEP_MS));
        transport.addView(forwardButton, new LinearLayout.LayoutParams(dp(46), dp(46)));
        bottomBar.addView(transport, new LinearLayout.LayoutParams(-2, -2));

        controls.addView(bottomBar, new FrameLayout.LayoutParams(-1, -2, Gravity.BOTTOM));

        seekHint = label("", 15, TEXT, true);
        seekHint.setPadding(dp(16), dp(9), dp(16), dp(9));
        seekHint.setBackground(rounded(0xcc221e2b, 0x33ffffff, 1, 999));
        seekHint.setVisibility(View.GONE);
        controls.addView(seekHint, new FrameLayout.LayoutParams(-2, -2, Gravity.CENTER));

        root.addView(controls, new FrameLayout.LayoutParams(-1, -1));

        message = new LinearLayout(this);
        message.setOrientation(LinearLayout.VERTICAL);
        message.setGravity(Gravity.CENTER);
        message.setPadding(dp(22), dp(20), dp(22), dp(18));
        message.setBackground(rounded(0xdd1c1824, 0x33ffffff, 1, 22));
        message.setVisibility(View.GONE);

        spinner = new ProgressBar(this, null, android.R.attr.progressBarStyle);
        spinner.setIndeterminate(true);
        spinner.setIndeterminateTintList(ColorStateList.valueOf(PINK));
        LinearLayout.LayoutParams spinnerLp = new LinearLayout.LayoutParams(dp(38), dp(38));
        spinnerLp.gravity = Gravity.CENTER_HORIZONTAL;
        message.addView(spinner, spinnerLp);

        status = label("", 13, TEXT, false);
        status.setGravity(Gravity.CENTER);
        status.setMaxWidth(dp(280));
        status.setPadding(0, dp(10), 0, 0);
        status.setVisibility(View.GONE);
        message.addView(status, new LinearLayout.LayoutParams(-2, -2));

        retry = pillButton("Retry playback", "Retry playback", v -> retryPlayback());
        retry.setPadding(dp(18), dp(11), dp(18), dp(11));
        retry.setTextColor(0xff21141b);
        retry.setBackground(ripple(PINK, 0, 999, 0x5524141B));
        LinearLayout.LayoutParams retryLp = new LinearLayout.LayoutParams(-2, -2);
        retryLp.gravity = Gravity.CENTER_HORIZONTAL;
        retryLp.topMargin = dp(14);
        retry.setVisibility(View.GONE);
        message.addView(retry, retryLp);

        FrameLayout.LayoutParams messageLp = new FrameLayout.LayoutParams(-2, -2, Gravity.CENTER);
        messageLp.setMargins(dp(24), 0, dp(24), 0);
        root.addView(message, messageLp);

        ViewCompat.setOnApplyWindowInsetsListener(root, (v, insets) -> {
            Insets bars = insets.getInsets(
                WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout()
            );
            topBar.setPadding(dp(12) + bars.left, dp(8) + bars.top, dp(12) + bars.right, dp(8));
            bottomBar.setPadding(dp(16) + bars.left, dp(6), dp(16) + bars.right, dp(10) + bars.bottom);
            return insets;
        });

        gestures = new GestureDetector(this, new GestureDetector.SimpleOnGestureListener() {
            @Override public boolean onDown(MotionEvent e) { return true; }
            @Override public boolean onSingleTapConfirmed(MotionEvent e) {
                if (controlsVisible) hideControls();
                else showControls();
                return true;
            }
            @Override public boolean onDoubleTap(MotionEvent e) {
                boolean forward = e.getX() >= view.getWidth() / 2f;
                seekBy(forward ? SEEK_STEP_MS : -SEEK_STEP_MS);
                return true;
            }
            @Override public void onLongPress(MotionEvent e) {
                if (player == null || !player.isPlaying()) return;
                longPressActive = true;
                savedSpeed = player.getPlaybackParameters().speed;
                player.setPlaybackSpeed(2f);
                showStickyHint("2\u00d7 \u00bb fast forward");
            }
        });
        view.setOnTouchListener((v, event) -> {
            int action = event.getActionMasked();
            if (action == MotionEvent.ACTION_DOWN) {
                gestureStartX = event.getX();
                gestureStartY = event.getY();
                gestureMoved = false;
                gestureMode = 0;
                gestureSeekStart = player == null ? 0 : player.getCurrentPosition();
                gestureSeekTarget = gestureSeekStart;
                AudioManager audio = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
                gestureStartVolume = audio == null ? 0
                    : audio.getStreamVolume(AudioManager.STREAM_MUSIC);
                WindowManager.LayoutParams lp = getWindow().getAttributes();
                gestureBrightnessAbsolute = lp.screenBrightness >= 0;
                gestureStartBrightness = gestureBrightnessAbsolute ? lp.screenBrightness : 0.5f;
            } else if (action == MotionEvent.ACTION_MOVE && !longPressActive && player != null) {
                float dx = event.getX() - gestureStartX;
                float dy = event.getY() - gestureStartY;
                float slop = dp(18);
                if (!gestureMoved && Math.hypot(dx, dy) > slop) {
                    gestureMoved = true;
                    gestureMode = Math.abs(dx) > Math.abs(dy) ? 1 : (event.getX() < view.getWidth() / 2f ? 3 : 2);
                    if (gestureMode == 1 && player.getDuration() != C.TIME_UNSET) {
                        gestureSeekStart = player.getCurrentPosition();
                        gestureSeekTarget = gestureSeekStart;
                    }
                }
                if (gestureMoved) {
                    if (gestureMode == 1) {
                        long total = player.getDuration();
                        long span = total == C.TIME_UNSET || total <= 0 ? 60000 : Math.max(30000, total / 2);
                        long max = total == C.TIME_UNSET ? Long.MAX_VALUE : total;
                        gestureSeekTarget = Math.max(0, Math.min(max,
                            gestureSeekStart + (long) (dx / Math.max(1, view.getWidth()) * span)));
                        showStickyHint(formatTime(gestureSeekTarget) + "  " +
                            (gestureSeekTarget >= gestureSeekStart ? "+" : "\u2212") +
                            formatTime(Math.abs(gestureSeekTarget - gestureSeekStart)));
                    } else if (gestureMode == 2) {
                        AudioManager audio = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
                        if (audio != null) {
                            int max = audio.getStreamMaxVolume(AudioManager.STREAM_MUSIC);
                            int value = Math.max(0, Math.min(max,
                                Math.round(gestureStartVolume - dy / Math.max(1, view.getHeight() * 0.6f) * max)));
                            audio.setStreamVolume(AudioManager.STREAM_MUSIC, value, 0);
                            showStickyHint("Volume  " + Math.round(value * 100f / Math.max(1, max)) + "%");
                        }
                    } else if (gestureMode == 3) {
                        float brightness = Math.max(0.02f, Math.min(1f,
                            gestureStartBrightness - dy / Math.max(1, view.getHeight() * 0.6f)));
                        WindowManager.LayoutParams lp = getWindow().getAttributes();
                        lp.screenBrightness = brightness;
                        getWindow().setAttributes(lp);
                        showStickyHint("Brightness  " + Math.round(brightness * 100) + "%");
                    }
                    return true;
                }
            } else if (action == MotionEvent.ACTION_UP || action == MotionEvent.ACTION_CANCEL) {
                if (longPressActive) {
                    longPressActive = false;
                    if (player != null) player.setPlaybackSpeed(savedSpeed);
                    hideStickyHint();
                    return true;
                }
                if (gestureMode == 1 && action == MotionEvent.ACTION_UP && player != null) {
                    player.seekTo(gestureSeekTarget);
                    gestureMode = 0;
                    hideStickyHint();
                    return true;
                }
                if (gestureMode != 0) {
                    gestureMode = 0;
                    hideStickyHint();
                    return true;
                }
            }
            return gestures.onTouchEvent(event);
        });

        setContentView(root);
    }

    private void showStickyHint(String text) {
        if (seekHint == null) return;
        handler.removeCallbacks(hideHintRunnable);
        seekHint.setText(text);
        seekHint.setVisibility(View.VISIBLE);
        seekHint.setAlpha(1f);
    }

    private void hideStickyHint() {
        if (seekHint == null) return;
        handler.removeCallbacks(hideHintRunnable);
        seekHint.animate().alpha(0f).setDuration(160)
            .withEndAction(() -> { if (seekHint != null) seekHint.setVisibility(View.GONE); }).start();
    }

    private void enterPip() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O || player == null) return;
        try {
            PictureInPictureParams.Builder params = new PictureInPictureParams.Builder();
            int width = player.getVideoSize().width;
            int height = player.getVideoSize().height;
            if (width > 0 && height > 0)
                params.setAspectRatio(new Rational(width, height));
            enterPictureInPictureMode(params.build());
        } catch (Exception ignored) {}
    }

    @Override public void onUserLeaveHint() {
        if (player != null && player.isPlaying() && !failed) enterPip();
        super.onUserLeaveHint();
    }

    @Override public void onPictureInPictureModeChanged(boolean inPip, Configuration config) {
        super.onPictureInPictureModeChanged(inPip, config);
        if (inPip) {
            hideIntro();
            if (controls != null) controls.setVisibility(View.INVISIBLE);
            if (intro != null) intro.setVisibility(View.GONE);
        } else {
            if (controls != null) controls.setVisibility(View.VISIBLE);
            showControls();
        }
    }

    private static String subtitleMime(String url) {
        String lower = url.toLowerCase(Locale.US).split("[?#]")[0];
        if (lower.endsWith(".srt")) return "application/x-subrip";
        if (lower.endsWith(".ttml") || lower.endsWith(".dfxp")) return "application/ttml+xml";
        return "text/vtt";
    }

    private String speedLabel(float value) {
        String number = value == Math.round(value)
            ? String.valueOf((int) value)
            : String.valueOf(value);
        return number + "\u00d7";
    }

    private String formatTime(long ms) {
        if (ms < 0 || ms == C.TIME_UNSET) return "--:--";
        long total = ms / 1000;
        long hours = total / 3600, minutes = (total % 3600) / 60, seconds = total % 60;
        return hours > 0
            ? String.format(Locale.US, "%d:%02d:%02d", hours, minutes, seconds)
            : String.format(Locale.US, "%d:%02d", minutes, seconds);
    }

    private void togglePlay() {
        if (player == null) return;
        if (player.getPlaybackState() == Player.STATE_ENDED) {
            player.seekTo(0);
            player.play();
        } else if (player.isPlaying()) {
            player.pause();
        } else {
            if (player.getPlaybackState() == Player.STATE_IDLE) player.prepare();
            player.play();
        }
        showControls();
    }

    private void seekBy(long deltaMs) {
        if (player == null) return;
        long duration = player.getDuration();
        long current = player.getCurrentPosition();
        long target = Math.max(0, current + deltaMs);
        if (duration != C.TIME_UNSET && duration > 0) target = Math.min(duration, target);
        player.seekTo(target);
        if (seekHint != null) {
            handler.removeCallbacks(hideHintRunnable);
            seekHint.setText((deltaMs < 0 ? "\u2212" : "+") + (Math.abs(deltaMs) / 1000) + "s");
            seekHint.setVisibility(View.VISIBLE);
            seekHint.animate().cancel();
            seekHint.setAlpha(0f);
            seekHint.animate().alpha(1f).setDuration(120).start();
            handler.postDelayed(hideHintRunnable, 700);
        }
        showControls();
    }

    private void updatePlayPause() {
        if (playPause == null) return;
        boolean playing = player != null && player.isPlaying();
        playPause.setImageResource(playing ? R.drawable.ic_player_pause : R.drawable.ic_player_play);
        playPause.setContentDescription(playing ? "Pause" : "Play");
    }

    private void updateTransport() {
        if (player == null || seekBar == null) {
            updatePlayPause();
            return;
        }
        long total = player.getDuration();
        boolean known = total != C.TIME_UNSET && total > 0;
        if (known) duration = total / 1000.0;
        seekBar.setEnabled(known);
        if (!dragging && known) {
            long current = player.getCurrentPosition();
            seekBar.setProgress((int) Math.max(0, Math.min(SEEK_BAR_STEPS, Math.round(current * (double) SEEK_BAR_STEPS / total))));
            long buffered = player.getBufferedPosition();
            seekBar.setSecondaryProgress(buffered > 0
                ? (int) Math.max(0, Math.min(SEEK_BAR_STEPS, Math.round(buffered * (double) SEEK_BAR_STEPS / total)))
                : 0);
            currentTime.setText(formatTime(current));
            durationView.setText(formatTime(total));
        } else if (!known && !dragging) {
            seekBar.setSecondaryProgress(0);
            currentTime.setText(formatTime(player.getCurrentPosition()));
            durationView.setText("--:--");
        }
        updatePlayPause();
    }

    private void loadIntroArtwork() {
        final String logo = getIntent().getStringExtra("logo");
        final String background = getIntent().getStringExtra("background");
        if (!validRemoteArtwork(logo) && !validRemoteArtwork(background)) return;
        artworkLoader.execute(() -> {
            if (validRemoteArtwork(logo)) {
                Bitmap bitmap = fetchBitmap(logo);
                if (bitmap != null && !destroyed) runOnUiThread(() -> {
                    if (destroyed || !introVisible || logoView == null || introTitle == null) return;
                    logoView.setImageBitmap(bitmap);
                    logoView.setVisibility(View.VISIBLE);
                    introTitle.setVisibility(View.GONE);
                });
            }
            if (validRemoteArtwork(background)) {
                Bitmap bitmap = fetchBitmap(background);
                if (bitmap != null && !destroyed) runOnUiThread(() -> {
                    if (destroyed || !introVisible || backdropView == null) return;
                    backdropView.setImageBitmap(bitmap);
                });
            }
        });
    }

    private static boolean validRemoteArtwork(String value) {
        if (value == null || value.isEmpty() || value.length() > 4000) return false;
        try {
            android.net.Uri uri = android.net.Uri.parse(value);
            if (!"https".equalsIgnoreCase(uri.getScheme())
                    || uri.getHost() == null || uri.getUserInfo() != null) return false;
            String path = uri.getPath();
            return path == null || !path.toLowerCase(Locale.US).endsWith(".svg");
        } catch (Exception error) {
            return false;
        }
    }

    private static boolean publicHost(String host) {
        try {
            for (InetAddress address : InetAddress.getAllByName(host)) {
                byte[] bytes = address.getAddress();
                if (bytes != null && bytes.length == 16 && (bytes[0] & 0xfe) == 0xfc)
                    return false;
                if (address.isAnyLocalAddress() || address.isLoopbackAddress()
                        || address.isLinkLocalAddress() || address.isSiteLocalAddress()
                        || address.isMulticastAddress()) return false;
            }
            return true;
        } catch (Exception error) {
            return false;
        }
    }

    private Bitmap fetchBitmap(String address) {
        HttpURLConnection connection = null;
        try {
            URL url = new URL(address);
            for (int redirects = 0; redirects < 4; redirects++) {
                if (!"https".equalsIgnoreCase(url.getProtocol())
                        || !publicHost(url.getHost())) return null;
                connection = (HttpURLConnection) url.openConnection();
                connection.setInstanceFollowRedirects(false);
                connection.setConnectTimeout(8000);
                connection.setReadTimeout(10000);
                connection.setRequestProperty("Accept", "image/webp,image/png,image/jpeg,image/*;q=0.8");
                connection.setRequestProperty("User-Agent", "Mochi/4");
                int code = connection.getResponseCode();
                if (code == 301 || code == 302 || code == 303 || code == 307 || code == 308) {
                    String location = connection.getHeaderField("Location");
                    connection.disconnect();
                    connection = null;
                    if (location == null) return null;
                    url = new URL(url, location);
                    continue;
                }
                if (code != 200) return null;
                try (InputStream input = connection.getInputStream()) {
                    ByteArrayOutputStream output = new ByteArrayOutputStream();
                    byte[] buffer = new byte[16384];
                    int read, total = 0;
                    while ((read = input.read(buffer)) != -1) {
                        total += read;
                        if (total > 4 * 1024 * 1024) return null;
                        output.write(buffer, 0, read);
                    }
                    byte[] bytes = output.toByteArray();
                    BitmapFactory.Options bounds = new BitmapFactory.Options();
                    bounds.inJustDecodeBounds = true;
                    BitmapFactory.decodeByteArray(bytes, 0, bytes.length, bounds);
                    int sample = 1;
                    int longest = Math.max(bounds.outWidth, bounds.outHeight);
                    while (longest / sample > 2048) sample *= 2;
                    BitmapFactory.Options options = new BitmapFactory.Options();
                    options.inSampleSize = sample;
                    return BitmapFactory.decodeByteArray(bytes, 0, bytes.length, options);
                }
            }
        } catch (Exception ignored) {
        } finally {
            if (connection != null) connection.disconnect();
        }
        return null;
    }

    private void hideIntro() {
        if (intro == null || !introVisible) return;
        introVisible = false;
        intro.animate().cancel();
        intro.animate().alpha(0f).setDuration(260).withEndAction(() -> {
            if (introVisible || intro == null) return;
            intro.setVisibility(View.GONE);
            if (backdropView != null) backdropView.setImageDrawable(null);
            if (logoView != null) logoView.setImageDrawable(null);
        }).start();
    }

    private void showBuffering(boolean buffering) {
        if (spinner == null) return;
        boolean showMessage = buffering && !failed && !introVisible;
        spinner.setVisibility(showMessage ? View.VISIBLE : View.GONE);
        refreshMessage();
    }

    private void refreshMessage() {
        if (message == null) return;
        boolean visible = spinner.getVisibility() == View.VISIBLE
            || status.getVisibility() == View.VISIBLE
            || retry.getVisibility() == View.VISIBLE;
        message.setVisibility(visible ? View.VISIBLE : View.GONE);
    }

    private void notice(String text, boolean isError) {
        if (isError) {
            failed = true;
            if (introVisible && intro != null) {
                introVisible = false;
                intro.animate().cancel();
                intro.setVisibility(View.GONE);
            }
        }
        status.setText(text);
        status.setVisibility(text.isEmpty() ? View.GONE : View.VISIBLE);
        retry.setVisibility(isError ? View.VISIBLE : View.GONE);
        if (!isError && text.isEmpty()) failed = false;
        refreshMessage();
        if (isError) showControls();
    }

    private void retryPlayback() {
        if (player == null) return;
        failed = false;
        notice("", false);
        showBuffering(true);
        player.prepare();
        player.play();
        showControls();
    }

    private void scheduleHide() {
        handler.removeCallbacks(hideRunnable);
        if (controlsVisible && !failed && chooser == null && player != null && player.isPlaying())
            handler.postDelayed(hideRunnable, HIDE_DELAY_MS);
    }

    private void showControls() {
        if (controls == null) return;
        controlsVisible = true;
        handler.removeCallbacks(hideRunnable);
        controls.animate().cancel();
        controls.setVisibility(View.VISIBLE);
        controls.animate().alpha(1f).setDuration(160).start();
        setSystemBarsVisible(true);
        scheduleHide();
    }

    private void hideControls() {
        if (controls == null || failed || chooser != null) return;
        controlsVisible = false;
        handler.removeCallbacks(hideRunnable);
        controls.animate().cancel();
        controls.animate().alpha(0f).setDuration(200).withEndAction(() -> {
            if (!controlsVisible && controls != null) controls.setVisibility(View.INVISIBLE);
        }).start();
        setSystemBarsVisible(false);
    }

    private void setSystemBarsVisible(boolean visible) {
        WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        if (controller == null) return;
        controller.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
        if (visible) controller.show(WindowInsetsCompat.Type.systemBars());
        else controller.hide(WindowInsetsCompat.Type.systemBars());
    }

    private LinearLayout dialogPanel(Dialog dialog, String title) {
        dialog.requestWindowFeature(Window.FEATURE_NO_TITLE);
        LinearLayout panel = new LinearLayout(this);
        panel.setOrientation(LinearLayout.VERTICAL);
        panel.setPadding(dp(20), dp(18), dp(20), dp(12));
        panel.setBackground(rounded(0xff221e2b, 0xff3a3345, 1, 24));
        TextView heading = label(title, 18, TEXT, true);
        heading.setPadding(dp(4), 0, dp(4), dp(10));
        panel.addView(heading, new LinearLayout.LayoutParams(-1, -2));
        dialog.setContentView(panel);
        return panel;
    }

    private void styleDialogWindow(Dialog dialog) {
        Window window = dialog.getWindow();
        if (window == null) return;
        window.setBackgroundDrawable(new ColorDrawable(Color.TRANSPARENT));
        WindowManager.LayoutParams params = window.getAttributes();
        params.dimAmount = 0.62f;
        window.addFlags(WindowManager.LayoutParams.FLAG_DIM_BEHIND);
        window.setAttributes(params);
        window.setLayout((int) (getResources().getDisplayMetrics().widthPixels * 0.92f), ViewGroup.LayoutParams.WRAP_CONTENT);
    }

    private void showChooser(String title, String[] labels, int selected, Picker picker) {
        if (chooser != null) chooser.dismiss();
        chooser = new Dialog(this);
        LinearLayout panel = dialogPanel(chooser, title);
        ScrollView scroll = new ScrollView(this);
        LinearLayout list = new LinearLayout(this);
        list.setOrientation(LinearLayout.VERTICAL);
        for (int i = 0; i < labels.length; i++) {
            final int index = i;
            boolean active = i == selected;
            TextView item = label((active ? "\u2713  " : "") + labels[i], 15, active ? PINK : TEXT, active);
            item.setGravity(Gravity.CENTER_VERTICAL);
            item.setPadding(dp(14), dp(13), dp(14), dp(13));
            item.setBackground(ripple(active ? 0x22f2adce : 0x00000000, 0, 14, 0x33ffffff));
            item.setOnClickListener(v -> {
                chooser.dismiss();
                picker.pick(index);
            });
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(-1, -2);
            lp.setMargins(0, dp(2), 0, dp(2));
            list.addView(item, lp);
        }
        scroll.addView(list, new LinearLayout.LayoutParams(-1, -2));
        panel.addView(scroll, new LinearLayout.LayoutParams(-1, -2));
        chooser.setOnDismissListener(d -> {
            chooser = null;
            scheduleHide();
        });
        chooser.show();
        styleDialogWindow(chooser);
    }

    private void showMessage(String title, String text) {
        if (chooser != null) chooser.dismiss();
        chooser = new Dialog(this);
        LinearLayout panel = dialogPanel(chooser, title);
        TextView body = label(text, 14, MUTED, false);
        body.setLineSpacing(0, 1.35f);
        body.setPadding(dp(4), 0, dp(4), dp(14));
        panel.addView(body, new LinearLayout.LayoutParams(-1, -2));
        TextView close = label("Close", 14, PINK, true);
        close.setGravity(Gravity.CENTER);
        close.setPadding(dp(14), dp(12), dp(14), dp(12));
        close.setBackground(ripple(0x22f2adce, 0, 999, 0x33ffffff));
        close.setOnClickListener(v -> chooser.dismiss());
        panel.addView(close, new LinearLayout.LayoutParams(-1, -2));
        chooser.setOnDismissListener(d -> {
            chooser = null;
            scheduleHide();
        });
        chooser.show();
        styleDialogWindow(chooser);
    }

    private void chooseSpeed() {
        if (player == null || chooser != null) return;
        final float[] speeds = new float[] {0.75f, 1f, 1.25f, 1.5f, 2f};
        String[] labels = new String[] {"0.75\u00d7", "1\u00d7 (Normal)", "1.25\u00d7", "1.5\u00d7", "2\u00d7"};
        int selected = 1;
        for (int i = 0; i < speeds.length; i++)
            if (Math.abs(speeds[i] - speed) < 0.05f) selected = i;
        showChooser("Playback speed", labels, selected, index -> {
            speed = speeds[index];
            if (player != null) player.setPlaybackSpeed(speed);
            if (speedButton != null) speedButton.setText(speedLabel(speed));
        });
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
            for (int i = 0; i < group.length; i++) {
                if (!group.isTrackSupported(i)) {
                    unsupported++;
                    continue;
                }
                Format format = group.getTrackFormat(i);
                String name = format.language == null
                    ? ""
                    : Locale.forLanguageTag(format.language).getDisplayLanguage();
                if (format.label != null && !format.label.equalsIgnoreCase(name))
                    name += (name.isEmpty() ? "" : " \u00b7 ") + format.label;
                if (name.isEmpty()) name = "Track " + labels.size();
                if (sound && format.channelCount > 0)
                    name += " \u00b7 " + format.channelCount + " ch";
                if (group.isTrackSelected(i)) selected = labels.size();
                labels.add(name);
                tracks.add(new TrackSelectionOverride(group.getMediaTrackGroup(), i));
            }
        }
        if (tracks.isEmpty()) {
            showMessage(
                sound ? "Audio" : "Subtitles",
                unsupported > 0
                    ? "This device cannot decode the available tracks. Choose a different release."
                    : "No tracks available yet. Wait for the file to load or choose another release."
            );
            return;
        }
        showChooser(sound ? "Audio" : "Subtitles", labels.toArray(new String[0]), selected, index -> {
            if (player == null) return;
            TrackSelectionParameters.Builder builder = player.getTrackSelectionParameters()
                .buildUpon()
                .clearOverridesOfType(type)
                .setTrackTypeDisabled(type, !sound && index == 0);
            if (index > 0) builder.setOverrideForType(tracks.get(index - 1));
            player.setTrackSelectionParameters(builder.build());
        });
    }

    @Override protected void onStart() {
        super.onStart();
        String token = getIntent().getStringExtra("token");
        DefaultHttpDataSource.Factory http = new DefaultHttpDataSource.Factory()
            .setConnectTimeoutMs(15000)
            .setReadTimeoutMs(35000)
            .setDefaultRequestProperties(
                java.util.Collections.singletonMap("x-mochi-native-token", token == null ? "" : token)
            );
        DefaultLoadControl loadControl = new DefaultLoadControl.Builder()
            .setBufferDurationsMs(1500, 30000, 500, 1500)
            .build();
        player = new ExoPlayer.Builder(this)
            .setAudioAttributes(AudioAttributes.DEFAULT, true)
            .setHandleAudioBecomingNoisy(true)
            .setLoadControl(loadControl)
            .setMediaSourceFactory(new DefaultMediaSourceFactory(http))
            .build();
        if (selection != null) player.setTrackSelectionParameters(selection);
        player.setPlaybackSpeed(speed);
        view.setPlayer(player);
        failed = false;
        notice("", false);
        showBuffering(true);
        updatePlayPause();
        player.addListener(new Player.Listener() {
            @Override public void onPlayerError(PlaybackException error) {
                showBuffering(false);
                notice("Could not play this file. Retry or change source. " + error.getErrorCodeName(), true);
            }
            @Override public void onTracksChanged(Tracks tracks) {
                boolean unsupported = tracks.containsType(C.TRACK_TYPE_AUDIO)
                    && !tracks.isTypeSupported(C.TRACK_TYPE_AUDIO);
                if (audioButton != null) {
                    audioButton.setAlpha(unsupported ? 0.45f : 1f);
                    audioButton.setContentDescription(
                        unsupported
                            ? "Audio unavailable. Choose another release."
                            : "Choose audio track"
                    );
                }
                if (subtitlesButton != null)
                    subtitlesButton.setContentDescription("Choose subtitles");
            }
            @Override public void onPlaybackStateChanged(int state) {
                if (state == Player.STATE_READY) {
                    showBuffering(false);
                    hideIntro();
                    if (!failed) notice("", false);
                } else if (state == Player.STATE_BUFFERING) {
                    showBuffering(true);
                } else if (state == Player.STATE_ENDED) {
                    showBuffering(false);
                    showControls();
                }
                updatePlayPause();
            }
            @Override public void onIsPlayingChanged(boolean playing) {
                view.setKeepScreenOn(playing);
                updatePlayPause();
                if (playing) scheduleHide();
                else handler.removeCallbacks(hideRunnable);
            }
        });
        MediaItem.Builder itemBuilder = new MediaItem.Builder()
            .setUri(getIntent().getStringExtra("url"));
        ArrayList<MediaItem.SubtitleConfiguration> subtitleConfigs = new ArrayList<>();
        String subtitleJson = getIntent().getStringExtra("subtitles");
        if (subtitleJson != null && !subtitleJson.isEmpty()) {
            try {
                JSONArray array = new JSONArray(subtitleJson);
                for (int i = 0; i < array.length() && i < 30; i++) {
                    JSONObject entry = array.optJSONObject(i);
                    if (entry == null) continue;
                    String url = entry.optString("url", "");
                    if (!url.startsWith("https://")) continue;
                    String lang = entry.optString("lang", "");
                    String label = entry.optString("label", "");
                    if (lang.length() > 35) lang = lang.substring(0, 35);
                    if (label.length() > 120) label = label.substring(0, 120);
                    MediaItem.SubtitleConfiguration.Builder sub =
                        new MediaItem.SubtitleConfiguration.Builder(Uri.parse(url))
                            .setMimeType(subtitleMime(url))
                            .setLabel(label.isEmpty() ? "Subtitle" : label);
                    if (!lang.isEmpty()) sub.setLanguage(lang);
                    subtitleConfigs.add(sub.build());
                }
            } catch (Exception ignored) {}
        }
        if (!subtitleConfigs.isEmpty())
            itemBuilder.setSubtitleConfigurations(subtitleConfigs);
        player.setMediaItem(itemBuilder.build(), (long) (position * 1000));
        player.prepare();
        player.setPlayWhenReady(resumePlay);
        handler.removeCallbacks(tickRunnable);
        handler.post(tickRunnable);
        updateTransport();
        showControls();
    }

    private void snapshot() {
        if (player == null) return;
        position = player.getCurrentPosition() / 1000.0;
        long durationMs = player.getDuration();
        if (durationMs != C.TIME_UNSET && durationMs > 0) duration = durationMs / 1000.0;
        resumePlay = player.getPlayWhenReady();
        selection = player.getTrackSelectionParameters();
        speed = player.getPlaybackParameters().speed;
    }

    @Override protected void onStop() {
        snapshot();
        if (playerPrefs != null && !positionKey.isEmpty()) {
            playerPrefs.edit()
                .putFloat("position:" + positionKey, (float) position)
                .apply();
        }
        handler.removeCallbacks(tickRunnable);
        handler.removeCallbacks(hideRunnable);
        handler.removeCallbacks(hideHintRunnable);
        if (chooser != null) chooser.dismiss();
        view.setPlayer(null);
        if (player != null) {
            player.release();
            player = null;
        }
        super.onStop();
    }

    @Override protected void onSaveInstanceState(Bundle state) {
        snapshot();
        state.putDouble("position", position);
        state.putBoolean("playing", resumePlay);
        state.putFloat("speed", speed);
        super.onSaveInstanceState(state);
    }

    @Override protected void onDestroy() {
        destroyed = true;
        artworkLoader.shutdownNow();
        handler.removeCallbacksAndMessages(null);
        super.onDestroy();
    }

    @Override public void finish() {
        snapshot();
        android.content.Intent result = new android.content.Intent();
        result.putExtra("seconds", position);
        result.putExtra("duration", duration);
        setResult(RESULT_OK, result);
        super.finish();
    }
}
