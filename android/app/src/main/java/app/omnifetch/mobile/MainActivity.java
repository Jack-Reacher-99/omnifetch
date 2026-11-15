package app.omnifetch.mobile;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(OmniFetchPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
