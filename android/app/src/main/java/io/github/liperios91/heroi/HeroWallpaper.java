package io.github.liperios91.heroi;

import android.app.WallpaperColors;
import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Color;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.PowerManager;
import android.os.SystemClock;
import android.service.wallpaper.WallpaperService;
import android.view.SurfaceHolder;

/**
 * Papel de parede animado. Só gasta bateria enquanto está à vista: coberto por
 * outro app ou com a tela apagada, para tudo. Na economia de bateria fica um
 * quadro parado.
 */
public class HeroWallpaper extends WallpaperService {
    @Override public Engine onCreateEngine() { return new HeroEngine(); }

    private final class HeroEngine extends Engine implements SensorEventListener {
        private final Object surfaceLock = new Object();
        private HandlerThread thread;
        private Handler worker;
        private Scene scene;
        private SensorManager sensors;
        private PowerManager power;
        private volatile boolean visible, ready;
        private volatile float page, tiltX, tiltY;
        private float shownX, shownY;
        private int width, height, lastAccent;
        private final Runnable tick = this::tick;

        @Override public void onCreate(SurfaceHolder holder) {
            super.onCreate(holder);
            sensors = (SensorManager) getSystemService(Context.SENSOR_SERVICE);
            power = (PowerManager) getSystemService(Context.POWER_SERVICE);
            thread = new HandlerThread("heroi-cena");
            thread.start();
            worker = new Handler(thread.getLooper());
            worker.post(() -> scene = new Scene(HeroWallpaper.this));
            lastAccent = Plan.load(HeroWallpaper.this).accent;
        }

        @Override public void onSurfaceChanged(SurfaceHolder holder, int format, int w, int h) {
            super.onSurfaceChanged(holder, format, w, h);
            synchronized (surfaceLock) { width = w; height = h; ready = true; }
            kick();
        }
        @Override public void onSurfaceDestroyed(SurfaceHolder holder) {
            synchronized (surfaceLock) { ready = false; } // espera o quadro em curso terminar
            super.onSurfaceDestroyed(holder);
        }
        @Override public void onSurfaceRedrawNeeded(SurfaceHolder holder) { kick(); }

        @Override public void onVisibilityChanged(boolean v) {
            visible = v;
            Sensor s = sensors == null ? null : sensors.getDefaultSensor(Sensor.TYPE_ACCELEROMETER);
            if (s != null) {
                if (v && !power.isPowerSaveMode()) sensors.registerListener(this, s, SensorManager.SENSOR_DELAY_UI);
                else sensors.unregisterListener(this);
            }
            int accent = Plan.load(HeroWallpaper.this).accent;
            if (accent != lastAccent) { lastAccent = accent; notifyColorsChanged(); }
            if (v) kick(); else worker.removeCallbacks(tick);
        }

        @Override public void onOffsetsChanged(float x, float y, float xs, float ys, int px, int py) { page = (x - 0.5f) * -2; }

        @Override public void onSensorChanged(SensorEvent e) {
            tiltX = clamp(-e.values[0] / 5f);
            tiltY = clamp((e.values[1] - 6.5f) / 6f);
        }
        @Override public void onAccuracyChanged(Sensor sensor, int accuracy) { }

        private float clamp(float v) { return Math.max(-1, Math.min(1, v)); }
        private void kick() { worker.removeCallbacks(tick); worker.post(tick); }

        private void tick() {
            if (scene == null) return;
            long start = SystemClock.uptimeMillis();
            Plan plan = Plan.load(HeroWallpaper.this);
            scene.set(plan.mood(), plan.accent);
            scene.step();
            shownX += (clamp(page * 0.5f + tiltX * 0.6f) - shownX) * 0.18f; // aproxima aos poucos: sem tremer
            shownY += (tiltY * 0.6f - shownY) * 0.18f;
            synchronized (surfaceLock) {
                if (!ready) return;
                SurfaceHolder holder = getSurfaceHolder();
                Canvas c = null;
                try {
                    c = holder.lockHardwareCanvas();
                    if (c != null) scene.draw(c, width, height, shownX, shownY);
                } catch (RuntimeException e) { /* superfície sumiu no meio: o próximo quadro tenta de novo */ }
                finally { if (c != null) try { holder.unlockCanvasAndPost(c); } catch (RuntimeException e) { /* idem */ } }
            }
            // Logo depois de ligar o celular, quase parado: não disputa com a inicialização.
            long pace = SystemClock.elapsedRealtime() < 90_000 ? 1000 : Scene.FRAME_MS;
            if (visible && !power.isPowerSaveMode()) worker.postDelayed(tick, Math.max(8, pace - (SystemClock.uptimeMillis() - start)));
        }

        /** O Android tira daqui as cores dos ícones e dos menus. */
        @Override public WallpaperColors onComputeColors() {
            return new WallpaperColors(Color.valueOf(Plan.load(HeroWallpaper.this).accent), Color.valueOf(Art.INK), Color.valueOf(Color.WHITE));
        }

        @Override public void onDestroy() {
            visible = false;
            if (sensors != null) sensors.unregisterListener(this);
            worker.removeCallbacks(tick);
            thread.quitSafely();
            super.onDestroy();
        }
    }
}
