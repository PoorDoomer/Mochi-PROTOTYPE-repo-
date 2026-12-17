package org.mochi.mobile;

/** Same Mochi Stream core as desktop, embedded rather than spawned. */
public final class StreamNative {
    static { System.loadLibrary("mochistream"); }
    private StreamNative() {}
    private static native byte[] startBytes(String infoHash, long request);
    public static String start(String infoHash, long request) {
        return new String(startBytes(infoHash, request), java.nio.charset.StandardCharsets.UTF_8);
    }
    public static native void stop(long request);
    public static native long nextRequest();
}
