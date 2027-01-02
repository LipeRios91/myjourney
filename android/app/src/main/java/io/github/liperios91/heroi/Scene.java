package io.github.liperios91.heroi;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.BitmapShader;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.LinearGradient;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RectF;
import android.graphics.Shader;

/**
 * A cena animada do personagem, usada no papel de parede e na abertura. Três
 * versões: de dia (capa ao vento), à noite (sentado na beira de um prédio) e
 * dia completo (punho pro alto).
 *
 * step() lê o próximo quadro e draw() desenha. Quem usa decide o ritmo. Os dois
 * podem rodar em threads diferentes sem trava: step() nunca escreve no quadro que
 * está na tela, só troca `current` quando o novo fica pronto. Uma trava aqui faria
 * a tela esperar a leitura, e num celular lento o app travaria.
 */
final class Scene {
    static final long FRAME_MS = 83; // 12 quadros por segundo
    private static final int ART_W = 864, ART_H = 1517;
    private static final float LEDGE_Y = 0.597f; // altura, na arte da noite, em que ele está sentado

    private final Context context;
    private final Bitmap[] ring = new Bitmap[3]; // o que está na tela nunca é reescrito
    private final Paint fill = new Paint(Paint.ANTI_ALIAS_FLAG), hero = new Paint(Paint.FILTER_BITMAP_FLAG), tile = new Paint(Paint.FILTER_BITMAP_FLAG);
    private final Path path = new Path();
    private final RectF box = new RectF();
    private final Matrix matrix = new Matrix();
    private BitmapShader stars;
    private Plan.Mood mood;
    private int accent, slot, frame = -1;
    private volatile Bitmap current;
    private volatile float time;

    Scene(Context c) {
        context = c;
        Bitmap s = Art.load(c.getAssets(), "estrelas.webp", null);
        if (s != null) stars = new BitmapShader(s.extractAlpha(), Shader.TileMode.REPEAT, Shader.TileMode.REPEAT);
        tile.setShader(stars);
    }

    void set(Plan.Mood m, int color) {
        if (m != mood) { mood = m; frame = -1; }
        if (color != accent) { accent = color; hero.setColorFilter(Art.inkFilter(color)); }
    }

    private static int frames(Plan.Mood m) { return m == Plan.Mood.DIA ? 36 : m == Plan.Mood.NOITE ? 26 : 35; }

    /** Lê o próximo quadro. Pesado (uns 15 ms): nunca chame na thread da tela. */
    void step() {
        int n = frames(mood);
        frame++;
        int i;
        if (mood == Plan.Mood.NOITE) { int k = frame % (2 * n - 2); i = k < n ? k : 2 * n - 2 - k; } // vai e volta
        else i = frame % n;
        slot = (slot + 1) % ring.length;
        String name = "cena/" + mood.name().toLowerCase(java.util.Locale.ROOT) + "/" + (i < 10 ? "0" : "") + i + ".webp";
        Bitmap b = Art.load(context.getAssets(), name, ring[slot]);
        if (b == null) b = Art.load(context.getAssets(), name, null);
        ring[slot] = b;
        if (b != null) current = b;
        time = frame * FRAME_MS / 1000f;
    }

    /** dx e dy: deslocamento da perspectiva, de -1 a 1. */
    void draw(Canvas c, int w, int h, float dx, float dy) {
        float u = Math.max(w, h * 0.5f) / 100f; // unidade que cabe em celular e tablet
        if (mood == Plan.Mood.VITORIA) victory(c, w, h, u, dx, dy);
        else if (mood == Plan.Mood.NOITE) night(c, w, h, u, dx, dy);
        else day(c, w, h, u, dx, dy);
    }

    private void poly(Canvas c, int color, float... p) {
        path.rewind();
        path.moveTo(p[0], p[1]);
        for (int i = 2; i < p.length; i += 2) path.lineTo(p[i], p[i + 1]);
        path.close();
        fill.setShader(null);
        fill.setColor(color);
        c.drawPath(path, fill);
    }

    private void starField(Canvas c, int w, int h, int color, int alpha, float scale, float ox, float oy) {
        if (stars == null) return;
        matrix.setScale(scale, scale);
        matrix.postRotate(-12);
        matrix.postTranslate(ox, oy);
        stars.setLocalMatrix(matrix);
        tile.setColor(color);
        tile.setAlpha(alpha);
        c.drawRect(0, 0, w, h, tile);
    }

