package ru.staysee.app;

import android.os.Bundle;
import android.webkit.WebView;
import androidx.activity.OnBackPressedCallback;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // The colour behind the system bars follows the theme of the site (src/lib/nativeBars.ts). It must be registered before the bridge starts.
        registerPlugin(StaySeeBarsPlugin.class);
        // A new file of the app is offered by the site (src/lib/androidUpdate.ts); this plugin tells the installed version and opens the file.
        registerPlugin(StaySeeUpdatePlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        // The swipe or button "back". The shell has no back handling of its own (it does not carry @capacitor/app), so without this the gesture
        // always closed the app, even from a screen opened inside it (05.12.2026: the offer left no way back). The site keeps its own screen
        // history (src/lib/appHistory.ts), so going back in the page is the site's "back"; only when there is nothing left does the app close.
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                WebView webView = getBridge() == null ? null : getBridge().getWebView();
                if (webView != null && webView.canGoBack()) {
                    webView.goBack();
                    return;
                }
                // Nothing to go back to: let the system do what it does (leave the app), then listen again in case the app stays alive.
                setEnabled(false);
                getOnBackPressedDispatcher().onBackPressed();
                setEnabled(true);
            }
        });
    }
}
