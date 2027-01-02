package io.github.liperios91.heroi;

import android.content.Context;
import android.content.res.AssetManager;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.ColorMatrixColorFilter;
import android.graphics.Paint;
import android.graphics.PorterDuff;
import android.graphics.PorterDuffColorFilter;
import android.graphics.Typeface;

import java.io.IOException;
import java.io.InputStream;

/** Figuras e fontes que vêm dentro do APK. */
final class Art {
    static final int INK = 0xFF0B0A10;
    private static Typeface anton, oswald;

    private Art() { }

    static synchronized Typeface anton(Context c) {
        if (anton == null) anton = Typeface.createFromAsset(c.getAssets(), "fonte/anton.ttf");
        return anton;
    }
    static synchronized Typeface oswald(Context c) {
        if (oswald == null) oswald = Typeface.createFromAsset(c.getAssets(), "fonte/oswald.ttf");
        return oswald;
    }

    static Bitmap load(AssetManager assets, String path, Bitmap reuse) {
        BitmapFactory.Options o = new BitmapFactory.Options();
        o.inMutable = true;
        o.inScaled = false;
        o.inBitmap = reuse;
        try (InputStream in = assets.open(path)) { return BitmapFactory.decodeStream(in, null, o); }
        catch (IOException | IllegalArgumentException e) { return null; }
    }

    /**
     * Os quadros guardam máscaras, não cores: vermelho = branco do desenho,
     * verde = cor do tema, transparência = silhueta. Assim ele muda de cor com
     * o tema sem precisar de outro arquivo.
     */
    static ColorMatrixColorFilter inkFilter(int accent) {
        return new ColorMatrixColorFilter(new float[]{
                1, Color.red(accent) / 255f, 0, 0, 0,
                1, Color.green(accent) / 255f, 0, 0, 0,
                1, Color.blue(accent) / 255f, 0, 0, 0,
                0, 0, 0, 1, 0});
    }

    /** Pose parada do app web: silhueta pintada com a cor do tema e a tinta por cima. */
    static Bitmap pose(Context c, String name, int accent) {
        Bitmap shape = load(c.getAssets(), "pose/pose-" + name + "-silhueta.webp", null);
        Bitmap ink = load(c.getAssets(), "pose/pose-" + name + "-tinta.webp", null);
        if (shape == null || ink == null) return null;
        Bitmap out = Bitmap.createBitmap(ink.getWidth(), ink.getHeight(), Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(out);
        Paint p = new Paint(Paint.FILTER_BITMAP_FLAG);
        p.setColorFilter(new PorterDuffColorFilter(accent, PorterDuff.Mode.SRC_IN));
        canvas.drawBitmap(shape, null, new android.graphics.Rect(0, 0, out.getWidth(), out.getHeight()), p);
        p.setColorFilter(null);
        canvas.drawBitmap(ink, 0, 0, p);
        return out;
    }

    static int mix(int a, int b, float t) {
        return Color.rgb(Math.round(Color.red(a) + (Color.red(b) - Color.red(a)) * t),
                Math.round(Color.green(a) + (Color.green(b) - Color.green(a)) * t),
                Math.round(Color.blue(a) + (Color.blue(b) - Color.blue(a)) * t));
    }

    /** Tinta ou branco, o que tiver mais contraste em cima da cor do tema. */
    static int onAccent(int accent) {
        float l = Color.luminance(accent);
        return 1.05f / (l + 0.05f) >= (l + 0.05f) / 0.053f ? Color.WHITE : INK;
    }
}
