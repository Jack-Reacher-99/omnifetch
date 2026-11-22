package app.omnifetch.mobile;

import android.app.Dialog;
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
import android.graphics.Color;
import android.graphics.Typeface;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.ViewGroup;
import android.view.Window;
import android.webkit.CookieManager;
import android.webkit.MimeTypeMap;
import android.webkit.WebSettings;
import android.webkit.WebStorage;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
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
import java.io.FileReader;
import java.io.BufferedReader;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.Callable;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.atomic.AtomicReference;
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
    /** Work folders of downloads that are running, by job id. */
    private final Map<String, File> working = new ConcurrentHashMap<>();
    /** Jobs the user asked to stop early and keep. */
    private final Set<String> saving = ConcurrentHashMap.newKeySet();
    private static final String IMPORTED = "imported-cookies.txt";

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
                String id = UUID.randomUUID().toString();
                File cookies = cookieFile(getContext().getApplicationContext(), call.getArray("cookieDomains"), id);
                List<String> args = new ArrayList<>();
                if (cookies != null) {
                    args.add("--cookies");
                    args.add(cookies.getAbsolutePath());
                }
                args.addAll(strings(call.getArray("args")));
                YoutubeDLRequest request = new YoutubeDLRequest(Collections.<String>emptyList());
                request.addCommands(args);
                try {
                    YoutubeDLResponse response = YoutubeDL.getInstance().execute(request, id, (p, eta, line) -> Unit.INSTANCE);
                    JSObject ret = new JSObject();
                    ret.put("out", response.getOut());
                    call.resolve(ret);
                } finally {
                    if (cookies != null) cookies.delete();
                }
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
        final boolean live = Boolean.TRUE.equals(call.getBoolean("live", false));
        pool.execute(() -> {
            Context ctx = getContext().getApplicationContext();
            File base = ctx.getExternalCacheDir() != null ? ctx.getExternalCacheDir() : ctx.getCacheDir();
            File work = new File(base, "work/" + id);
            File cookies = null;
            PowerManager.WakeLock lock = null;
            try {
                ensureReady();
                if (!work.mkdirs() && !work.isDirectory()) throw new Exception("Could not create a work folder");
                working.put(id, work);
                PowerManager pm = (PowerManager) ctx.getSystemService(Context.POWER_SERVICE);
                if (pm != null) {
                    lock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "omnifetch:download");
                    lock.acquire(12 * 60 * 60 * 1000L);
                }
                List<String> args = new ArrayList<>();
                cookies = cookieFile(ctx, call.getArray("cookieDomains"), id);
                if (cookies != null) {
                    args.add("--cookies");
                    args.add(cookies.getAbsolutePath());
                }
                String data = ctx.getFilesDir().getAbsolutePath();
                for (String a : strings(call.getArray("args"))) {
                    if ("__DIR__".equals(a)) args.add(work.getAbsolutePath());
                    else args.add(a.startsWith("__DATA__/") ? data + a.substring("__DATA__".length()) : a);
                }
                // Live recordings report little progress; report how big the recording has grown.
                if (live) {
                    pool.execute(() -> {
                        while (working.containsKey(id)) {
                            try {
                                Thread.sleep(2000);
                            } catch (InterruptedException ignored) {
                                return;
                            }
                            JSObject ev = new JSObject();
                            ev.put("id", id);
                            ev.put("bytes", sizeOf(work));
                            notifyListeners("size", ev);
                        }
                    });
                }
                YoutubeDLRequest request = new YoutubeDLRequest(Collections.<String>emptyList());
                request.addCommands(args);
                Throwable failure = null;
                try {
                    YoutubeDL.getInstance().execute(request, id, (progress, eta, line) -> {
                        JSObject ev = new JSObject();
                        ev.put("id", id);
                        ev.put("line", line);
                        notifyListeners("line", ev);
                        return Unit.INSTANCE;
                    });
                } catch (Throwable e) {
                    failure = e;
                }
                boolean stopped = saving.remove(id);
                if (failure != null && !stopped) throw failure;

                // A stopped recording may only have left a partial file: keep that too.
                List<File> files = new ArrayList<>();
                collect(work, files, stopped);
                if (files.isEmpty()) throw new Exception(stopped ? "The stream was stopped before anything was recorded" : "Nothing was downloaded from this link");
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
                working.remove(id);
                saving.remove(id);
                if (lock != null && lock.isHeld()) lock.release();
                if (cookies != null) cookies.delete();
                deleteTree(work);
            }
        });
    }

    @PluginMethod
    public void cancel(PluginCall call) {
        String id = call.getString("id", "");
        boolean stopped = YoutubeDL.getInstance().destroyProcessById(id);
        // yt-dlp may have started ffmpeg; it must not keep recording on its own.
        File work = working.get(id);
        if (work != null) signalWorkers(work.getAbsolutePath(), 9);
        JSObject ret = new JSObject();
        ret.put("stopped", stopped);
        call.resolve(ret);
    }

    /**
     * Stop a live recording and keep it. yt-dlp and ffmpeg are asked to finish
     * up the way Ctrl+C would, which closes the file properly; if they do not
     * end within 15 seconds they are stopped and the partial file is kept.
     */
    @PluginMethod
    public void stop(PluginCall call) {
        String id = call.getString("id", "");
        File work = working.get(id);
        if (work == null) {
            call.resolve();
            return;
        }
        saving.add(id);
        String marker = work.getAbsolutePath();
        pool.execute(() -> {
            signalWorkers(marker, 2);
            for (int i = 0; i < 30 && working.containsKey(id); i++) {
                try {
                    Thread.sleep(500);
                } catch (InterruptedException ignored) {
                    return;
                }
            }
            if (working.containsKey(id)) {
                signalWorkers(marker, 9);
                YoutubeDL.getInstance().destroyProcessById(id);
            }
        });
        call.resolve();
    }

    /** Send a signal to our own processes (yt-dlp, ffmpeg) whose command line mentions `marker`. */
    private static int signalWorkers(String marker, int signal) {
        int count = 0;
        File[] procs = new File("/proc").listFiles();
        if (procs == null) return 0;
        int self = android.os.Process.myPid();
        for (File p : procs) {
            String name = p.getName();
            if (!name.matches("\\d+")) continue;
            int pid = Integer.parseInt(name);
            if (pid == self) continue;
            try (FileInputStream in = new FileInputStream(new File(p, "cmdline"))) {
                byte[] buf = new byte[16384];
                int n = in.read(buf);
                if (n <= 0) continue;
                String cmd = new String(buf, 0, n, StandardCharsets.UTF_8).replace('\0', ' ');
                if (!cmd.contains(marker)) continue;
                android.os.Process.sendSignal(pid, signal);
                count++;
            } catch (Throwable ignored) {
                // not ours, or already gone
            }
        }
        return count;
    }

    private static long sizeOf(File dir) {
        long total = 0;
        File[] list = dir.listFiles();
        if (list == null) return 0;
        for (File f : list) total += f.isDirectory() ? sizeOf(f) : f.length();
        return total;
    }

    // ------------------------------------------------------------ accounts

    /** Run on the UI thread and wait for the result (WebView classes expect it). */
    private <T> T onUi(Callable<T> fn) throws Exception {
        AtomicReference<T> result = new AtomicReference<>();
        AtomicReference<Exception> error = new AtomicReference<>();
        CountDownLatch done = new CountDownLatch(1);
        getActivity().runOnUiThread(() -> {
            try {
                result.set(fn.call());
            } catch (Exception e) {
                error.set(e);
            } finally {
                done.countDown();
            }
        });
        done.await();
        if (error.get() != null) throw error.get();
        return result.get();
    }

    /** The sign-ins made in the app plus any imported cookies.txt, as a private Netscape cookies file. */
    private File cookieFile(Context ctx, JSArray domainList, String id) throws Exception {
        List<String> domains = strings(domainList);
        List<String> lines = onUi(() -> {
            List<String> out = new ArrayList<>();
            Set<String> seen = new HashSet<>();
            CookieManager cm = CookieManager.getInstance();
            long expiry = System.currentTimeMillis() / 1000 + 30L * 24 * 3600;
            for (String d : domains) {
                for (String host : new String[] { d, "www." + d }) {
                    String all = cm.getCookie("https://" + host);
                    if (all == null) continue;
                    for (String pair : all.split(";\\s*")) {
                        int eq = pair.indexOf('=');
                        if (eq <= 0) continue;
                        String name = pair.substring(0, eq).trim();
                        String value = pair.substring(eq + 1).trim();
                        if (name.isEmpty() || name.contains("\t") || value.contains("\t") || !seen.add(d + "|" + name)) continue;
                        out.add("." + d + "\tTRUE\t/\tTRUE\t" + expiry + "\t" + name + "\t" + value);
                    }
                }
            }
            return out;
        });
        File imported = new File(ctx.getFilesDir(), IMPORTED);
        if (imported.exists()) {
            try (BufferedReader r = new BufferedReader(new FileReader(imported))) {
                for (String l = r.readLine(); l != null; l = r.readLine()) {
                    if ((l.startsWith("#HttpOnly_") || !l.startsWith("#")) && l.split("\t").length >= 7) lines.add(l);
                }
            }
        }
        if (lines.isEmpty()) return null;
        File f = new File(ctx.getCacheDir(), "cookies-" + id + ".txt");
        try (FileOutputStream out = new FileOutputStream(f)) {
            out.write(("# Netscape HTTP Cookie File\n" + String.join("\n", lines) + "\n").getBytes(StandardCharsets.UTF_8));
        }
        return f;
    }

    /** Which sites have a sign-in: a site counts when one of its session cookies is present. */
    @PluginMethod
    public void accounts(PluginCall call) {
        try {
            JSArray sites = call.getArray("sites");
            JSObject signedIn = onUi(() -> {
                CookieManager cm = CookieManager.getInstance();
                JSObject out = new JSObject();
                for (int i = 0; i < sites.length(); i++) {
                    org.json.JSONObject site = sites.getJSONObject(i);
                    org.json.JSONArray domains = site.getJSONArray("domains");
                    org.json.JSONArray names = site.getJSONArray("cookies");
                    boolean in = false;
                    for (int d = 0; d < domains.length() && !in; d++) {
                        for (String host : new String[] { domains.getString(d), "www." + domains.getString(d) }) {
                            String all = cm.getCookie("https://" + host);
                            if (all == null || all.isEmpty()) continue;
                            if (names.length() == 0) in = true;
                            for (int n = 0; n < names.length(); n++) if (("; " + all).contains("; " + names.getString(n) + "=")) in = true;
                        }
                    }
                    out.put(site.getString("id"), in);
                }
                return out;
            });
            JSObject ret = new JSObject();
            ret.put("signedIn", signedIn);
            ret.put("imported", new File(getContext().getFilesDir(), IMPORTED).exists());
            call.resolve(ret);
        } catch (Exception e) {
            call.reject(message(e));
        }
    }

    /** A full-screen browser for signing in. Resolves when the user taps Done or goes back out of it. */
    @PluginMethod
    public void signIn(PluginCall call) {
        String url = call.getString("url", "");
        String title = call.getString("title", "Sign in");
        getActivity().runOnUiThread(() -> {
            Context ctx = getActivity();
            Dialog dialog = new Dialog(ctx, android.R.style.Theme_DeviceDefault_NoActionBar);
            LinearLayout root = new LinearLayout(ctx);
            root.setOrientation(LinearLayout.VERTICAL);
            root.setBackgroundColor(Color.rgb(22, 22, 25));

            LinearLayout bar = new LinearLayout(ctx);
            bar.setOrientation(LinearLayout.HORIZONTAL);
            bar.setGravity(Gravity.CENTER_VERTICAL);
            int pad = (int) (12 * ctx.getResources().getDisplayMetrics().density);
            bar.setPadding(pad, pad / 2, pad / 2, pad / 2);
            TextView label = new TextView(ctx);
            label.setText(title);
            label.setTextColor(Color.rgb(242, 239, 230));
            label.setTypeface(Typeface.DEFAULT_BOLD);
            label.setTextSize(16);
            Button done = new Button(ctx);
            done.setText("Done");
            done.setAllCaps(false);
            done.setTextColor(Color.rgb(20, 10, 0));
            done.setBackgroundColor(Color.rgb(255, 112, 32));
            bar.addView(label, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
            bar.addView(done, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT));

            WebView web = new WebView(ctx);
            WebSettings ws = web.getSettings();
            ws.setJavaScriptEnabled(true);
            ws.setDomStorageEnabled(true);
            ws.setSupportMultipleWindows(false);
            // Present an ordinary mobile Chrome: some sites refuse to show sign-in pages to in-app browsers.
            ws.setUserAgentString(ws.getUserAgentString().replace("; wv", "").replaceAll("Version/[\\d.]+ ", ""));
            CookieManager cm = CookieManager.getInstance();
            cm.setAcceptCookie(true);
            cm.setAcceptThirdPartyCookies(web, true);
            web.setWebViewClient(new WebViewClient());

            root.addView(bar, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
            root.addView(web, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f));
            ViewCompat.setOnApplyWindowInsetsListener(root, (v, insets) -> {
                Insets b = insets.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.ime());
                v.setPadding(b.left, b.top, b.right, b.bottom);
                return WindowInsetsCompat.CONSUMED;
            });
            dialog.setContentView(root);
            done.setOnClickListener(v -> dialog.dismiss());
            dialog.setOnKeyListener((d, keyCode, event) -> {
                if (keyCode == KeyEvent.KEYCODE_BACK && event.getAction() == KeyEvent.ACTION_UP && web.canGoBack()) {
                    web.goBack();
                    return true;
                }
                return false;
            });
            dialog.setOnDismissListener(d -> {
                cm.flush();
                web.destroy();
                call.resolve();
            });
            web.loadUrl(url);
            dialog.show();
            Window w = dialog.getWindow();
            if (w != null) w.setLayout(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT);
        });
    }

    @PluginMethod
    public void signOut(PluginCall call) {
        try {
            List<String> domains = strings(call.getArray("domains"));
            onUi(() -> {
                CookieManager cm = CookieManager.getInstance();
                for (String d : domains) {
                    for (String host : new String[] { d, "www." + d }) {
                        String all = cm.getCookie("https://" + host);
                        if (all != null) {
                            for (String pair : all.split(";\\s*")) {
                                int eq = pair.indexOf('=');
                                if (eq <= 0) continue;
                                String name = pair.substring(0, eq).trim();
                                for (String attr : new String[] { "", "; Domain=" + d, "; Domain=." + d }) {
                                    cm.setCookie("https://" + host, name + "=; Max-Age=0; Path=/" + attr);
                                }
                            }
                        }
                        WebStorage.getInstance().deleteOrigin("https://" + host);
                    }
                }
                cm.flush();
                return null;
            });
            call.resolve();
        } catch (Exception e) {
            call.reject(message(e));
        }
    }

    @PluginMethod
    public void importCookies(PluginCall call) {
        try (FileOutputStream out = new FileOutputStream(new File(getContext().getFilesDir(), IMPORTED))) {
            out.write(call.getString("text", "").getBytes(StandardCharsets.UTF_8));
            call.resolve();
        } catch (Exception e) {
            call.reject(message(e));
        }
    }

    @PluginMethod
    public void clearImportedCookies(PluginCall call) {
        // noinspection ResultOfMethodCallIgnored
        new File(getContext().getFilesDir(), IMPORTED).delete();
        call.resolve();
    }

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

    private static void collect(File dir, List<File> out, boolean partial) {
        File[] list = dir.listFiles();
        if (list == null) return;
        for (File f : list) {
            String n = f.getName();
            if (f.isDirectory()) collect(f, out, partial);
            else if (f.length() > 0 && !n.endsWith(".ytdl") && !n.contains(".part-Frag") && (partial || !n.endsWith(".part"))) out.add(f);
        }
    }

    /** Recordings cut off mid-way are MPEG-TS whatever their name says; name them so players open them. */
    private static String publishedName(File f) {
        String name = f.getName();
        if (!name.endsWith(".part")) return name;
        name = name.substring(0, name.length() - ".part".length());
        try (FileInputStream in = new FileInputStream(f)) {
            byte[] head = new byte[189];
            if (in.read(head) == head.length && head[0] == 0x47 && head[188] == 0x47) name = name.replaceAll("\\.[A-Za-z0-9]+$", "") + ".ts";
        } catch (Exception ignored) {
            // keep the name as it is
        }
        return name;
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
            case "ts": return "video/mp2t";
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
        String name = publishedName(f);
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