    /** Pontos de impressão que crescem pra baixo, como papel de mangá. */
    private void halftone(Canvas c, int color, float x0, float y0, float x1, float y1, float gap) {
        fill.setShader(null);
        fill.setColor(color);
        int row = 0;
        for (float y = y0; y < y1; y += gap * 0.86f, row++) {
            float r = gap * 0.46f * (y - y0) / (y1 - y0);
            for (float x = x0 + (row % 2) * gap / 2; x < x1; x += gap) c.drawCircle(x, y, r, fill);
        }
    }

    private void figure(Canvas c, float cx, float top, float width) {
        Bitmap now = current;
        if (now == null || now.isRecycled()) return;
        box.set(cx - width / 2, top, cx + width / 2, top + width * ART_H / ART_W);
        c.drawBitmap(now, null, box, hero);
    }

    private void shadeTop(Canvas c, int w, float h, int strength) {
        fill.setShader(new LinearGradient(0, 0, 0, h, Color.argb(strength, 0, 0, 0), 0, Shader.TileMode.CLAMP));
        fill.setColor(Color.BLACK);
        c.drawRect(0, 0, w, h, fill);
        fill.setShader(null);
    }

    private void day(Canvas c, int w, int h, float u, float dx, float dy) {
        c.drawColor(Art.INK);
        starField(c, w, h, Color.WHITE, 20, u * 0.11f, time * u * 0.9f + dx * u, dy * u);
        float sway = (float) Math.sin(time * 0.7) * u * 1.2f, sx = dx * u * 2.5f, sy = dy * u * 2;
        // Estilhaço grande atrás dele, com um fio branco descolado.
        poly(c, Color.WHITE, w * 1.06f + sx, h * 0.17f + sway + sy, w * 0.44f + sx, h * 0.39f - sway + sy, -w * 0.1f + sx, h * 0.69f + sy, -w * 0.1f + sx, h * 0.83f + sy, w * 0.52f + sx, h * 0.66f + sy, w * 1.1f + sx, h * 0.56f + sway + sy);
        poly(c, accent, w * 1.1f + sx, h * 0.185f + sway + sy, w * 0.46f + sx, h * 0.402f - sway + sy, -w * 0.1f + sx, h * 0.705f + sy, -w * 0.1f + sx, h * 0.815f + sy, w * 0.53f + sx, h * 0.645f + sy, w * 1.1f + sx, h * 0.545f + sway + sy);
        c.save();
        c.clipPath(path);
        starField(c, w, h, Art.mix(accent, Color.BLACK, 0.45f), 120, u * 0.17f, -time * u * 1.4f + sx, sy);
        c.restore();
        halftone(c, Art.mix(accent, Color.BLACK, 0.35f), 0, h * 0.72f, w, h * 1.02f, u * 4.2f);
        float fw = Math.max(w * 1.16f, h * 0.44f);
        figure(c, w / 2f + dx * u * 4, h - fw * ART_H / ART_W + u * 3 + dy * u * 2, fw);
        shadeTop(c, w, h * 0.22f, 150);
    }

