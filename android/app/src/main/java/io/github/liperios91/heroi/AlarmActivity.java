package io.github.liperios91.heroi;

import android.app.Activity;
import android.app.KeyguardManager;
import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.ColorFilter;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.PixelFormat;
import android.graphics.drawable.Drawable;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.text.TextUtils;
import android.view.Gravity;
import android.view.HapticFeedbackConstants;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;

/**
 * Tela do alarme, por cima do bloqueio. Quem toca é o aviso (Reminders.show);
 * aqui ficam só os botões. Não recebe nada de fora: mostra o que está tocando.
 */
public class AlarmActivity extends Activity {
    private final Handler clock = new Handler(Looper.getMainLooper());
    private final Set<String> handled = new HashSet<>(); // respondidos aqui, enquanto o aviso ainda está saindo
    private OpeningView scene;
    private LinearLayout box;
    private TextView title;
    private Button yes;
    private Plan.Reminder now;
    private boolean unlocking; // esperando a senha depois de tocar em "Feito"

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        int accent = Plan.load(this).accent;
        float d = getResources().getDisplayMetrics().density;
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Art.INK);
        scene = new OpeningView(this);
        root.addView(scene, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setClipChildren(false);
        title = new TextView(this);
        title.setTypeface(Art.anton(this));
        title.setTextColor(Art.INK);
        title.setMaxLines(4);
        title.setEllipsize(TextUtils.TruncateAt.END);
        title.setBackground(new Slab(Color.WHITE));
        title.setPadding((int) (20 * d), (int) (14 * d), (int) (20 * d), (int) (16 * d));
        size(title, 27);
        box.addView(title, row(0, d));
        yes = button("", accent, Art.onAccent(accent), 24, 64, d);
        yes.setOnClickListener(v -> accept());
        box.addView(yes, row(14, d));
        LinearLayout pair = new LinearLayout(this);
        pair.setClipChildren(false);
        Button later = button("Adiar 15 min", Art.INK, Color.WHITE, 18, 56, d), stop = button("Parar", Art.INK, Color.WHITE, 18, 56, d);
        later.setOnClickListener(v -> finishOne(v, id -> Reminders.snooze(getApplicationContext(), id)));
        stop.setOnClickListener(v -> finishOne(v, id -> Reminders.hush(getApplicationContext(), id)));
        pair.addView(later, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 3));
        LinearLayout.LayoutParams right = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 2);
        right.leftMargin = (int) (10 * d);
        pair.addView(stop, right);
        box.addView(pair, row(10, d));
        FrameLayout.LayoutParams p = new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM);
        int edge = (int) (20 * d);
        p.setMargins(edge, edge, edge, edge);
        root.addView(box, p);
        setContentView(root);
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            root.setOnApplyWindowInsetsListener((v, in) -> {
                android.graphics.Insets i = in.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                p.setMargins(edge + i.left, edge, edge + i.right, edge + i.bottom);
                box.setLayoutParams(p);
                return WindowInsets.CONSUMED;
            });
        }
    }

    private static LinearLayout.LayoutParams row(int top, float d) {
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        p.topMargin = (int) (top * d);
        return p;
    }
    // Letra grande do celular aumenta o texto, mas sem empurrar os botões pra fora.
    private void size(TextView v, float dp) { v.setTextSize(android.util.TypedValue.COMPLEX_UNIT_DIP, dp * Math.min(1.3f, getResources().getConfiguration().fontScale)); }
    private Button button(String label, int back, int front, float dp, int height, float d) {
        Button b = new Button(this);
        b.setText(label);
        b.setAllCaps(false);
        b.setStateListAnimator(null);
        b.setTypeface(Art.oswald(this));
        b.setTextColor(front);
        b.setBackground(new Slab(back));
        b.setMinHeight((int) (height * d));
        b.setPadding((int) (12 * d), 0, (int) (12 * d), 0);
        size(b, dp);
        return b;
    }

    @Override protected void onResume() { super.onResume(); tick(); }
    @Override protected void onPause() { super.onPause(); clock.removeCallbacksAndMessages(null); }
    @Override protected void onDestroy() { scene.stop(); super.onDestroy(); }

    /** Respondido por outro caminho (aviso, app, 10 minutos): a tela sai sozinha. */
    private void tick() {
        clock.removeCallbacksAndMessages(null);
        if (unlocking) return;
        List<Plan.Reminder> list = Reminders.ringing(this);
        now = null;
        for (Plan.Reminder r : list) if (!handled.contains(r.id)) { now = r; break; }
        if (now == null) { finish(); return; }
        boolean dose = !now.dose.isEmpty(), hide = dose && locked() && hidesPrivate();
        scene.label(new SimpleDateFormat("HH:mm", Locale.US).format(new Date()), dose ? "Hora do remédio" : "Está na hora");
        title.setText(hide ? "Você tem um lembrete de saúde." : now.title);
        yes.setText(dose ? "Tomei" : "Feito");
        yes.setVisibility(dose || now.done ? View.VISIBLE : View.GONE);
        clock.postDelayed(this::tick, 1000);
    }

    private boolean locked() { return ((KeyguardManager) getSystemService(Context.KEYGUARD_SERVICE)).isKeyguardLocked(); }
    /** Mesma escolha que vale pros avisos na tela bloqueada. Sem conseguir ler, esconde. */
    private boolean hidesPrivate() {
        try { return Settings.Secure.getInt(getContentResolver(), "lock_screen_allow_private_notifications", 0) == 0; } catch (RuntimeException e) { return true; }
    }

    private interface Act { void run(String id); }
    private void finishOne(View v, Act act) {
        if (now == null) return;
        String id = now.id;
        v.performHapticFeedback(HapticFeedbackConstants.VIRTUAL_KEY);
        handled.add(id);
        new Thread(() -> act.run(id), "heroi-alarme").start();
        tick();
    }

    /** "Feito" cala na hora e abre o app, que é quem marca. Bloqueado, o Android pede a senha antes. */
    private void accept() {
        if (now == null) return;
        Plan.Reminder r = now;
        Runnable go = () -> { startActivity(Reminders.answer(this, r, r.dose.isEmpty() ? "done" : "taken")); finish(); }; // o app tira o aviso
        if (!locked()) { go.run(); return; }
        unlocking = true;
        finishOne(yes, id -> Reminders.hush(getApplicationContext(), id));
        ((KeyguardManager) getSystemService(Context.KEYGUARD_SERVICE)).requestDismissKeyguard(this, new KeyguardManager.KeyguardDismissCallback() {
            @Override public void onDismissSucceeded() { go.run(); }
            @Override public void onDismissCancelled() { unlocking = false; tick(); } // desistiu da senha: o aviso calado fica lá
            @Override public void onDismissError() { unlocking = false; tick(); }
        });
    }

    /** Placa torta, como as do app. */
    private static final class Slab extends Drawable {
        private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Path path = new Path();
        private final int color;
        Slab(int color) { this.color = color; }
        @Override public void draw(Canvas c) {
            float l = getBounds().left, t = getBounds().top, r = getBounds().right, b = getBounds().bottom, k = Math.min(b - t, r - l) * 0.08f;
            path.rewind();
            path.moveTo(l + k, t + k * 0.6f); path.lineTo(r, t); path.lineTo(r - k * 1.2f, b - k * 0.4f); path.lineTo(l, b); path.close();
            // Contorno separa a placa do desenho, que usa as mesmas cores.
            paint.setStyle(Paint.Style.STROKE); paint.setStrokeJoin(Paint.Join.MITER); paint.setStrokeWidth(k * (color == Art.INK ? 0.9f : 1.8f)); paint.setColor(color == Art.INK ? Color.WHITE : Art.INK);
            c.drawPath(path, paint);
            paint.setStyle(Paint.Style.FILL); paint.setColor(color);
            c.drawPath(path, paint);
        }
        @Override public void setAlpha(int a) { paint.setAlpha(a); invalidateSelf(); }
        @Override public void setColorFilter(ColorFilter f) { paint.setColorFilter(f); }
        @SuppressWarnings("deprecation") @Override public int getOpacity() { return PixelFormat.TRANSLUCENT; }
    }
}
