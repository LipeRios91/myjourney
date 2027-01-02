package io.github.liperios91.heroi;

import android.Manifest;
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
import android.os.Build;
import android.service.notification.StatusBarNotification;

import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.HashSet;
import java.util.Set;

/**
 * Lembretes que tocam com o app fechado, resumo do dia e a virada de horário
 * do widget. Um alarme por vez: ao tocar, marca o próximo. Não exportado: só o
 * próprio Android e este app conseguem chamar.
 */
public class Reminders extends BroadcastReceiver {
    private static final String ACTION_REMIND = "io.github.liperios91.heroi.LEMBRAR", ACTION_TICK = "io.github.liperios91.heroi.VIRADA";
    private static final String CH_REMIND = "lembretes", CH_DOSE = "remedios", CH_SUMMARY = "resumo";
    private static final String TAG_SUMMARY = "resumo-dia", TAG_PREFIX = "r:";
    private static final String LAST = "ultimo", TOKEN = "senha-interna";
    private static final long LATE_MS = 6 * 3600_000L; // celular desligado na hora: ainda avisa se passou pouco

    @Override public void onReceive(Context c, Intent intent) {
        // Boot, atualização do app, mudança de hora ou o próprio alarme: o
        // trabalho é sempre o mesmo, avisar o que venceu e marcar o próximo.
        // Fora da thread da tela, e o Android espera terminar antes de dormir de novo.
        PendingResult done = goAsync();
        Context app = c.getApplicationContext();
        new Thread(() -> {
            try { refresh(app); HeroWidget.drawNow(app); } finally { done.finish(); }
        }, "heroi-lembrete").start();
    }

    /** O app web mandou um plano novo. */
    static void onPlan(Context c, String json) {
        refresh(c); // o que já venceu no plano antigo sai antes de ele ser trocado
        if (Plan.save(c, json) == null) return;
        Plan.prefs(c).edit().putLong(LAST, System.currentTimeMillis()).apply();
        clearSolved(c);
        refresh(c);
        HeroWidget.update(c);
    }

