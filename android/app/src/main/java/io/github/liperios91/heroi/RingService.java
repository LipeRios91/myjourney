package io.github.liperios91.heroi;

import android.app.Notification;
import android.app.NotificationManager;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.os.IBinder;

import java.util.List;

/**
 * Segura o alarme enquanto ele toca, como um app de despertador. Mostra um por
 * vez, o primeiro da fila de Reminders.ringing, e sai quando a fila acaba.
 */
public class RingService extends Service {
    private static final int ID = 2;
    private static volatile String showing; // o que já está na barra: pôr de novo recomeçaria o som

    /** A fila mudou. Pode ser chamado a qualquer hora e de qualquer thread. */
    static void sync(Context c) {
        List<Plan.Reminder> list = Reminders.ringing(c);
        String now = showing;
        if (list.isEmpty() || !Reminders.allowed(c)) {
            if (now != null) c.stopService(new Intent(c, RingService.class));
            manager(c).cancel(ID); // caso tenha saído pelo caminho de reserva
            return;
        }
        if (list.get(0).id.equals(now)) return;
        try { c.startForegroundService(new Intent(c, RingService.class)); }
        catch (IllegalStateException | SecurityException e) { manager(c).notify(ID, Reminders.alarm(c, list.get(0))); } // sem permissão de hora exata o Android recusa o serviço: toca assim mesmo
    }
    private static NotificationManager manager(Context c) { return (NotificationManager) c.getSystemService(NOTIFICATION_SERVICE); }

    @Override public int onStartCommand(Intent i, int flags, int startId) {
        List<Plan.Reminder> list = Reminders.ringing(this);
        // Quem foi chamado tem que se apresentar, mesmo que a fila tenha acabado no caminho.
        Notification n = list.isEmpty() ? Reminders.leaving(this) : Reminders.alarm(this, list.get(0));
        try { startForeground(ID, n); } catch (IllegalStateException | SecurityException e) { if (!list.isEmpty()) manager(this).notify(ID, n); stopSelf(); return START_NOT_STICKY; }
        if (list.isEmpty()) { stopForeground(STOP_FOREGROUND_REMOVE); stopSelf(startId); return START_NOT_STICKY; }
        showing = list.get(0).id;
        return START_STICKY; // se o Android encerrar o app por memória, o alarme volta
    }
    @Override public void onDestroy() { showing = null; super.onDestroy(); }
    @Override public IBinder onBind(Intent i) { return null; }
}
