package com.bimstream.dashboard;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Tells the dashboard what this build of the app can do. "push" is true only
 * when the app was built with Firebase (google-services.json): asking the push
 * plugin to register without it would crash the app.
 */
@CapacitorPlugin(name = "BimApp")
public class BimAppPlugin extends Plugin {

    @PluginMethod
    public void info(PluginCall call) {
        int id = getContext().getResources().getIdentifier("google_app_id", "string", getContext().getPackageName());
        JSObject r = new JSObject();
        r.put("push", id != 0);
        call.resolve(r);
    }
}
