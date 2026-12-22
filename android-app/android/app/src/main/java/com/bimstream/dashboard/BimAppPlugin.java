package com.bimstream.dashboard;

import android.content.pm.PackageInfo;
import android.os.Build;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Tells the dashboard what this build of the app can do. "push" is true only
 * when the app was built with Firebase (google-services.json): asking the push
 * plugin to register without it would crash the app. "versionCode" lets the
 * dashboard tell when a newer APK is out.
 */
@CapacitorPlugin(name = "BimApp")
public class BimAppPlugin extends Plugin {

    @PluginMethod
    public void info(PluginCall call) {
        int id = getContext().getResources().getIdentifier("google_app_id", "string", getContext().getPackageName());
        JSObject r = new JSObject();
        r.put("push", id != 0);
        try {
            PackageInfo p = getContext().getPackageManager().getPackageInfo(getContext().getPackageName(), 0);
            r.put("versionCode", Build.VERSION.SDK_INT >= 28 ? p.getLongVersionCode() : p.versionCode);
            r.put("versionName", p.versionName);
        } catch (Exception ignored) {
            // Unknown version: the dashboard treats it as old.
        }
        call.resolve(r);
    }
}