    private void night(Canvas c, int w, int h, float u, float dx, float dy) {
        c.drawColor(Art.INK);
        fill.setShader(new LinearGradient(0, 0, 0, h * 0.8f, Art.INK, Art.mix(Art.INK, accent, 0.34f), Shader.TileMode.CLAMP));
        fill.setColor(Color.BLACK);
        c.drawRect(0, 0, w, h, fill);
        fill.setShader(null);
        // Estrelas piscando, sempre nos mesmos lugares.
        for (int i = 0; i < 46; i++) {
            float x = ((i * 73.7f) % 100) / 100f * w + dx * u, y = ((i * 41.3f) % 100) / 100f * h * 0.55f;
            fill.setColor(Color.WHITE);
            fill.setAlpha((int) (90 + 110 * Math.abs(Math.sin(time * (0.5 + i % 5 * 0.17) + i))));
            c.drawCircle(x, y, u * (0.16f + i % 4 * 0.09f), fill);
        }
        float fw = Math.max(w * 1.04f, h * 0.4f), top = h * 0.72f - fw * ART_H / ART_W * LEDGE_Y, ledge = h * 0.72f;
        // Lua na cor do tema, com um corte.
        float mx = w * 0.62f + dx * u * 1.5f, my = top + fw * 0.34f + dy * u, r = fw * 0.43f;
        fill.setColor(Color.WHITE); fill.setAlpha(255); c.drawCircle(mx + u * 0.9f, my - u * 0.6f, r, fill);
        fill.setColor(accent); c.drawCircle(mx, my, r, fill);
        c.save();
        path.rewind(); path.addCircle(mx, my, r, Path.Direction.CW); c.clipPath(path);
        halftone(c, Art.mix(accent, Color.BLACK, 0.3f), mx - r, my - r * 0.1f, mx + r, my + r * 1.1f, u * 3.2f);
        c.restore();
        skyline(c, w, ledge, u, dx * u * 2);
        // A beira do prédio em que ele está sentado.
        poly(c, 0xFF050408, 0, ledge, w, ledge, w, h, 0, h);
        halftone(c, Art.mix(Art.INK, accent, 0.30f), 0, h * 0.8f, w, h * 1.02f, u * 4.2f);
        fill.setColor(Color.WHITE);
        float line = fw * 0.0085f;
        c.drawRect(0, ledge - line * 0.5f, w, ledge + line * 0.5f, fill);
        figure(c, w / 2f, top, fw); // ele não desliza: está encostado na beira
        shadeTop(c, w, h * 0.2f, 120);
    }

    private void skyline(Canvas c, int w, float base, float u, float ox) {
        float x = -u * 8 + ox;
        for (int i = 0; x < w + u * 8; i++) {
            float bw = u * (11 + (i * 7) % 9), bh = u * (16 + (i * 13) % 27);
            fill.setColor(0xFF08070C);
            c.drawRect(x, base - bh, x + bw, base, fill);
            fill.setColor(accent);
            for (int k = 0; k < 14; k++) {
                if ((k * 5 + i * 3) % 7 > 2 || ((int) (time / 3) + k * 11 + i * 17) % 23 == 0) continue; // de vez em quando uma luz apaga
                float wx = x + u * (1.6f + (k % 3) * 3.1f), wy = base - bh + u * (2 + (k / 3) * 4.2f);
                if (wx + u * 1.4f < x + bw) c.drawRect(wx, wy, wx + u * 1.4f, wy + u * 2, fill);
            }
            x += bw + u * 0.8f;
        }
    }

    private void victory(Canvas c, int w, int h, float u, float dx, float dy) {
        c.drawColor(accent);
        float cx = w * 0.5f + dx * u * 2, cy = h * 0.5f + dy * u * 2, far = w + h;
        int dark = Art.mix(accent, Color.BLACK, 0.42f);
        for (int i = 0; i < 16; i++) { // raios girando devagar
            double a = Math.PI * 2 * i / 16 + time * 0.10, b = a + 0.17 + (i % 3) * 0.03;
            poly(c, dark, cx, cy, cx + (float) Math.cos(a) * far, cy + (float) Math.sin(a) * far, cx + (float) Math.cos(b) * far, cy + (float) Math.sin(b) * far);
        }
        starField(c, w, h, Color.WHITE, 46, u * 0.16f, time * u * 2.2f + dx * u, time * u * 1.1f);
        float s = (float) Math.sin(time * 1.1) * u;
        poly(c, Art.INK, -u, h * 0.60f + s, w * 0.4f, h * 0.545f, w + u, h * 0.49f - s, w + u, h * 0.80f, w * 0.55f, h * 0.86f, -u, h * 0.90f);
        poly(c, Color.WHITE, -u, h * 0.585f + s, w * 0.4f, h * 0.532f, w + u, h * 0.478f - s, w + u, h * 0.487f - s, w * 0.4f, h * 0.543f, -u, h * 0.598f + s);
        halftone(c, Art.INK, 0, h * 0.8f, w, h * 1.03f, u * 4.2f);
        float fw = Math.max(w * 1.12f, h * 0.44f);
        figure(c, w / 2f + dx * u * 4, h - fw * ART_H / ART_W + u * 3 + dy * u * 2, fw);
        shadeTop(c, w, h * 0.2f, 130);
    }

    void release() { current = null; java.util.Arrays.fill(ring, null); frame = -1; }
}
