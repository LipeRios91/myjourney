package io.github.liperios91.heroi;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RectF;
import android.os.Bundle;
import android.os.Handler;
import android.os.HandlerThread;
import android.text.TextPaint;
import android.text.TextUtils;
import android.widget.RemoteViews;

import java.util.List;

/**
 * Widget-pôster: o personagem reage ao dia e, ao lado, o que falta fazer.
 * Desenhado inteiro numa imagem, porque widget do Android não aceita formas
 * inclinadas nem fontes próprias. Tocar abre Missões; o "+" cria tarefa.
 */
public class HeroWidget extends AppWidgetProvider {
    private static Handler worker;

    @Override public void onUpdate(Context c, AppWidgetManager m, int[] ids) { update(c); }
    @Override public void onAppWidgetOptionsChanged(Context c, AppWidgetManager m, int id, Bundle o) { update(c); }

    static int count(Context c) { return AppWidgetManager.getInstance(c).getAppWidgetIds(new ComponentName(c, HeroWidget.class)).length; }

    static synchronized void update(Context context) {
        Context c = context.getApplicationContext();
        if (count(c) == 0) return;
        if (worker == null) { HandlerThread t = new HandlerThread("heroi-widget"); t.start(); worker = new Handler(t.getLooper()); }
        worker.removeCallbacksAndMessages(null);
        worker.post(() -> draw(c));
    }

    /** Chamado de uma thread de trabalho: só volta com o widget já desenhado. */
    static void drawNow(Context c) { if (count(c) > 0) draw(c); }

