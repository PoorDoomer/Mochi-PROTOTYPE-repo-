package org.mochi.mobile;

import android.app.Activity;
import android.content.Intent;
import android.os.Bundle;
import android.view.WindowManager;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Button;
import android.text.TextUtils;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.media3.common.C;
import androidx.media3.common.MediaItem;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.Player;
import androidx.media3.datasource.DefaultHttpDataSource;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory;
import androidx.media3.ui.PlayerView;
import java.util.Map;

/** Native codec/container support, with no mixed-content WebView exception. */
public class MochiPlayerActivity extends Activity {
    private ExoPlayer player;
    private PlayerView view;
    private TextView status;
    private double position, duration;
    private boolean resumePlay;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        position = state == null ? getIntent().getDoubleExtra("resume",0) : state.getDouble("position",0);
        resumePlay = state == null || state.getBoolean("playing",true);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        LinearLayout layout = new LinearLayout(this);layout.setOrientation(LinearLayout.VERTICAL);layout.setBackgroundColor(0xff15121a);
        TextView title = new TextView(this);title.setText(getIntent().getStringExtra("title"));title.setTextColor(0xfffaf7f5);title.setPadding(24,24,24,16);title.setMaxLines(2);title.setEllipsize(TextUtils.TruncateAt.END);layout.addView(title);
        view = new PlayerView(this);view.setShowBuffering(PlayerView.SHOW_BUFFERING_WHEN_PLAYING);view.setShowSubtitleButton(true);view.setShowNextButton(false);view.setShowPreviousButton(false);
        layout.addView(view,new LinearLayout.LayoutParams(-1,0,1));
        status = new TextView(this);status.setTextColor(0xfffaf7f5);status.setPadding(24,12,24,12);layout.addView(status);
        Button retry = new Button(this);retry.setText("Retry playback");retry.setOnClickListener(v -> {status.setText("");if(player!=null){player.prepare();player.play();}});layout.addView(retry);
        Button back = new Button(this);back.setText("Back to Mochi");back.setOnClickListener(v -> finish());layout.addView(back);
        setContentView(layout);
        ViewCompat.setOnApplyWindowInsetsListener(layout,(v,insets)->{
            androidx.core.graphics.Insets bars=insets.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout());
            v.setPadding(bars.left,bars.top,bars.right,bars.bottom);return insets;
        });
    }
    @Override protected void onStart() {super.onStart();
        DefaultHttpDataSource.Factory http = new DefaultHttpDataSource.Factory()
            .setConnectTimeoutMs(15000).setReadTimeoutMs(35000)
            .setDefaultRequestProperties(Map.of("x-mochi-native-token",getIntent().getStringExtra("token")));
        player = new ExoPlayer.Builder(this).setMediaSourceFactory(new DefaultMediaSourceFactory(http)).build();view.setPlayer(player);
        player.addListener(new Player.Listener(){
            @Override public void onPlayerError(PlaybackException error){status.setText("This stream could not play. Retry or choose another source. " + error.getErrorCodeName());}
            @Override public void onPlaybackStateChanged(int state){if(state==Player.STATE_READY)status.setText("");}
        });
        player.setMediaItem(MediaItem.fromUri(getIntent().getStringExtra("url")),(long)(position*1000));player.prepare();player.setPlayWhenReady(resumePlay);
    }
    private void snapshot(){if(player!=null){position=player.getCurrentPosition()/1000.0;long d=player.getDuration();if(d!=C.TIME_UNSET&&d>0)duration=d/1000.0;resumePlay=player.getPlayWhenReady();}}
    @Override protected void onStop(){snapshot();view.setPlayer(null);if(player!=null){player.release();player=null;}super.onStop();}
    @Override protected void onSaveInstanceState(Bundle state){snapshot();state.putDouble("position",position);state.putBoolean("playing",resumePlay);super.onSaveInstanceState(state);}
    @Override public void finish(){snapshot();Intent result=new Intent();result.putExtra("seconds",position);result.putExtra("duration",duration);setResult(RESULT_OK,result);super.finish();}
}