    static synchronized void refresh(Context c) {
        channels(c);
        Plan plan = Plan.load(c);
        SharedPreferences prefs = Plan.prefs(c);
        long now = System.currentTimeMillis(), last = Math.min(prefs.getLong(LAST, now), now);
        for (Plan.Reminder r : plan.reminders) {
            if (r.at > last && r.at <= now && now - r.at <= LATE_MS) show(c, plan, r);
        }
        prefs.edit().putLong(LAST, now).apply();
        summary(c, plan);

        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        PendingIntent remind = self(c, ACTION_REMIND);
        Plan.Reminder next = null;
        for (Plan.Reminder r : plan.reminders) if (r.at > now) { next = r; break; }
        if (next == null) am.cancel(remind);
        else if (canBeExact(c)) am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, next.at, remind);
        else am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, next.at, remind);
        am.set(AlarmManager.RTC, Plan.nextTurn(now), self(c, ACTION_TICK));
    }

    static boolean canBeExact(Context c) {
        return Build.VERSION.SDK_INT < 31 || ((AlarmManager) c.getSystemService(Context.ALARM_SERVICE)).canScheduleExactAlarms();
    }

    static boolean allowed(Context c) {
        return ((NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE)).areNotificationsEnabled()
                && (Build.VERSION.SDK_INT < 33 || c.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED);
    }

    private static PendingIntent self(Context c, String action) {
        return PendingIntent.getBroadcast(c, 0, new Intent(c, Reminders.class).setAction(action), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static void channels(Context c) {
        NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
        nm.createNotificationChannel(new NotificationChannel(CH_REMIND, "Missões e tarefas", NotificationManager.IMPORTANCE_HIGH));
        nm.createNotificationChannel(new NotificationChannel(CH_DOSE, "Remédios e vitaminas", NotificationManager.IMPORTANCE_HIGH));
        NotificationChannel s = new NotificationChannel(CH_SUMMARY, "Resumo do dia", NotificationManager.IMPORTANCE_LOW);
        s.setShowBadge(false);
        nm.createNotificationChannel(s);
    }

    private static Notification.Builder base(Context c, Plan plan, String channel) {
        return new Notification.Builder(c, channel).setSmallIcon(R.drawable.ic_heroi).setColor(plan.accent);
    }

    private static void show(Context c, Plan plan, Plan.Reminder r) {
        if (!allowed(c)) return;
        boolean dose = !r.dose.isEmpty();
        Notification.Builder b = base(c, plan, dose ? CH_DOSE : CH_REMIND)
                .setContentTitle(r.title.isEmpty() ? "Herói" : r.title).setContentText(r.text)
                .setStyle(new Notification.BigTextStyle().bigText(r.text))
                .setCategory(Notification.CATEGORY_REMINDER).setAutoCancel(true).setWhen(r.at).setShowWhen(true)
                .setContentIntent(dose ? doseIntent(c, r.dose, "open") : open(c, "missoes"));
        if (dose) {
            // Some da tela bloqueada se o Android estiver configurado pra esconder conteúdo.
            b.setVisibility(Notification.VISIBILITY_PRIVATE)
                    .setPublicVersion(base(c, plan, CH_DOSE).setContentTitle("Herói").setContentText("Você tem um lembrete de saúde.").build())
                    .addAction(action("Tomei", doseIntent(c, r.dose, "taken"))).addAction(action("Adiar 15 min", doseIntent(c, r.dose, "snooze")));
        }
        ((NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE)).notify(TAG_PREFIX + r.id, 1, b.build());
    }

    private static Notification.Action action(String title, PendingIntent p) { return new Notification.Action.Builder(null, title, p).build(); }

    private static void summary(Context c, Plan plan) {
        NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
        Plan.Day d = plan.today();
        if (!plan.summary || d == null || !allowed(c)) { nm.cancel(TAG_SUMMARY, 1); return; }
        nm.notify(TAG_SUMMARY, 1, base(c, plan, CH_SUMMARY)
                .setContentTitle(d.title).setContentText(d.body).setStyle(new Notification.BigTextStyle().bigText(d.body))
                .setVisibility(Notification.VISIBILITY_PUBLIC).setOngoing(true).setOnlyAlertOnce(true).setShowWhen(false)
                .setContentIntent(open(c, "missoes")).addAction(action("Nova tarefa", open(c, "nova-tarefa"))).build());
    }

    /** Concluiu no app o que a notificação lembrava: ela sai sozinha. */
    private static void clearSolved(Context c) {
        NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
        Set<String> waiting = new HashSet<>();
        for (Plan.Reminder r : Plan.load(c).reminders) waiting.add(TAG_PREFIX + r.id);
        for (StatusBarNotification n : nm.getActiveNotifications()) {
            String tag = n.getTag();
            if (tag != null && tag.startsWith(TAG_PREFIX) && !waiting.contains(tag)) nm.cancel(tag, n.getId());
        }
    }

    // ---------------------------------------------------------------
    // Abrir o app no lugar certo
    // ---------------------------------------------------------------
    static PendingIntent open(Context c, String place) {
        Intent i = new Intent(c, MainActivity.class).setAction("ir." + place).putExtra(MainActivity.EXTRA_GO, place)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(c, 0, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static PendingIntent doseIntent(Context c, String dose, String act) {
        Intent i = new Intent(c, MainActivity.class).setAction("dose." + act + "." + dose)
                .putExtra(MainActivity.EXTRA_DOSE, dose).putExtra(MainActivity.EXTRA_ACT, act).putExtra(MainActivity.EXTRA_TOKEN, token(c))
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(c, 0, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    /**
     * Qualquer app pode abrir a tela inicial deste (é assim que ícones
     * funcionam). Marcar uma dose como tomada exige este segredo, que só as
     * notificações criadas aqui carregam.
     */
    private static synchronized String token(Context c) {
        String t = Plan.prefs(c).getString(TOKEN, null);
        if (t == null) {
            byte[] raw = new byte[16];
            new SecureRandom().nextBytes(raw);
            t = new java.math.BigInteger(1, raw).toString(16);
            Plan.prefs(c).edit().putString(TOKEN, t).apply();
        }
        return t;
    }
    static boolean tokenOk(Context c, String given) {
        return given != null && MessageDigest.isEqual(given.getBytes(), token(c).getBytes());
    }

    static void dismissDose(Context c, String dose) {
        ((NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE)).cancel(TAG_PREFIX + dose, 1); // botões não fecham a notificação sozinhos
    }
}