    private static synchronized void draw(Context c) {
        AppWidgetManager m = AppWidgetManager.getInstance(c);
        float density = c.getResources().getDisplayMetrics().density;
        for (int id : m.getAppWidgetIds(new ComponentName(c, HeroWidget.class))) {
            Bundle o = m.getAppWidgetOptions(id);
            // Em pé, o widget tem a largura mínima e a altura máxima informadas.
            int w = clamp(o.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 320), 140, 620), h = clamp(o.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 160), 60, 520);
            float s = Math.min(density, 1000f / Math.max(w, h)); // o Android recusa imagens enormes em widget
            Bitmap b = render(c, Plan.load(c), w, h, s);
            RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget);
            v.setImageViewBitmap(R.id.poster, b);
            v.setContentDescription(R.id.poster, describe(Plan.load(c)));
            v.setOnClickPendingIntent(R.id.poster, Reminders.open(c, "missoes"));
            v.setOnClickPendingIntent(R.id.add, Reminders.open(c, "nova-tarefa"));
            m.updateAppWidget(id, v);
        }
    }

    private static int clamp(int v, int lo, int hi) { return Math.max(lo, Math.min(hi, v)); }

    private static String describe(Plan p) {
        Plan.Day d = p.today();
        return d == null ? "Herói. Toque pra abrir." : d.title + ". " + d.body.replace('\n', ',');
    }

    static String headline(Plan.Day d) {
        if (d == null) return "ABRA O HERÓI";
        if (d.left > 0) return d.left == 1 ? "FALTA 1" : "FALTAM " + d.left;
        return d.done > 0 ? "DIA COMPLETO!" : "DIA LIVRE";
    }

    private static Bitmap figure(Context c, Plan p, Plan.Day d) {
        if (d != null && d.left == 0 && d.done == 0) return Art.pose(c, "descanso", p.accent);
        int h = Plan.hour();
        if (d != null && d.left > 0 && h >= 15 && h < 20) return Art.pose(c, "relogio", p.accent);
        Plan.Mood m = d == null ? Plan.Mood.DIA : p.mood();
        // Recorte do busto do primeiro quadro bom de cada cena do papel de parede.
        String frame = m == Plan.Mood.VITORIA ? "vitoria/20" : m == Plan.Mood.NOITE ? "noite/10" : "dia/00";
        Bitmap full = Art.load(c.getAssets(), "cena/" + frame + ".webp", null);
        if (full == null) return null;
        int top = m == Plan.Mood.VITORIA ? 90 : m == Plan.Mood.NOITE ? 40 : 130, height = m == Plan.Mood.VITORIA ? 1060 : 860;
        Bitmap out = Bitmap.createBitmap(864, height, Bitmap.Config.ARGB_8888);
        Paint paint = new Paint(Paint.FILTER_BITMAP_FLAG);
        paint.setColorFilter(Art.inkFilter(p.accent));
        new Canvas(out).drawBitmap(full, 0, -top, paint);
        return out;
    }

    /** w e h em dp; s = pixels por dp. */
    static Bitmap render(Context c, Plan plan, int w, int h, float s) {
        Bitmap out = Bitmap.createBitmap(Math.max(1, Math.round(w * s)), Math.max(1, Math.round(h * s)), Bitmap.Config.ARGB_8888);
        Canvas k = new Canvas(out);
        k.scale(s, s);
        Plan.Day d = plan.today();
        boolean done = d != null && d.left == 0 && d.done > 0;
        int accent = plan.accent, onAccent = Art.onAccent(accent);
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        float skew = Math.min(16, h * 0.10f);

        // Três placas tortas: cor, fio branco, tinta.
        Path back = shape(1, 6, w - 1, h - 1, skew, -3), line = shape(3, 2, w - 3, h - 4, skew, 0), card = shape(5.5f, 4.5f, w - 5.5f, h - 6.5f, skew, 0);
        p.setColor(accent); k.drawPath(back, p);
        p.setColor(Color.WHITE); k.drawPath(line, p);
        p.setColor(done ? accent : Art.INK); k.drawPath(card, p);

        float art = Math.min(w * 0.44f, h * 1.02f); // coluna do personagem
        k.save();
        k.clipPath(card);
        int shade = done ? Art.mix(accent, Color.BLACK, 0.42f) : accent;
        if (done) for (int i = 0; i < 16; i++) { // raios da vitória
            double a = Math.PI * 2 * i / 16, b = a + 0.19;
            p.setColor(shade); k.drawPath(poly(art / 2, h * 0.6f, art / 2 + (float) Math.cos(a) * w * 2, h * 0.6f + (float) Math.sin(a) * w * 2, art / 2 + (float) Math.cos(b) * w * 2, h * 0.6f + (float) Math.sin(b) * w * 2), p);
        } else {
            p.setColor(shade); k.drawPath(poly(0, h * 0.30f, art * 1.02f, h * 0.06f, art * 0.86f, h * 0.98f, 0, h * 1.02f), p);
        }
        Bitmap fig = figure(c, plan, d);
        if (fig != null) {
            float ratio = fig.getHeight() / (float) fig.getWidth(), fw = Math.max(art * 1.12f, h * 0.98f / ratio), fh = fw * ratio;
            if (fh > h * 1.5f) { fh = h * 1.5f; fw = fh / ratio; }
            float top = Math.max(h * 0.05f, h - fh);
            p.setFilterBitmap(true);
            // Corte torto: capa e braço não invadem a lista nem terminam em linha reta.
            k.save();
            if (!done) k.clipPath(poly(0, 0, art * 1.06f, 0, art * 0.94f, h, 0, h));
            k.drawBitmap(fig, null, new RectF(art / 2 - fw / 2, top, art / 2 + fw / 2, top + fh), p);
            k.restore();
            fig.recycle();
            if (!done) { p.setColor(Color.WHITE); k.drawPath(poly(art * 1.055f, 0, art * 1.055f + 2.6f, 0, art * 0.94f + 1.2f, h, art * 0.94f, h), p); }
        }
        // Texto sobre tinta: no dia completo a placa é da cor, então ele ganha a própria.
        float x = art + 13, right = w - 14;
        if (done) { p.setColor(Art.INK); k.drawPath(poly(x - 12, h * 0.16f, w, h * 0.05f, w, h * 0.98f, x - 20, h * 0.92f), p); }
        k.restore();

        TextPaint t = new TextPaint(Paint.ANTI_ALIAS_FLAG);
        t.setTypeface(Art.anton(c));
        String head = headline(d);
        float plus = h >= 96 ? 44 : 0, size = Math.min(h * 0.30f, 38), y;
        t.setTextSize(size);
        float room = right - x - plus;
        if (t.measureText(head) > room) t.setTextSize(Math.max(13, size * room / t.measureText(head)));
        y = Math.max(h * 0.13f, 14) + t.getTextSize();
        k.save();
        k.rotate(-3, x, y);
        t.setColor(accent); k.drawText(head, x + 1.8f, y + 1.8f, t);
        t.setColor(Color.WHITE); k.drawText(head, x, y, t);
        k.restore();

        t.setTypeface(Art.oswald(c));
        boolean foot = h >= 130 && !plan.heroTitle.isEmpty();
        float lineH = 21, bottom = h - (foot ? 34 : 14);
        int lines = (int) ((bottom - y - 8) / lineH);
        y += 8;
        if (d == null) y = text(k, t, "Os próximos dias aparecem aqui.", x, y + lineH - 5, right - x, 0xFFC9C6D6, 14);
        else if (d.left == 0) text(k, t, d.done > 0 ? "Descanse, herói." : "Nada marcado pra hoje.", x, y + lineH - 5, right - x, 0xFFC9C6D6, 14);
        else {
            List<Plan.Item> items = d.items;
            int show = Math.min(lines, items.size());
            if (d.left > show && show > 1) show--; // última linha vira "e mais N"
            for (int i = 0; i < show; i++) {
                Plan.Item it = items.get(i);
                float at = x;
                y += lineH;
                if (!it.time.isEmpty()) {
                    t.setTextSize(13);
                    float tw = t.measureText(it.time) + 9;
                    p.setColor(i == 0 ? Color.WHITE : accent);
                    k.drawPath(poly(at, y - 14, at + tw + 2, y - 15.5f, at + tw - 1, y + 2.5f, at - 1.5f, y + 3.5f), p);
                    t.setColor(i == 0 ? Art.INK : onAccent);
                    k.drawText(it.time, at + 4.5f, y - 1, t);
                    at += tw + 7;
                } else {
                    p.setColor(accent);
                    k.drawPath(poly(at + 1, y - 10, at + 8, y - 11.5f, at + 7, y - 3, at, y - 2), p);
                    at += 14;
                }
                text(k, t, it.text, at, y, right - at, Color.WHITE, 15);
            }
            if (d.left > show && show > 0) text(k, t, "e mais " + (d.left - show), x, y + lineH, right - x, 0xFFC9C6D6, 13);
        }
        if (foot) {
            String f = plan.heroTitle.toUpperCase(java.util.Locale.ROOT) + (plan.streak > 1 ? "  ·  " + plan.streak + " dias seguidos" : "");
            text(k, t, f, x, h - 17, right - x, 0xFFC9C6D6, 12.5f);
        }
        if (plus > 0) { // botão de nova tarefa; a área de toque fica no layout
            float cx = w - 30, cy = 30;
            p.setColor(Color.WHITE); k.drawPath(poly(cx - 17, cy - 13, cx + 18, cy - 17, cx + 15, cy + 15, cx - 15, cy + 17), p);
            p.setColor(accent); k.drawPath(poly(cx - 14.5f, cy - 10.5f, cx + 15, cy - 14, cx + 12.5f, cy + 12.5f, cx - 12.5f, cy + 14), p);
            p.setColor(onAccent);
            k.drawRect(cx - 8, cy - 1.7f, cx + 8, cy + 1.7f, p);
            k.drawRect(cx - 1.7f, cy - 8, cx + 1.7f, cy + 8, p);
        }
        return out;
    }

    private static float text(Canvas k, TextPaint t, String s, float x, float y, float room, int color, float size) {
        t.setTextSize(size);
        t.setColor(color);
        k.drawText(TextUtils.ellipsize(s, t, Math.max(0, room), TextUtils.TruncateAt.END).toString(), x, y, t);
        return y;
    }

    private static Path shape(float l, float t, float r, float b, float skew, float extra) {
        return poly(l + skew * 0.3f, t + skew * 0.5f + extra, r - skew * 0.2f, t, r, b - skew * 0.55f, l + skew * 0.6f + extra, b);
    }

    private static Path poly(float... p) {
        Path path = new Path();
        path.moveTo(p[0], p[1]);
        for (int i = 2; i < p.length; i += 2) path.lineTo(p[i], p[i + 1]);
        path.close();
        return path;
    }
}
