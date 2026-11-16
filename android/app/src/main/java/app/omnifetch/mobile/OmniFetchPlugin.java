package app.omnifetch.mobile;

import android.app.DownloadManager;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.os.PowerManager;
import android.provider.MediaStore;
import android.webkit.MimeTypeMap;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.yausername.ffmpeg.FFmpeg;
import com.yausername.youtubedl_android.YoutubeDL;
import com.yausername.youtubedl_android.YoutubeDLRequest;
import com.yausername.youtubedl_android.YoutubeDLResponse;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import kotlin.Unit;

/**
 * Bridge between the web interface and the download engine (yt-dlp + FFmpeg,
 * provided by the youtubedl-android library).
 */
@CapacitorPlugin(name = "OmniFetch")
public class OmniFetchPlugin extends Plugin {

    private static final String FOLDER = "OmniFetch";
    private final ExecutorService pool = Executors.newCachedThreadPool();
    private boolean ready = false;

    @Override
    public void load() {
        shareIntent(getActivity().getIntent());
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        shareIntent(intent);
    }

    /** A link shared to the app from another app ("Share" in YouTube, a browser, ...). */
    private void shareIntent(Intent intent) {
        if (intent == null || !Intent.ACTION_SEND.equals(intent.getAction())) return;
        String text = intent.getStringExtra(Intent.EXTRA_TEXT);
        if (text == null || text.isEmpty()) return;
        JSObject data = new JSObject();
        data.put("text", text);
        notifyListeners("sharedText", data, true);
    }

    private synchronized void ensureReady() throws Exception {
        if (ready) return;
        Context ctx = getContext().getApplicationContext();
        YoutubeDL.getInstance().init(ctx);
        FFmpeg.getInstance().init(ctx);
        ready = true;
    }

    private String engineVersion() {
        String v = YoutubeDL.getInstance().versionName(getContext().getApplicationContext());
        if (v == null || v.isEmpty()) v = YoutubeDL.getInstance().version(getContext().getApplicationContext());
        return v == null ? "" : v;
    }

    private static String message(Throwable e) {
        String m = e.getMessage();
        return m == null || m.isEmpty() ? e.getClass().getSimpleName() : m;
    }

    private static List<String> strings(JSArray array) throws Exception {
        List<String> out = new ArrayList<>();
        if (array != null) for (int i = 0; i < array.length(); i++) out.add(array.getString(i));
        return out;
    }

    @PluginMethod
    public void status(PluginCall call) {
        pool.execute(() -> {
            try {
                ensureReady();
                JSObject ret = new JSObject();
                ret.put("version", engineVersion());
                ret.put("sdk", Build.VERSION.SDK_INT);
                call.resolve(ret);
            } catch (Throwable e) {
                call.reject(message(e));
            }
        });
    }

    /** Fetch the newest yt-dlp so downloads keep working when sites change. */
    @PluginMethod
    public void update(PluginCall call) {
        pool.execute(() -> {
            try {
                ensureReady();
                YoutubeDL.getInstance().updateYoutubeDL(getContext().getApplicationContext(), YoutubeDL.UpdateChannel._STABLE);
                JSObject ret = new JSObject();
                ret.put("version", engineVersion());
                call.resolve(ret);
            } catch (Throwable e) {
                call.reject(message(e));
            }
        });
    }

    /** Run yt-dlp with the given arguments and return what it printed. */
    @PluginMethod
    public void run(PluginCall call) {
        pool.execute(() -> {
            try {
                ensureReady();
                YoutubeDLRequest request = new YoutubeDLRequest(Collections.<String>emptyList());
                request.addCommands(strings(call.getArray("args")));
                YoutubeDLResponse response = YoutubeDL.getInstance().execute(request, UUID.randomUUID().toString(), (p, eta, line) -> Unit.INSTANCE);
                JSObject ret = new JSObject();
                ret.put("out", response.getOut());
                call.resolve(ret);
            } catch (Throwable e) {
                call.reject(message(e));
            }
        });
    }

