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
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.os.Handler;
import android.os.Looper;
import android.service.notification.StatusBarNotification;
import android.widget.Toast;

import org.json.JSONException;
import org.json.JSONObject;

import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.Iterator;
import java.util.List;
import java.util.Set;

/**
 * Lembretes que tocam com o app fechado, resumo do dia e a virada de horário
 * do widget. Um alarme por vez: ao tocar, marca o próximo. Não exportado: só o
 * próprio Android e este app conseguem chamar.
 */
public class Reminders extends BroadcastReceiver {
    private static final String ACTION_REMIND = "io.github.liperios91.heroi.LEMBRAR", ACTION_TICK = "io.github.liperios91.heroi.VIRADA", ACTION_SNOOZE = "io.github.liperios91.heroi.ADIAR", ACTION_DROP = "io.github.liperios91.heroi.DISPENSAR";
    private static final String CH_REMIND = "lembretes", CH_DOSE = "remedios", CH_ALARM = "alarmes", CH_SUMMARY = "resumo";
    private static final String TAG_SUMMARY = "resumo-dia", TAG_PREFIX = "r:";
    private static final String LAST = "ultimo", TOKEN = "senha-interna", SNOOZED = "adiados", RINGING = "tocando", EXTRA_ID = "id";
    private static final long LATE_MS = 6 * 3600_000L; // celular desligado na hora: ainda avisa se passou pouco
    private static final long SNOOZE_MS = 15 * 60_000L, RING_MS = 10 * 60_000L; // alarme sem resposta: depois disso vira aviso comum

    @Override public void onReceive(Context c, Intent intent) {
        // Boot, atualização do app, mudança de hora ou o próprio alarme: o
        // trabalho é sempre o mesmo, avisar o que venceu e marcar o próximo.
        // Fora da thread da tela, e o Android espera terminar antes de dormir de novo.
        PendingResult done = goAsync();
        Context app = c.getApplicationContext();
        new Thread(() -> {
            try {
                String id = intent.getStringExtra(EXTRA_ID), action = String.valueOf(intent.getAction());
                if (id != null && action.startsWith(ACTION_SNOOZE)) snooze(app, id);
                else if (id != null && action.startsWith(ACTION_DROP)) answered(app, id);
                else { refresh(app); HeroWidget.drawNow(app); }
            } finally { done.finish(); }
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
        JSONObject snoozed = map(prefs, SNOOZED), ringing = map(prefs, RINGING);
        long wake = settle(c, plan, ringing, now);
        List<Plan.Reminder> due = new ArrayList<>();
        Set<String> ring = new HashSet<>();
        for (Plan.Reminder r : plan.reminders) {
            long at = when(r, snoozed, now);
            if (at <= last || at > now || now - at > LATE_MS) continue;
            due.add(r);
            if (r.alarm && now - at <= RING_MS) { ring.add(r.id); put(ringing, r.id, now); wake = Math.min(wake, now + RING_MS); } // alarme de horas atrás não assusta ninguém
        }
        // Adiamento que já tocou, ou de algo que foi resolvido ou remarcado, não vale mais.
        for (String id : keys(snoozed)) {
            Plan.Reminder r = plan.reminder(id);
            if (r == null || r.at > now || snoozed.optLong(id) <= now) snoozed.remove(id);
        }
        prefs.edit().putLong(LAST, now).putString(SNOOZED, snoozed.toString()).putString(RINGING, ringing.toString()).apply();
        for (Plan.Reminder r : due) if (!ring.contains(r.id)) show(c, plan, r, false);
        RingService.sync(c); // depois de anotar: quem toca e a tela do alarme leem a lista
        summary(c, plan);

        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        PendingIntent remind = self(c, ACTION_REMIND);
        boolean clock = false; // o próximo é um alarme: o Android trata igual ao do despertador
        for (Plan.Reminder r : plan.reminders) {
            long at = when(r, snoozed, now);
            if (at <= now || at > wake) continue;
            clock = r.alarm || (clock && at == wake);
            wake = at;
        }
        if (wake == Long.MAX_VALUE) am.cancel(remind);
        else if (!canBeExact(c)) am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, wake, remind);
        else if (clock) am.setAlarmClock(new AlarmManager.AlarmClockInfo(wake, open(c, "missoes")), remind);
        else am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, wake, remind);
        am.set(AlarmManager.RTC, Plan.nextTurn(now), self(c, ACTION_TICK));
    }

