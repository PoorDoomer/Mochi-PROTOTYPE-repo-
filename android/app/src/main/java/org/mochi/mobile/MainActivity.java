package org.mochi.mobile;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override public void onCreate(android.os.Bundle state) {
        registerPlugin(MochiStreamPlugin.class);
        super.onCreate(state);
    }
}
