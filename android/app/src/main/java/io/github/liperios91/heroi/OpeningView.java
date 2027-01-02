package io.github.liperios91.heroi;

import android.animation.ValueAnimator;
import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Path;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.SystemClock;
import android.text.TextPaint;
import android.view.View;
import android.view.animation.AccelerateInterpolator;
import android.view.animation.DecelerateInterpolator;

/**
 * Abertura: a mesma cena do papel de parede em tela cheia enquanto o app
 * carrega. Pronto, a tela é cortada ao meio e as duas metades saem.
 */
final class OpeningView extends View {
    private static final long MIN_MS = 1100; // tempo de ver a cena, sem atrasar quem tem pressa
    private final Scene scene;
    private final HandlerThread thread = new HandlerThread("heroi-abertura");
    private final Handler worker;
    private final Plan plan;
    private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final TextPaint text = new TextPaint(Paint.ANTI_ALIAS_FLAG);
    private final Path half = new Path();
    private final long born = SystemClock.uptimeMillis();
    private final boolean still = !ValueAnimator.areAnimatorsEnabled();
    private volatile boolean drawn, leaving, shown;
    private float in, cut;
    private String big, small; // textos da tela do alarme, no lugar do título e do dia

    OpeningView(Context c) {
        super(c);
        setContentDescription("Abrindo o Herói");
        plan = Plan.load(c);
        scene = new Scene(c);
        scene.set(plan.mood(), plan.accent);
        thread.start();
        worker = new Handler(thread.getLooper());
        worker.post(this::loop); // o primeiro quadro já sai pronto
        if (still) in = 1;
        else {
            ValueAnimator a = ValueAnimator.ofFloat(0, 1).setDuration(420);
            a.setInterpolator(new DecelerateInterpolator(2.2f));
            a.addUpdateListener(v -> { in = (float) v.getAnimatedValue(); invalidate(); });
            a.start();
        }
    }

    void label(String big, String small) { this.big = big; this.small = small; invalidate(); }

    // Só trabalha à vista. O Android pode recriar o app em segundo plano (trocar o
    // papel de parede faz isso), e sem esta trava a cena giraria escondida.
    @Override protected void onWindowVisibilityChanged(int v) {
        super.onWindowVisibilityChanged(v);
        shown = v == VISIBLE;
        worker.removeCallbacksAndMessages(null);
        if (shown) worker.post(this::loop);
    }
    @Override protected void onDetachedFromWindow() { super.onDetachedFromWindow(); stop(); }
    void stop() {
        shown = false;
        worker.removeCallbacksAndMessages(null);
        thread.quitSafely();
    }

    private void loop() {
        if (!shown && drawn) return;
        long start = SystemClock.uptimeMillis();
        scene.step();
        drawn = true;
        postInvalidate();
        if (!still && shown) worker.postDelayed(this::loop, Math.max(8, Scene.FRAME_MS - (SystemClock.uptimeMillis() - start)));
    }

    /** O app está pronto. `done` roda quando a abertura já saiu da frente. */
    void leave(boolean hurry, Runnable done) {
        if (leaving) return;
        leaving = true;
        long wait = hurry || still ? 0 : Math.max(0, MIN_MS - (SystemClock.uptimeMillis() - born));
        postDelayed(() -> {
            if (still) { finish(done); return; }
            ValueAnimator a = ValueAnimator.ofFloat(0, 1).setDuration(360);
            a.setInterpolator(new AccelerateInterpolator(1.4f));
            a.addUpdateListener(v -> { cut = (float) v.getAnimatedValue(); invalidate(); if (cut >= 1) finish(done); });
            a.start();
        }, wait);
    }

    private void finish(Runnable done) {
        stop();
        done.run();
    }

    @Override protected void onDraw(Canvas c) {
        int w = getWidth(), h = getHeight();
        if (!drawn) { c.drawColor(Art.INK); return; }
        if (cut == 0) { content(c, w, h); return; }
        // Corte na diagonal: metade sobe, metade desce, com um fio branco na lâmina.
        for (int side = -1; side <= 1; side += 2) {
            half.rewind();
            half.moveTo(0, h * 0.62f); half.lineTo(w, h * 0.38f);
            half.lineTo(w, side < 0 ? -h : h * 2f); half.lineTo(0, side < 0 ? -h : h * 2f); half.close();
            c.save();
            c.translate(side * cut * w * 0.3f, side * cut * h * 0.78f);
            c.save();
            c.clipPath(half);
            content(c, w, h);
            c.restore();
            paint.setColor(Color.WHITE);
            paint.setStrokeWidth(w * 0.014f * (1 - cut) + 1);
            c.drawLine(0, h * 0.62f, w, h * 0.38f, paint);
            c.restore();
        }
    }

    private void content(Canvas c, int w, int h) {
        scene.draw(c, w, h, (1 - in) * 2.5f, 0);
        // Placas com o título e o dia, entrando pelos lados.
        float u = Math.min(w, h * 0.6f) / 100f, y = h * 0.16f;
        String title = big != null ? big : (plan.heroTitle.isEmpty() ? "Jornada do Herói" : plan.heroTitle).toUpperCase(java.util.Locale.ROOT);
        plate(c, title, -(1 - in) * w + u * 6, y, u * 12, Color.WHITE, Art.INK, true, w - u * 12);
        Plan.Day d = plan.today();
        String sub = small != null ? small : d == null ? "Suba de nível. Todo dia." : d.left > 0 ? "Hoje: " + d.left + (d.left == 1 ? " missão ou tarefa" : " missões e tarefas") : d.done > 0 ? "Dia completo!" : "Suba de nível. Todo dia.";
        plate(c, sub, (1 - in) * w + u * 9, y + u * 10.5f, u * 5, Art.INK, Color.WHITE, false, w - u * 18);
    }

    private void plate(Canvas c, String s, float x, float y, float size, int back, int front, boolean big, float room) {
        text.setTypeface(big ? Art.anton(getContext()) : Art.oswald(getContext()));
        text.setTextSize(size);
        float tw = text.measureText(s);
        if (tw > room) { text.setTextSize(size * room / tw); tw = room; }
        float pad = size * 0.35f, top = y - size * 1.08f, bottom = y + size * 0.28f;
        c.save();
        c.rotate(-4, x, y);
        half.rewind();
        half.moveTo(x - pad, top + size * 0.1f); half.lineTo(x + tw + pad * 1.5f, top); half.lineTo(x + tw + pad, bottom - size * 0.08f); half.lineTo(x - pad * 1.4f, bottom); half.close();
        if (big) { c.save(); c.translate(size * 0.1f, size * 0.12f); paint.setColor(plan.accent == back ? Art.INK : plan.accent); c.drawPath(half, paint); c.restore(); }
        paint.setColor(back);
        c.drawPath(half, paint);
        text.setColor(front);
        c.drawText(s, x, y, text);
        c.restore();
    }
}
