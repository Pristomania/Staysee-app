package ru.staysee.app;

import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import androidx.core.content.pm.PackageInfoCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Set;

/**
 * A new file of the app (owner's question of 04.12.2026: «can't the app just update itself?»). Android lets nobody but a store put a new
 * file over an installed app without a tap, so the site (src/lib/androidUpdate.ts) notices a newer file itself and asks this plugin for two
 * things: which version is installed, and to hand the file to the phone's browser, which downloads it and offers to install it.
 * The plugin opens nothing but the file of the app itself, from the addresses of the app itself.
 */
@CapacitorPlugin(name = "StaySeeUpdate")
public class StaySeeUpdatePlugin extends Plugin {

    /** Where the site publishes the file (src/lib/androidDownload.ts). */
    private static final String FILE_PATH = "/downloads/staysee-android.apk";

    /** The main address of the app and the reserve one. */
    private static final Set<String> OWN_HOSTS = new HashSet<>(Arrays.asList("app.stayseeai.online", "staysee.ru"));

    /** The version the phone has on record for this app: its name (1.0.<build>) and number. */
    @PluginMethod
    public void version(PluginCall call) {
        try {
            PackageInfo info = getContext().getPackageManager().getPackageInfo(getContext().getPackageName(), 0);
            JSObject ret = new JSObject();
            ret.put("name", info.versionName);
            ret.put("code", PackageInfoCompat.getLongVersionCode(info));
            call.resolve(ret);
        } catch (PackageManager.NameNotFoundException e) {
            call.reject("the version of the app is unknown");
        }
    }

    /** Opens the file of the app in the phone's browser. Anything else is refused: a page must not be able to send the phone elsewhere. */
    @PluginMethod
    public void download(PluginCall call) {
        String raw = call.getString("url");
        Uri uri = raw == null ? null : Uri.parse(raw);
        boolean ours = uri != null
            && "https".equals(uri.getScheme())
            && uri.getHost() != null
            && OWN_HOSTS.contains(uri.getHost())
            && uri.getUserInfo() == null
            && uri.getPort() == -1
            && FILE_PATH.equals(uri.getPath())
            && uri.getQuery() == null;
        if (!ours) {
            call.reject("this is not the file of the app");
            return;
        }
        try {
            Intent intent = new Intent(Intent.ACTION_VIEW, uri);
            intent.addCategory(Intent.CATEGORY_BROWSABLE);
            getContext().startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            call.resolve();
        } catch (ActivityNotFoundException e) {
            call.reject("the phone has no browser to open the file");
        }
    }
}
