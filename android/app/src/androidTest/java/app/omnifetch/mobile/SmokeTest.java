package app.omnifetch.mobile;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

import android.content.Context;
import androidx.lifecycle.Lifecycle;
import androidx.test.core.app.ActivityScenario;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import com.yausername.ffmpeg.FFmpeg;
import com.yausername.youtubedl_android.YoutubeDL;
import com.yausername.youtubedl_android.YoutubeDLRequest;
import com.yausername.youtubedl_android.YoutubeDLResponse;
import java.util.Collections;
import kotlin.Unit;
import org.junit.Test;
import org.junit.runner.RunWith;

/** Checks on a real (emulated) device that the app starts and the bundled download engine runs. */
@RunWith(AndroidJUnit4.class)
public class SmokeTest {

    @Test
    public void appStarts() throws Exception {
        try (ActivityScenario<MainActivity> scenario = ActivityScenario.launch(MainActivity.class)) {
            Thread.sleep(4000);
            assertEquals(Lifecycle.State.RESUMED, scenario.getState());
        }
    }

    @Test
    public void downloadEngineRuns() throws Exception {
        Context ctx = InstrumentationRegistry.getInstrumentation().getTargetContext().getApplicationContext();
        YoutubeDL.getInstance().init(ctx);
        FFmpeg.getInstance().init(ctx);
        YoutubeDLRequest request = new YoutubeDLRequest(Collections.<String>emptyList());
        request.addCommands(Collections.singletonList("--version"));
        YoutubeDLResponse response = YoutubeDL.getInstance().execute(request, "smoke", (p, eta, line) -> Unit.INSTANCE);
        String version = response.getOut().trim();
        assertTrue("unexpected yt-dlp version output: " + version, version.matches("\\d{4}\\.\\d+\\.\\d+.*"));
    }
}
