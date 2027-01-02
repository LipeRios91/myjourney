package io.github.liperios91.heroi;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.WallpaperInfo;
import android.app.WallpaperManager;
import android.appwidget.AppWidgetManager;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ComponentName;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.PowerManager;
import android.provider.MediaStore;
import android.provider.Settings;
import android.view.Gravity;
import android.view.HapticFeedbackConstants;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import androidx.core.content.FileProvider;
import androidx.webkit.JavaScriptReplyProxy;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.File;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;

/**
 * Casca do app web. As telas e os dados são os do site publicado; aqui ficam só
 * as portas pro Android, e cada uma é uma mensagem com nome fixo (onMessage).
 * O site não consegue pedir nada além do que está nessa lista.
 */
public class MainActivity extends Activity {
    static final String EXTRA_GO = "go", EXTRA_DOSE = "dose", EXTRA_ITEM = "item", EXTRA_ACT = "act", EXTRA_TOKEN = "token";
    private static final List<String> PLACES = Arrays.asList("missoes", "nova-tarefa", "refeicao");
    private static final List<String> ACTS = Arrays.asList("open", "taken", "snooze"), ITEM_ACTS = Arrays.asList("open", "done");
    private static final int REQ_FILE = 1, REQ_SAVE = 2, REQ_NOTIFY = 3;
    private static final int SKIN = 0xFF07070B; // fundo do app web