    /**
     * Download with yt-dlp into a private work folder, then move the results
     * to the public Downloads/OmniFetch folder. In the arguments "__DIR__" is
     * replaced with the work folder and a leading "__DATA__" with the app's data folder. Output lines are sent as "line" events.
     */
    @PluginMethod
    public void download(PluginCall call) {
        final String id = call.getString("id", UUID.randomUUID().toString());
        pool.execute(() -> {
            Context ctx = getContext().getApplicationContext();
            File base = ctx.getExternalCacheDir() != null ? ctx.getExternalCacheDir() : ctx.getCacheDir();
            File work = new File(base, "work/" + id);
            PowerManager.WakeLock lock = null;
            try {
                ensureReady();
                if (!work.mkdirs() && !work.isDirectory()) throw new Exception("Could not create a work folder");
                PowerManager pm = (PowerManager) ctx.getSystemService(Context.POWER_SERVICE);
                if (pm != null) {
                    lock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "omnifetch:download");
                    lock.acquire(6 * 60 * 60 * 1000L);
                }
                List<String> args = new ArrayList<>();
                String data = ctx.getFilesDir().getAbsolutePath();
                for (String a : strings(call.getArray("args"))) {
                    if ("__DIR__".equals(a)) args.add(work.getAbsolutePath());
                    else args.add(a.startsWith("__DATA__/") ? data + a.substring("__DATA__".length()) : a);
                }
                YoutubeDLRequest request = new YoutubeDLRequest(Collections.<String>emptyList());
                request.addCommands(args);
                YoutubeDL.getInstance().execute(request, id, (progress, eta, line) -> {
                    JSObject ev = new JSObject();
                    ev.put("id", id);
                    ev.put("line", line);
                    notifyListeners("line", ev);
                    return Unit.INSTANCE;
                });

                List<File> files = new ArrayList<>();
                collect(work, files);
                if (files.isEmpty()) throw new Exception("Nothing was downloaded from this link");
                JSArray outputs = new JSArray();
                for (File f : files) outputs.put(publish(ctx, f));
                JSObject ret = new JSObject();
                ret.put("outputs", outputs);
                call.resolve(ret);
            } catch (YoutubeDL.CanceledException e) {
                call.reject("Canceled", "CANCELED");
            } catch (Throwable e) {
                call.reject(message(e));
            } finally {
                if (lock != null && lock.isHeld()) lock.release();
                deleteTree(work);
            }
        });
    }

    @PluginMethod
    public void cancel(PluginCall call) {
        String id = call.getString("id", "");
        boolean stopped = YoutubeDL.getInstance().destroyProcessById(id);
        JSObject ret = new JSObject();
        ret.put("stopped", stopped);
        call.resolve(ret);
    }

    /** Open a finished download in whatever app handles its type. */
    @PluginMethod
    public void open(PluginCall call) {
        try {
            Uri uri = Uri.parse(call.getString("uri", ""));
            Intent intent = new Intent(Intent.ACTION_VIEW);
            String mime = getContext().getContentResolver().getType(uri);
            intent.setDataAndType(uri, mime == null ? "*/*" : mime);
            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            call.resolve();
        } catch (Throwable e) {
            call.reject("No app on this device can open this file");
        }
    }

    @PluginMethod
    public void openDownloads(PluginCall call) {
        try {
            Intent intent = new Intent(DownloadManager.ACTION_VIEW_DOWNLOADS);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            call.resolve();
        } catch (Throwable e) {
            call.reject("Could not open the Downloads app");
        }
    }

    @PluginMethod
    public void clipboard(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            String text = "";
            try {
                ClipboardManager cm = (ClipboardManager) getContext().getSystemService(Context.CLIPBOARD_SERVICE);
                ClipData clip = cm == null ? null : cm.getPrimaryClip();
                if (clip != null && clip.getItemCount() > 0) {
                    CharSequence s = clip.getItemAt(0).coerceToText(getContext());
                    if (s != null) text = s.toString();
                }
            } catch (Throwable ignored) {
                // Clipboard access is best effort.
            }
            JSObject ret = new JSObject();
            ret.put("text", text);
            call.resolve(ret);
        });
    }

    // ------------------------------------------------------------ files

    private static void collect(File dir, List<File> out) {
        File[] list = dir.listFiles();
        if (list == null) return;
        for (File f : list) {
            if (f.isDirectory()) collect(f, out);
            else if (!f.getName().endsWith(".part") && !f.getName().endsWith(".ytdl") && f.length() > 0) out.add(f);
        }
    }

    private static void deleteTree(File f) {
        File[] list = f.listFiles();
        if (list != null) for (File c : list) deleteTree(c);
        // noinspection ResultOfMethodCallIgnored
        f.delete();
    }

    private static String mimeOf(String name) {
        int dot = name.lastIndexOf('.');
        String ext = dot < 0 ? "" : name.substring(dot + 1).toLowerCase(Locale.ROOT);
        String mime = MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext);
        if (mime != null) return mime;
        switch (ext) {
            case "mkv": return "video/x-matroska";
            case "opus": return "audio/ogg";
            case "m4a": return "audio/mp4";
            case "flac": return "audio/flac";
            case "srt": return "application/x-subrip";
            default: return "application/octet-stream";
        }
    }

    private static void copy(InputStream in, OutputStream out) throws Exception {
        byte[] buf = new byte[1 << 16];
        int n;
        while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
    }

    /** Put a finished file where the user can find it and describe it for the interface. */
    private JSObject publish(Context ctx, File f) throws Exception {
        String name = f.getName();
        String mime = mimeOf(name);
        Uri uri;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            ContentResolver resolver = ctx.getContentResolver();
            ContentValues values = new ContentValues();
            values.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
            values.put(MediaStore.MediaColumns.MIME_TYPE, mime);
            values.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/" + FOLDER);
            values.put(MediaStore.MediaColumns.IS_PENDING, 1);
            uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
            if (uri == null) throw new Exception("Could not save to the Downloads folder");
            try (InputStream in = new FileInputStream(f); OutputStream out = resolver.openOutputStream(uri)) {
                if (out == null) throw new Exception("Could not save to the Downloads folder");
                copy(in, out);
            } catch (Exception e) {
                resolver.delete(uri, null, null);
                throw e;
            }
            values.clear();
            values.put(MediaStore.MediaColumns.IS_PENDING, 0);
            resolver.update(uri, values, null, null);
        } else {
            // Before Android 10 the shared Downloads folder needs a storage permission,
            // so files go to the app's own folder, which file managers can still browse.
            File dir = new File(ctx.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS), FOLDER);
            if (!dir.mkdirs() && !dir.isDirectory()) throw new Exception("Could not create the download folder");
            File dest = new File(dir, name);
            for (int i = 1; dest.exists(); i++) dest = new File(dir, "(" + i + ") " + name);
            try (InputStream in = new FileInputStream(f); OutputStream out = new FileOutputStream(dest)) {
                copy(in, out);
            }
            uri = FileProvider.getUriForFile(ctx, ctx.getPackageName() + ".fileprovider", dest);
        }
        JSObject o = new JSObject();
        o.put("name", name);
        o.put("uri", uri.toString());
        o.put("mime", mime);
        return o;
    }
}
