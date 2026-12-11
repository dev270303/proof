package APP_PACKAGE;

import android.Manifest;
import android.app.Activity;
import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.view.View;
import android.view.Window;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import org.json.JSONObject;

import java.io.InputStream;
import java.util.Iterator;

/**
 * A small, dependency-free WebView shell. The web app in assets/www is served from
 * https://app.local/ so it runs in a secure context (camera, IndexedDB, crypto).
 * window.AndroidBridge exposes reminders, vibration, sharing and permission requests.
 */
public class MainActivity extends Activity {
    static final String HOST = "app.local";
    static final String CHANNEL = "reminders";
    private WebView web;
    private PermissionRequest pendingWebPermission;
    private ValueCallback<Uri[]> fileCallback;
    private android.speech.tts.TextToSpeech tts;
    private boolean ttsReady;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        Window w = getWindow();
        w.setStatusBarColor(Color.parseColor(getString(R.string.bar_color)));
        w.setNavigationBarColor(Color.parseColor(getString(R.string.bar_color)));
        if (getString(R.string.bar_light).equals("1") && Build.VERSION.SDK_INT >= 26) {
            w.getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
        }
        makeChannel(this);

        web = new WebView(this);
        web.setBackgroundColor(Color.parseColor(getString(R.string.bar_color)));
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);
        s.setTextZoom(100);
        web.addJavascriptInterface(new Bridge(), "AndroidBridge");
        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest req) {
                Uri u = req.getUrl();
                if (!HOST.equals(u.getHost())) return null;
                String path = u.getPath();
                if (path == null || path.equals("/") || path.isEmpty()) path = "/index.html";
                try {
                    InputStream in = getAssets().open("www" + path);
                    return new WebResourceResponse(mime(path), "utf-8", in);
                } catch (Exception e) {
                    return new WebResourceResponse("text/plain", "utf-8", 404, "Not found", null, null);
                }
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
                Uri u = req.getUrl();
                if (HOST.equals(u.getHost())) return false;
                try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (Exception ignored) { }
                return true;
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onPermissionRequest(PermissionRequest request) {
                runOnUiThread(() -> {
                    if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
                        request.grant(request.getResources());
                    } else {
                        pendingWebPermission = request;
                        requestPermissions(new String[]{Manifest.permission.CAMERA}, 7);
                    }
                });
            }

            @Override
            public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = cb;
                try { startActivityForResult(p.createIntent(), 9); } catch (Exception e) { fileCallback = null; return false; }
                return true;
            }
        });
        setContentView(web);
        if (state != null) web.restoreState(state);
        else web.loadUrl("https://" + HOST + "/index.html");
    }

    @Override
    protected void onSaveInstanceState(Bundle out) { super.onSaveInstanceState(out); web.saveState(out); }

    @Override
    public void onRequestPermissionsResult(int code, String[] perms, int[] results) {
        if (code == 7 && pendingWebPermission != null) {
            if (results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED) pendingWebPermission.grant(pendingWebPermission.getResources());
            else pendingWebPermission.deny();
            pendingWebPermission = null;
        }
        if (code == 8) web.evaluateJavascript("window.onNotifyPermission&&window.onNotifyPermission(" + (results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED) + ")", null);
    }

    @Override
    protected void onActivityResult(int code, int result, Intent data) {
        if (code == 9 && fileCallback != null) {
            fileCallback.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(result, data));
            fileCallback = null;
        }
    }

    @Override
    public void onBackPressed() {
        web.evaluateJavascript("(window.onAndroidBack&&window.onAndroidBack())?'1':'0'", v -> {
            if (!"\"1\"".equals(v)) MainActivity.super.onBackPressed();
        });
    }

    private void say(String text, String lang, float rate) {
        java.util.Locale loc = java.util.Locale.forLanguageTag(lang);
        if (tts.isLanguageAvailable(loc) >= android.speech.tts.TextToSpeech.LANG_AVAILABLE) tts.setLanguage(loc);
        tts.setSpeechRate(rate <= 0 ? 1f : rate);
        tts.speak(text, android.speech.tts.TextToSpeech.QUEUE_FLUSH, null, "bol");
    }

    @Override
    protected void onDestroy() { if (tts != null) tts.shutdown(); super.onDestroy(); }

    static String mime(String p) {
        p = p.toLowerCase();
        if (p.endsWith(".html")) return "text/html";
        if (p.endsWith(".js") || p.endsWith(".mjs")) return "text/javascript";
        if (p.endsWith(".css")) return "text/css";
        if (p.endsWith(".svg")) return "image/svg+xml";
        if (p.endsWith(".png")) return "image/png";
        if (p.endsWith(".jpg") || p.endsWith(".jpeg")) return "image/jpeg";
        if (p.endsWith(".json") || p.endsWith(".webmanifest")) return "application/json";
        if (p.endsWith(".woff2")) return "font/woff2";
        if (p.endsWith(".mp3")) return "audio/mpeg";
        return "application/octet-stream";
    }

    static void makeChannel(Context c) {
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        NotificationChannel ch = new NotificationChannel(CHANNEL, "Reminders", NotificationManager.IMPORTANCE_HIGH);
        ch.setDescription("Reminders you set in the app");
        nm.createNotificationChannel(ch);
    }

    static PendingIntent alarmIntent(Context c, int id, String title, String body) {
        Intent i = new Intent(c, ReminderReceiver.class);
        i.putExtra("id", id); i.putExtra("title", title); i.putExtra("body", body);
        return PendingIntent.getBroadcast(c, id, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    static void schedule(Context c, int id, long at, String title, String body) {
        AlarmManager am = c.getSystemService(AlarmManager.class);
        am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, alarmIntent(c, id, title, body));
    }

    class Bridge {
        @JavascriptInterface
        public void schedule(int id, double at, String title, String body) {
            long when = (long) at;
            SharedPreferences sp = getSharedPreferences("alarms", MODE_PRIVATE);
            try {
                JSONObject o = new JSONObject();
                o.put("at", when); o.put("title", title); o.put("body", body);
                sp.edit().putString(String.valueOf(id), o.toString()).apply();
            } catch (Exception ignored) { }
            if (when > System.currentTimeMillis()) MainActivity.schedule(MainActivity.this, id, when, title, body);
        }

        @JavascriptInterface
        public void cancel(int id) {
            getSharedPreferences("alarms", MODE_PRIVATE).edit().remove(String.valueOf(id)).apply();
            AlarmManager am = getSystemService(AlarmManager.class);
            am.cancel(alarmIntent(MainActivity.this, id, "", ""));
        }

        @JavascriptInterface
        public void cancelAll() {
            SharedPreferences sp = getSharedPreferences("alarms", MODE_PRIVATE);
            for (String k : sp.getAll().keySet()) cancel(Integer.parseInt(k));
        }

        @JavascriptInterface
        public boolean canNotify() {
            return Build.VERSION.SDK_INT < 33 || checkSelfPermission("android.permission.POST_NOTIFICATIONS") == PackageManager.PERMISSION_GRANTED;
        }

        @JavascriptInterface
        public void askNotify() {
            if (Build.VERSION.SDK_INT >= 33) runOnUiThread(() -> requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"}, 8));
        }

        @JavascriptInterface
        public void vibrate(int ms) {
            Vibrator v = getSystemService(Vibrator.class);
            if (v != null) v.vibrate(VibrationEffect.createOneShot(Math.max(10, ms), VibrationEffect.DEFAULT_AMPLITUDE));
        }

        @JavascriptInterface
        public void share(String text) {
            Intent i = new Intent(Intent.ACTION_SEND);
            i.setType("text/plain"); i.putExtra(Intent.EXTRA_TEXT, text);
            startActivity(Intent.createChooser(i, null));
        }

        @JavascriptInterface
        public void toast(String text) { runOnUiThread(() -> Toast.makeText(MainActivity.this, text, Toast.LENGTH_SHORT).show()); }

        /** Saves a text file to Downloads and offers to open it (e.g. a calendar .ics or a backup). */
        @JavascriptInterface
        public boolean saveFile(String name, String mime, String text) {
            if (Build.VERSION.SDK_INT < 29) return false;
            try {
                android.content.ContentValues v = new android.content.ContentValues();
                v.put(android.provider.MediaStore.Downloads.DISPLAY_NAME, name);
                v.put(android.provider.MediaStore.Downloads.MIME_TYPE, mime);
                Uri uri = getContentResolver().insert(android.provider.MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
                if (uri == null) return false;
                try (java.io.OutputStream o = getContentResolver().openOutputStream(uri)) { o.write(text.getBytes("UTF-8")); }
                Intent view = new Intent(Intent.ACTION_VIEW);
                view.setDataAndType(uri, mime);
                view.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                runOnUiThread(() -> { try { startActivity(view); } catch (Exception e) { Toast.makeText(MainActivity.this, "Saved to Downloads", Toast.LENGTH_LONG).show(); } });
                return true;
            } catch (Exception e) { return false; }
        }

        /** Speaks text aloud with the phone's own voice. lang is a BCP-47 tag like en-IN or hi-IN. */
        @JavascriptInterface
        public void speak(String text, String lang, float rate) {
            runOnUiThread(() -> {
                if (tts == null) {
                    tts = new android.speech.tts.TextToSpeech(MainActivity.this, st -> {
                        ttsReady = st == android.speech.tts.TextToSpeech.SUCCESS;
                        if (ttsReady) say(text, lang, rate);
                    });
                } else if (ttsReady) say(text, lang, rate);
            });
        }

        @JavascriptInterface
        public void stopSpeaking() { if (tts != null) tts.stop(); }

        @JavascriptInterface
        public boolean hasLang(String lang) {
            if (tts == null || !ttsReady) return true;
            int r = tts.isLanguageAvailable(java.util.Locale.forLanguageTag(lang));
            return r >= android.speech.tts.TextToSpeech.LANG_AVAILABLE;
        }

        @JavascriptInterface
        public String version() { return getString(R.string.version); }
    }

    /** Re-arms saved reminders after a reboot or app update. */
    public static class BootReceiver extends BroadcastReceiver {
        @Override
        public void onReceive(Context c, Intent intent) {
            SharedPreferences sp = c.getSharedPreferences("alarms", MODE_PRIVATE);
            Iterator<String> it = sp.getAll().keySet().iterator();
            long now = System.currentTimeMillis();
            while (it.hasNext()) {
                String k = it.next();
                try {
                    JSONObject o = new JSONObject(sp.getString(k, "{}"));
                    long at = o.getLong("at");
                    if (at > now) schedule(c, Integer.parseInt(k), at, o.getString("title"), o.getString("body"));
                } catch (Exception ignored) { }
            }
        }
    }

    /** Posts the notification when a reminder fires. */
    public static class ReminderReceiver extends BroadcastReceiver {
        @Override
        public void onReceive(Context c, Intent intent) {
            makeChannel(c);
            int id = intent.getIntExtra("id", 0);
            Intent open = new Intent(c, MainActivity.class);
            open.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            PendingIntent pi = PendingIntent.getActivity(c, id, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
            Notification n = new Notification.Builder(c, CHANNEL)
                    .setSmallIcon(R.drawable.ic_stat)
                    .setContentTitle(intent.getStringExtra("title"))
                    .setContentText(intent.getStringExtra("body"))
                    .setStyle(new Notification.BigTextStyle().bigText(intent.getStringExtra("body")))
                    .setContentIntent(pi)
                    .setAutoCancel(true)
                    .build();
            c.getSystemService(NotificationManager.class).notify(id, n);
            c.getSharedPreferences("alarms", MODE_PRIVATE).edit().remove(String.valueOf(id)).apply();
        }
    }
}
