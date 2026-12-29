package com.zktimer.app;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Lays a phone's window on its side while Streamer Mode is on, so a TV mirroring the phone shows a
 * wide picture. MainActivity owns the orientation; tablets ignore this. Nothing is stored: the app
 * always opens upright.
 */
@CapacitorPlugin(name = "LandscapeHold")
public class LandscapeHoldPlugin extends Plugin {

    @PluginMethod
    public void hold(PluginCall call) {
        boolean on = Boolean.TRUE.equals(call.getBoolean("on", false));
        getActivity().runOnUiThread(() -> {
            ((MainActivity) getActivity()).holdLandscape(on);
            call.resolve();
        });
    }
}
