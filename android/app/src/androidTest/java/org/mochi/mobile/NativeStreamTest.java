package org.mochi.mobile;

import android.content.Intent;
import androidx.test.core.app.ActivityScenario;
import androidx.test.core.app.ApplicationProvider;
import androidx.test.platform.app.InstrumentationRegistry;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.media3.exoplayer.ExoPlayer;
import org.junit.Test;
import org.junit.runner.RunWith;
import static org.junit.Assert.*;
import java.lang.reflect.Field;
import java.net.ServerSocket;
import java.net.Socket;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.atomic.AtomicBoolean;

@RunWith(AndroidJUnit4.class)
public class NativeStreamTest {
    @Test public void nativeLibraryRejectsMalformedAndObsoleteRequests() {
        long old = StreamNative.nextRequest(), current = StreamNative.nextRequest();
        assertTrue(StreamNative.start("invalid", current).contains("invalid torrent hash"));
        assertTrue(StreamNative.start("invalid", old).contains("superseded"));
        StreamNative.stop(old);StreamNative.stop(StreamNative.nextRequest());
    }
    @Test public void nativePlayerDecodesPrivateLoopbackStreamAndSeeks() throws Exception {
        byte[] media = InstrumentationRegistry.getInstrumentation().getContext().getAssets().open("native-video.mp4").readAllBytes();
        AtomicBoolean authorized = new AtomicBoolean();
        try(ServerSocket server = new ServerSocket(0, 4, java.net.InetAddress.getByName("127.0.0.1"))) {
            Thread peer = new Thread(() -> {
                try {
                    while(!server.isClosed()) try(Socket socket=server.accept()) {
                        BufferedReader reader=new BufferedReader(new InputStreamReader(socket.getInputStream(), StandardCharsets.US_ASCII));
                        String line;while((line=reader.readLine())!=null&&!line.isEmpty())if(line.equalsIgnoreCase("x-mochi-native-token: test-private-token"))authorized.set(true);
                        byte[] header=("HTTP/1.1 200 OK\r\nContent-Type: video/mp4\r\nContent-Length: "+media.length+"\r\nConnection: close\r\n\r\n").getBytes(StandardCharsets.US_ASCII);
                        socket.getOutputStream().write(header);socket.getOutputStream().write(media);
                    }
                } catch(Exception ignored) { }
            });peer.setDaemon(true);peer.start();
            Intent intent=new Intent(ApplicationProvider.getApplicationContext(),MochiPlayerActivity.class);
            intent.putExtra("url","http://127.0.0.1:"+server.getLocalPort()+"/?index=0");intent.putExtra("token","test-private-token");intent.putExtra("title","Native playback fixture");
            try(ActivityScenario<MochiPlayerActivity> scenario=ActivityScenario.launch(intent)) {
                AtomicBoolean decoded=new AtomicBoolean();
                for(int attempt=0;attempt<100&&!decoded.get();attempt++) {
                    scenario.onActivity(activity->{try {Field f=MochiPlayerActivity.class.getDeclaredField("player");f.setAccessible(true);ExoPlayer player=(ExoPlayer)f.get(activity);decoded.set(player!=null&&player.getVideoSize().height>0&&player.getDuration()>0);}catch(Exception e){throw new RuntimeException(e);}});
                    if(!decoded.get())Thread.sleep(100);
                }
                assertTrue("native player must decode real video",decoded.get());assertTrue("stream capability header must be sent",authorized.get());
                scenario.onActivity(activity->{try {Field f=MochiPlayerActivity.class.getDeclaredField("player");f.setAccessible(true);ExoPlayer player=(ExoPlayer)f.get(activity);player.pause();player.seekTo(500);}catch(Exception e){throw new RuntimeException(e);}});
                scenario.recreate();
                scenario.onActivity(activity->{try {Field f=MochiPlayerActivity.class.getDeclaredField("position");f.setAccessible(true);assertTrue("recreation must retain seek position",f.getDouble(activity)>=0.5);}catch(Exception e){throw new RuntimeException(e);}});
            }
        }
    }
}
