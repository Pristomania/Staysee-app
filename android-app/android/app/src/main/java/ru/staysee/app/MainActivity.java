package ru.staysee.app;

import android.os.Bundle;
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
    }
}
