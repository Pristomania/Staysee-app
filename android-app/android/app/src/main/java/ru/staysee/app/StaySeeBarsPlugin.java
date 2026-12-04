package ru.staysee.app;

import android.graphics.Color;
import android.view.View;
import android.view.Window;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.regex.Pattern;

/**
 * The colour behind the system bars (the strips under the clock and under the phone's buttons). The page is drawn between the bars and what
 * is behind them is the window's own background: white on a phone in light mode, next to a dark page. The site (src/lib/nativeBars.ts) tells
 * the colour of the chosen theme and whether that page is light, so that the icons of the bars (time, battery) stay readable on it.
 */
@CapacitorPlugin(name = "StaySeeBars")
public class StaySeeBarsPlugin extends Plugin {

    private static final Pattern COLOR = Pattern.compile("^#[0-9a-fA-F]{6}$");

    @PluginMethod
    public void setColors(PluginCall call) {
        String color = call.getString("color");
        if (color == null || !COLOR.matcher(color).matches()) {
            call.reject("color must look like #rrggbb");
            return;
        }
        final int parsed = Color.parseColor(color);
        // light = the page is light, so the icons of the bars must be dark.
        final boolean light = Boolean.TRUE.equals(call.getBoolean("light", false));

        getActivity().runOnUiThread(() -> {
            Window window = getActivity().getWindow();
            View decor = window.getDecorView();
            decor.setBackgroundColor(parsed);
            WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(window, decor);
            controller.setAppearanceLightStatusBars(light);
            controller.setAppearanceLightNavigationBars(light);
            call.resolve();
        });
    }
}