    // ---------------------------------------------------------------
    // Adiar e parar: funcionam sem abrir o app
    // ---------------------------------------------------------------
    /** Hora em que toca de verdade. Se a pessoa remarcou no app, a hora nova ganha do "adiar". */
    private static long when(Plan.Reminder r, JSONObject snoozed, long now) {
        long until = snoozed.optLong(r.id);
        return until > 0 && r.at <= now ? until : r.at;
    }

    static synchronized void snooze(Context c, String id) {
        SharedPreferences prefs = Plan.prefs(c);
        if (Plan.load(c).reminder(id) != null) {
            JSONObject snoozed = map(prefs, SNOOZED);
            put(snoozed, id, System.currentTimeMillis() + SNOOZE_MS);
            prefs.edit().putString(SNOOZED, snoozed.toString()).apply();
            new Handler(Looper.getMainLooper()).post(() -> Toast.makeText(c, "Adiado por 15 minutos.", Toast.LENGTH_SHORT).show());
        }
        answered(c, id);
        refresh(c);
    }

    /** Respondido ou dispensado: o aviso sai, e o próximo alarme da fila, se houver, passa a tocar. */
    static synchronized void answered(Context c, String id) {
        manager(c).cancel(TAG_PREFIX + id, 1);
        unring(c, id);
    }

    /** Para de tocar, mas o aviso fica lá pra depois. */
    static synchronized void hush(Context c, String id) {
        Plan plan = Plan.load(c);
        Plan.Reminder r = plan.reminder(id);
        if (r != null) show(c, plan, r, true);
        unring(c, id);
    }

    private static void unring(Context c, String id) {
        SharedPreferences prefs = Plan.prefs(c);
        JSONObject ringing = map(prefs, RINGING);
        if (ringing.remove(id) == null) return;
        prefs.edit().putString(RINGING, ringing.toString()).apply();
        RingService.sync(c);
    }

    /** O que foi resolvido no app sai da fila; tocando há 10 minutos, vira aviso comum. Devolve quando conferir de novo. */
    private static long settle(Context c, Plan plan, JSONObject ringing, long now) {
        long wake = Long.MAX_VALUE;
        for (String id : keys(ringing)) {
            long since = Math.min(now, ringing.optLong(id)); // relógio do celular pode voltar
            Plan.Reminder r = plan.reminder(id);
            if (r != null && now - since < RING_MS) { wake = Math.min(wake, since + RING_MS); continue; }
            ringing.remove(id);
            if (r != null) show(c, plan, r, true);
        }
        return wake;
    }

    /** Fila do que está tocando. Sem trava: a tela do alarme e o serviço chamam. */
    static List<Plan.Reminder> ringing(Context c) {
        List<Plan.Reminder> out = new ArrayList<>();
        JSONObject ringing = map(Plan.prefs(c), RINGING);
        if (ringing.length() > 0) for (Plan.Reminder r : Plan.load(c).reminders) if (ringing.has(r.id)) out.add(r);
        return out;
    }

    private static NotificationManager manager(Context c) { return (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE); }
    private static JSONObject map(SharedPreferences prefs, String key) {
        try { return new JSONObject(prefs.getString(key, "{}")); } catch (JSONException e) { return new JSONObject(); }
    }
    private static void put(JSONObject o, String key, long value) { try { o.put(key, value); } catch (JSONException e) { /* chave nunca é nula */ } }
    private static List<String> keys(JSONObject o) {
        List<String> out = new ArrayList<>();
        for (Iterator<String> i = o.keys(); i.hasNext(); ) out.add(i.next());
        return out;
    }