    private FrameLayout root;
    private WebView web;
    private OpeningView opening;
    private LinearLayout offline;
    private android.view.View bar;
    private JavaScriptReplyProxy page;
    private String pendingHash;
    private boolean loadFailed, waitingBack;
    private ValueCallback<Uri[]> fileCallback;
    private File photo;
    private String saveText;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        root = new FrameLayout(this);
        root.setBackgroundColor(SKIN);
        setContentView(root);
        bar = new android.view.View(this); // a barra de status continua a placa de cor do cabeçalho
        root.addView(bar, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0));
        insets();
        paintBar();
        readIntent(getIntent());
        createWeb();
        if (oldWebView() && !Plan.prefs(this).getBoolean("navegador-antigo", false)) {
            notice("FALTA UMA ATUALIZAÇÃO", "O Herói usa o navegador do Android, e o deste celular está antigo. Atualize o Android System WebView na Play Store e abra de novo.", "Atualizar",
                    () -> tryOpen(new Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=com.google.android.webview")), new Intent(Intent.ACTION_VIEW, Uri.parse("https://play.google.com/store/apps/details?id=com.google.android.webview"))),
                    "Abrir mesmo assim", () -> { Plan.prefs(this).edit().putBoolean("navegador-antigo", true).apply(); web.loadUrl(BuildConfig.BASE_URL); hideOffline(); });
        } else {
            opening = new OpeningView(this);
            root.addView(opening, match());
            web.loadUrl(BuildConfig.BASE_URL);
        }
        new Thread(() -> Reminders.refresh(getApplicationContext()), "heroi-abertura-lembretes").start();
        HeroWidget.update(this);
    }

    private static FrameLayout.LayoutParams match() { return new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT); }

    /** A página fica fora da barra de status, da barra de gestos e do teclado; a abertura ocupa tudo. */
    private void insets() {
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            root.setOnApplyWindowInsetsListener((v, in) -> {
                android.graphics.Insets i = in.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                applyInsets(i.left, i.top, i.right, i.bottom);
                return WindowInsets.CONSUMED;
            });
        }
    }
    private void paintBar() {
        int accent = Plan.load(this).accent;
        bar.setBackgroundColor(accent);
        boolean dark = Art.onAccent(accent) == Art.INK;
        if (Build.VERSION.SDK_INT >= 30) {
            WindowInsetsController ic = getWindow().getInsetsController();
            if (ic != null) ic.setSystemBarsAppearance(dark && opening == null ? WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS : 0, WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS);
        } else getWindow().setStatusBarColor(accent);
    }
    private int[] edges = {0, 0, 0, 0};
    private void applyInsets(int l, int t, int r, int b) {
        edges = new int[]{l, t, r, b};
        bar.getLayoutParams().height = t;
        bar.requestLayout();
        for (android.view.View v : new android.view.View[]{web, offline}) {
            if (v == null) continue;
            FrameLayout.LayoutParams p = (FrameLayout.LayoutParams) v.getLayoutParams();
            p.setMargins(l, t, r, b);
            v.setLayoutParams(p);
        }
    }

    // ---------------------------------------------------------------
    // Página
    // ---------------------------------------------------------------
    @SuppressLint("SetJavaScriptEnabled") // só carrega o nosso site: ver shouldOverrideUrlLoading
    private void createWeb() {
        web = new WebView(this);
        web.setBackgroundColor(SKIN);
        web.setOverScrollMode(WebView.OVER_SCROLL_NEVER);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        s.setGeolocationEnabled(false);
        s.setSupportMultipleWindows(false); // link externo passa por shouldOverrideUrlLoading
        s.setMediaPlaybackRequiresUserGesture(true);
        s.setTextZoom(Math.round(100 * Math.min(1.2f, getResources().getConfiguration().fontScale)));
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG);
        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            WebViewCompat.addWebMessageListener(web, "HeroiNative", Collections.singleton(BuildConfig.SITE), (view, message, origin, mainFrame, reply) -> {
                if (!mainFrame || !isOurs(Uri.parse(String.valueOf(view.getUrl())))) return;
                page = reply;
                onMessage(message.getData());
                sendHash(); // atalho que chegou enquanto a página trocava
            });
        } else Toast.makeText(this, "Atualize o Android System WebView na Play Store pra usar lembretes e widget.", Toast.LENGTH_LONG).show();

        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                if (!r.isForMainFrame() || isOurs(r.getUrl())) return false;
                if ("https".equals(r.getUrl().getScheme())) browse(r.getUrl());
                return true; // qualquer outro endereço nunca abre aqui dentro
            }
            @Override public void onPageStarted(WebView v, String url, android.graphics.Bitmap icon) { loadFailed = false; page = null; }
            @Override public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) {
                if (r.isForMainFrame()) { loadFailed = true; showOffline(); }
            }
            @Override public void onPageFinished(WebView v, String url) {
                if (loadFailed) return;
                hideOffline();
                // Sem a ponte (WebView antigo), a abertura sai quando a página carrega.
                if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) endOpening();
                else v.postDelayed(MainActivity.this::endOpening, 12000); // nunca prende a pessoa na abertura
            }
            @Override public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) { recreate(); return true; } // o Android matou a página por memória
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams params) { return chooseFile(cb, params); }
        });
        FrameLayout.LayoutParams p = match();
        p.setMargins(edges[0], edges[1], edges[2], edges[3]);
        root.addView(web, 0, p);
    }

    /** O visual do app usa recursos do Chrome 111 (2023) em diante. */
    private boolean oldWebView() {
        android.content.pm.PackageInfo p = WebViewCompat.getCurrentWebViewPackage(this);
        if (p == null || p.versionName == null) return false;
        try { return Integer.parseInt(p.versionName.split("\\.")[0]) < 111; } catch (NumberFormatException e) { return false; }
    }

    private static boolean isOurs(Uri u) {
        Uri base = Uri.parse(BuildConfig.BASE_URL);
        return base.getScheme().equals(u.getScheme()) && base.getAuthority().equals(u.getAuthority()) && u.getPath() != null && u.getPath().startsWith(base.getPath());
    }

    private void browse(Uri u) {
        try { startActivity(new Intent(Intent.ACTION_VIEW, u).addCategory(Intent.CATEGORY_BROWSABLE)); }
        catch (ActivityNotFoundException e) { Toast.makeText(this, "Nenhum navegador encontrado.", Toast.LENGTH_SHORT).show(); }
    }

    private void endOpening() {
        if (opening == null) return;
        OpeningView o = opening;
        o.leave(pendingWasUsed, () -> { root.removeView(o); if (opening == o) opening = null; paintBar(); });
    }
    private boolean pendingWasUsed; // veio de um atalho ou lembrete: tem pressa

    private void showOffline() {
        if (opening != null) { OpeningView o = opening; opening = null; o.leave(true, () -> root.removeView(o)); }
        notice("SEM CONEXÃO", "A primeira abertura precisa de internet. Depois disso o app funciona offline. Seus registros não se perdem.",
                "Tentar de novo", () -> web.loadUrl(BuildConfig.BASE_URL), null, null);
    }

    /** Tela própria pra quando a página não pode aparecer. */
    private void notice(String heading, String body, String button, Runnable act, String second, Runnable act2) {
        web.setVisibility(WebView.INVISIBLE);
        if (offline != null) return;
        float d = getResources().getDisplayMetrics().density;
        offline = new LinearLayout(this);
        offline.setOrientation(LinearLayout.VERTICAL);
        offline.setGravity(Gravity.CENTER);
        offline.setPadding((int) (32 * d), 0, (int) (32 * d), 0);
        offline.setBackgroundColor(SKIN);
        TextView title = new TextView(this);
        title.setText(heading);
        title.setTypeface(Art.anton(this)); title.setTextSize(34); title.setTextColor(Color.WHITE); title.setRotation(-3); title.setGravity(Gravity.CENTER);
        TextView text = new TextView(this);
        text.setText(body);
        text.setTextSize(16); text.setTextColor(0xFFC9C6D6); text.setGravity(Gravity.CENTER); text.setPadding(0, (int) (16 * d), 0, (int) (24 * d));
        Button again = new Button(this);
        int accent = Plan.load(this).accent;
        again.setText(button); again.setAllCaps(false); again.setTypeface(Art.oswald(this)); again.setTextSize(18);
        again.setTextColor(Art.onAccent(accent)); again.setBackgroundColor(accent); again.setPadding((int) (28 * d), 0, (int) (28 * d), 0); again.setMinHeight((int) (52 * d));
        again.setOnClickListener(v -> act.run());
        offline.addView(title); offline.addView(text); offline.addView(again, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        if (second != null) {
            TextView other = new TextView(this);
            other.setText(second); other.setTypeface(Art.oswald(this)); other.setTextSize(16); other.setTextColor(Color.WHITE); other.setGravity(Gravity.CENTER); other.setMinHeight((int) (48 * d)); other.setPadding((int) (16 * d), 0, (int) (16 * d), 0);
            other.setOnClickListener(v -> act2.run());
            offline.addView(other);
        }
        FrameLayout.LayoutParams p = match();
        p.setMargins(edges[0], edges[1], edges[2], edges[3]);
        root.addView(offline, p);
    }
    private void hideOffline() {
        web.setVisibility(WebView.VISIBLE);
        if (offline != null) { root.removeView(offline); offline = null; }
    }

    // ---------------------------------------------------------------
    // Mensagens do app web
    // ---------------------------------------------------------------
    private void onMessage(String data) {
        JSONObject m;
        try { m = new JSONObject(data == null ? "" : data); } catch (JSONException e) { return; }
        switch (m.optString("type")) {
            case "hello": sendInfo(); sendHash(); endOpening(); break;
            case "plan": {
                String plan = m.optString("plan");
                new Thread(() -> { Reminders.onPlan(getApplicationContext(), plan); runOnUiThread(this::paintBar); }, "heroi-plano").start();
                break;
            }
            case "login": GoogleLogin.start(this, m.optString("clientId"), (token, error) -> send("login", "idToken", token, "error", error)); break;
            case "logout": GoogleLogin.forget(this); break;
            case "notifications": askNotifications(); break;
            case "save": saveFile(m.optString("name"), m.optString("text")); break;
            case "open": openSystem(m.optString("what")); break;
            case "haptic": haptic(m.optString("kind")); break;
            case "back": if (waitingBack) { waitingBack = false; if (!m.optBoolean("handled")) moveTaskToBack(true); } break;
            default: break;
        }
    }

    private void send(String type, Object... pairs) {
        if (page == null) return;
        try {
            JSONObject o = new JSONObject().put("type", type);
            for (int i = 0; i < pairs.length; i += 2) if (pairs[i + 1] != null) o.put((String) pairs[i], pairs[i + 1]);
            page.postMessage(o.toString());
        } catch (JSONException | IllegalStateException e) { /* página trocou no meio: ela pede de novo ao abrir */ }
    }

    private void sendInfo() {
        WallpaperInfo wall = WallpaperManager.getInstance(this).getWallpaperInfo();
        PowerManager pm = (PowerManager) getSystemService(POWER_SERVICE);
        send("info", "version", BuildConfig.VERSION_NAME, "notifications", Reminders.allowed(this), "exact", Reminders.canBeExact(this),
                "alarm", true, "fullscreen", Reminders.canFillScreen(this),
                "battery", pm.isIgnoringBatteryOptimizations(getPackageName()), "widgets", HeroWidget.count(this),
                "wallpaper", wall != null && getPackageName().equals(wall.getPackageName()), "xiaomi", isXiaomi());
    }

    private static boolean isXiaomi() {
        String m = (Build.MANUFACTURER + " " + Build.BRAND).toLowerCase(java.util.Locale.ROOT);
        return m.contains("xiaomi") || m.contains("redmi") || m.contains("poco");
    }

    private void askNotifications() {
        if (Reminders.allowed(this)) { sendInfo(); return; }
        boolean asked = Plan.prefs(this).getBoolean("perguntou", false);
        if (Build.VERSION.SDK_INT >= 33 && (!asked || shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS))) {
            Plan.prefs(this).edit().putBoolean("perguntou", true).apply();
            requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, REQ_NOTIFY);
        } else openSystem("notifications"); // já negou: só dá pra ligar na tela do sistema
    }
    @Override public void onRequestPermissionsResult(int code, String[] p, int[] r) {
        super.onRequestPermissionsResult(code, p, r);
        if (code == REQ_NOTIFY) { new Thread(() -> Reminders.refresh(getApplicationContext())).start(); sendInfo(); }
    }

    private void openSystem(String what) {
        Uri me = Uri.fromParts("package", getPackageName(), null);
        Intent details = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, me);
        switch (what) {
            case "notifications": tryOpen(new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName()), details); break;
            case "alarms": if (Build.VERSION.SDK_INT >= 31) tryOpen(new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, me), details); break;
            case "fullscreen": if (Build.VERSION.SDK_INT >= 34) tryOpen(new Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, me), details); break;
            case "lockscreen": tryOpen(new Intent("miui.intent.action.APP_PERM_EDITOR").setClassName("com.miui.securitycenter", "com.miui.permcenter.permissions.PermissionsEditorActivity").putExtra("extra_pkgname", getPackageName()), details); break;
            case "battery": tryOpen(new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS), details); break;
            case "autostart": tryOpen(new Intent().setComponent(new ComponentName("com.miui.securitycenter", "com.miui.permcenter.autostart.AutoStartManagementActivity")), details); break;
            case "wallpaper": tryOpen(new Intent(WallpaperManager.ACTION_CHANGE_LIVE_WALLPAPER).putExtra(WallpaperManager.EXTRA_LIVE_WALLPAPER_COMPONENT, new ComponentName(this, HeroWallpaper.class)),
                    new Intent(WallpaperManager.ACTION_LIVE_WALLPAPER_CHOOSER)); break;
            case "widget": {
                AppWidgetManager m = AppWidgetManager.getInstance(this);
                if (!m.isRequestPinAppWidgetSupported() || !m.requestPinAppWidget(new ComponentName(this, HeroWidget.class), null, null))
                    Toast.makeText(this, "Segure um espaço vazio da tela inicial, toque em Widgets e procure Herói.", Toast.LENGTH_LONG).show();
                break;
            }
            default: break;
        }
    }
    private void tryOpen(Intent... options) {
        for (Intent i : options) try { startActivity(i); return; } catch (ActivityNotFoundException | SecurityException e) { /* tenta a próxima */ }
        Toast.makeText(this, "Este celular não abriu essa tela.", Toast.LENGTH_LONG).show();
    }

    private void haptic(String kind) {
        int c = "big".equals(kind) ? HapticFeedbackConstants.LONG_PRESS : Build.VERSION.SDK_INT >= 30 ? HapticFeedbackConstants.CONFIRM : HapticFeedbackConstants.VIRTUAL_KEY;
        web.performHapticFeedback(c);
        if ("big".equals(kind)) web.postDelayed(() -> web.performHapticFeedback(c), 140);
    }

    // ---------------------------------------------------------------
    // Atalhos, widget e lembretes
    // ---------------------------------------------------------------
    @Override protected void onNewIntent(Intent i) { super.onNewIntent(i); setIntent(i); readIntent(i); sendHash(); }

    private void readIntent(Intent i) {
        if (i == null || (i.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return;
        String go = i.getStringExtra(EXTRA_GO), dose = i.getStringExtra(EXTRA_DOSE), item = i.getStringExtra(EXTRA_ITEM), act = i.getStringExtra(EXTRA_ACT);
        String id = dose != null ? dose : item;
        if (go != null && PLACES.contains(go)) pendingHash = "#ir=" + go;
        else if (id != null && (dose != null ? ACTS.contains(act) : ITEM_ACTS.contains(act)) && Reminders.tokenOk(this, i.getStringExtra(EXTRA_TOKEN))) {
            pendingHash = (dose != null ? "#dose=" : "#item=") + Uri.encode(id) + "&act=" + act;
            new Thread(() -> Reminders.answered(getApplicationContext(), id), "heroi-resposta").start(); // botões não fecham o aviso sozinhos, e o alarme só para aqui
        }
        i.removeExtra(EXTRA_GO); i.removeExtra(EXTRA_DOSE); i.removeExtra(EXTRA_ITEM);
        if (pendingHash != null) pendingWasUsed = true;
    }
    private void sendHash() {
        if (pendingHash == null || page == null) return;
        send("go", "hash", pendingHash);
        pendingHash = null;
    }

    @Override protected void onResume() { super.onResume(); web.onResume(); sendInfo(); }
    @Override protected void onPause() { super.onPause(); web.onPause(); }

    // ---------------------------------------------------------------
    // Arquivos: escolher (backup, laudo, foto) e salvar (backup)
    // ---------------------------------------------------------------
    private boolean chooseFile(ValueCallback<Uri[]> cb, WebChromeClient.FileChooserParams params) {
        if (fileCallback != null) fileCallback.onReceiveValue(null);
        fileCallback = cb;
        boolean image = false;
        for (String t : params.getAcceptTypes()) if (t.startsWith("image")) image = true;
        Intent camera = image ? cameraIntent() : null;
        Intent pick = params.createIntent();
        if (params.getMode() == WebChromeClient.FileChooserParams.MODE_OPEN_MULTIPLE) pick.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
        Intent ask = pick;
        if (camera != null) ask = params.isCaptureEnabled() ? camera : Intent.createChooser(pick, "Escolher").putExtra(Intent.EXTRA_INITIAL_INTENTS, new Intent[]{camera});
        try { startActivityForResult(ask, REQ_FILE); }
        catch (ActivityNotFoundException e) {
            try { startActivityForResult(pick, REQ_FILE); }
            catch (ActivityNotFoundException e2) { fileCallback = null; return false; }
        }
        return true;
    }

    private Intent cameraIntent() {
        File dir = new File(getCacheDir(), "camera");
        File[] old = dir.listFiles();
        if (old != null) for (File f : old) f.delete(); // foto não fica guardada no aparelho
        dir.mkdirs();
        photo = new File(dir, "foto-" + System.currentTimeMillis() + ".jpg");
        Uri out = FileProvider.getUriForFile(this, getPackageName() + ".arquivos", photo);
        Intent i = new Intent(MediaStore.ACTION_IMAGE_CAPTURE).putExtra(MediaStore.EXTRA_OUTPUT, out);
        i.setClipData(ClipData.newRawUri("", out));
        return i.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
    }

    private void saveFile(String name, String text) {
        if (!name.matches("[\\w.-]{1,80}\\.json") || text.isEmpty()) { send("saved", "ok", false); return; }
        saveText = text;
        try { startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("application/json").putExtra(Intent.EXTRA_TITLE, name), REQ_SAVE); }
        catch (ActivityNotFoundException e) { saveText = null; send("saved", "ok", false); }
    }

    @Override protected void onActivityResult(int code, int result, Intent data) {
        super.onActivityResult(code, result, data);
        if (code == REQ_FILE && fileCallback != null) {
            List<Uri> out = new ArrayList<>();
            if (result == RESULT_OK) {
                ClipData clip = data == null ? null : data.getClipData();
                if (clip != null) for (int i = 0; i < clip.getItemCount(); i++) { if (clip.getItemAt(i).getUri() != null) out.add(clip.getItemAt(i).getUri()); }
                else if (data != null && data.getData() != null) out.add(data.getData());
                else if (photo != null && photo.length() > 0) out.add(FileProvider.getUriForFile(this, getPackageName() + ".arquivos", photo));
            }
            fileCallback.onReceiveValue(out.isEmpty() ? null : out.toArray(new Uri[0]));
            fileCallback = null;
        }
        if (code == REQ_SAVE) {
            String text = saveText;
            saveText = null;
            if (result != RESULT_OK || data == null || data.getData() == null) { send("saved", "ok", false, "cancelled", true); return; }
            boolean ok = false;
            if (text != null) try (OutputStream o = getContentResolver().openOutputStream(data.getData(), "wt")) {
                if (o != null) { o.write(text.getBytes(StandardCharsets.UTF_8)); ok = true; }
            } catch (IOException | SecurityException e) { /* avisa abaixo */ }
            send("saved", "ok", ok);
        }
    }

    // ---------------------------------------------------------------
    // Voltar: a página desfaz uma camada por vez; na Home, o app vai pro fundo
    // ---------------------------------------------------------------
    @SuppressWarnings("deprecation")
    @Override public void onBackPressed() {
        if (offline != null || page == null || waitingBack) { waitingBack = false; moveTaskToBack(true); return; }
        waitingBack = true;
        send("back");
        web.postDelayed(() -> { if (waitingBack) { waitingBack = false; moveTaskToBack(true); } }, 900); // página travada não prende a pessoa
    }

    @Override protected void onDestroy() {
        if (fileCallback != null) fileCallback.onReceiveValue(null);
        if (opening != null) opening.stop();
        root.removeAllViews();
        web.destroy();
        super.onDestroy();
    }
}