    static boolean canFillScreen(Context c) { return Build.VERSION.SDK_INT < 34 || manager(c).canUseFullScreenIntent(); }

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
        // Som e volume do despertador: toca mesmo com o celular no silencioso.
        NotificationChannel a = new NotificationChannel(CH_ALARM, "Alarmes", NotificationManager.IMPORTANCE_HIGH);
        a.setDescription("O que você marcou com \"Tocar como alarme\".");
        a.setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM), new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build());
        a.enableVibration(true);
        nm.createNotificationChannel(a);
        NotificationChannel s = new NotificationChannel(CH_SUMMARY, "Resumo do dia", NotificationManager.IMPORTANCE_LOW);
        s.setShowBadge(false);
        nm.createNotificationChannel(s);
    }

    private static Notification.Builder base(Context c, Plan plan, String channel) {
        return new Notification.Builder(c, channel).setSmallIcon(R.drawable.ic_heroi).setColor(plan.accent);
    }

    /** quiet: aparece sem fazer barulho. */
    private static void show(Context c, Plan plan, Plan.Reminder r, boolean quiet) {
        if (!allowed(c)) return;
        Notification.Builder b = reminder(c, plan, r, r.dose.isEmpty() ? CH_REMIND : CH_DOSE)
                .setCategory(Notification.CATEGORY_REMINDER).setAutoCancel(true)
                .setContentIntent(r.dose.isEmpty() ? open(c, "missoes") : activity(c, answer(c, r, "open")));
        if (quiet) b.setGroup("quieto").setGroupAlertBehavior(Notification.GROUP_ALERT_SUMMARY);
        manager(c).notify(TAG_PREFIX + r.id, 1, b.build());
    }

    /**
     * Aviso do alarme, mostrado por RingService: repete som e vibração até ser
     * respondido. Colorido de propósito, e não só pela beleza: no Android 16 é
     * isso, junto do serviço, que impede o sistema de juntá-lo aos outros avisos
     * do app, o que o deixaria mudo e sem acender a tela.
     */
    static Notification alarm(Context c, Plan.Reminder r) {
        channels(c);
        Notification n = reminder(c, Plan.load(c), r, CH_ALARM)
                .setCategory(Notification.CATEGORY_ALARM).setOngoing(true).setColorized(true)
                .setContentIntent(activity(c, answer(c, r, "open")))
                .setDeleteIntent(receiver(c, ACTION_DROP, r.id)) // arrastou pro lado: viu
                .setFullScreenIntent(activity(c, new Intent(c, AlarmActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)), true).build();
        n.flags |= Notification.FLAG_INSISTENT;
        return n;
    }

    private static Notification.Builder reminder(Context c, Plan plan, Plan.Reminder r, String channel) {
        boolean dose = !r.dose.isEmpty();
        Notification.Builder b = base(c, plan, channel)
                .setContentTitle(r.title.isEmpty() ? "Herói" : r.title).setContentText(r.text)
                .setStyle(new Notification.BigTextStyle().bigText(r.text)).setWhen(r.at).setShowWhen(true);
        // Remédio some da tela bloqueada se o Android estiver configurado pra esconder conteúdo.
        if (dose) b.setVisibility(Notification.VISIBILITY_PRIVATE)
                .setPublicVersion(base(c, plan, channel).setContentTitle("Herói").setContentText("Você tem um lembrete de saúde.").build());
        if (dose || r.done) b.addAction(action(dose ? "Tomei" : "Feito", activity(c, answer(c, r, dose ? "taken" : "done")))).addAction(action("Adiar 15 min", receiver(c, ACTION_SNOOZE, r.id)));
        return b;
    }
    /** Só pra cumprir a regra do serviço quando o alarme acaba antes de ele começar. */
    static Notification leaving(Context c) { channels(c); return base(c, Plan.load(c), CH_SUMMARY).setContentTitle("Herói").build(); }
    private static PendingIntent receiver(Context c, String action, String id) {
        return PendingIntent.getBroadcast(c, 0, new Intent(c, Reminders.class).setAction(action + "." + id).putExtra(EXTRA_ID, id), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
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

    /** Abre o app já com a resposta: a dose tomada, ou a missão ou tarefa feita. */
    static Intent answer(Context c, Plan.Reminder r, String act) {
        boolean dose = !r.dose.isEmpty();
        return new Intent(c, MainActivity.class).setAction("resposta." + act + "." + r.id)
                .putExtra(dose ? MainActivity.EXTRA_DOSE : MainActivity.EXTRA_ITEM, dose ? r.dose : r.id).putExtra(MainActivity.EXTRA_ACT, act).putExtra(MainActivity.EXTRA_TOKEN, token(c))
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
    }
    private static PendingIntent activity(Context c, Intent i) { return PendingIntent.getActivity(c, 0, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE); }

    /**
     * Qualquer app pode abrir a tela inicial deste (é assim que ícones
     * funcionam). Marcar uma dose, missão ou tarefa exige este segredo, que só as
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
}
