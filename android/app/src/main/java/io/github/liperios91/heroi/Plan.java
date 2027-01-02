package io.github.liperios91.heroi;

import android.content.Context;
import android.content.SharedPreferences;
import android.graphics.Color;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.Date;
import java.util.List;
import java.util.Locale;

/**
 * O que o app web deixou pronto para os próximos dias: resumo de cada dia,
 * lembretes, cor do tema e título. É a única coisa que widget, papel de parede
 * e lembretes leem, porque eles funcionam com o app fechado.
 *
 * Nada aqui é fonte da verdade: o dado de verdade continua no app web e na
 * nuvem da pessoa. Apagar isto só deixa o widget vazio até o app abrir.
 */
final class Plan {
    private static final String FILE = "plano", KEY = "json";
    private static final int MAX_JSON = 400_000, MAX_DAYS = 20, MAX_ITEMS = 12, MAX_REMINDERS = 400, MAX_TEXT = 200;
    static final int DEFAULT_ACCENT = 0xFF8B7BFF;

    enum Mood { DIA, NOITE, VITORIA }

    static final class Item { String time = "", text = ""; }

    static final class Day {
        String title = "", body = "";
        int left, done;
        final List<Item> items = new ArrayList<>();
    }

    static final class Reminder {
        String id = "", title = "", text = "", dose = "";
        boolean done, alarm; // dá pra concluir pelo aviso; toca até ser respondido
        long at;
    }

    final java.util.Map<String, Day> days = new java.util.HashMap<>();
    final List<Reminder> reminders = new ArrayList<>();
    int accent = DEFAULT_ACCENT, streak;
    String heroTitle = "";
    boolean summary;

    private static Plan cached;

    static SharedPreferences prefs(Context c) { return c.getSharedPreferences(FILE, Context.MODE_PRIVATE); }

    static synchronized Plan load(Context c) {
        if (cached == null) {
            try { cached = parse(new JSONObject(prefs(c).getString(KEY, "{}"))); } catch (JSONException e) { cached = new Plan(); }
        }
        return cached;
    }

    /** Devolve null se o texto não é um plano válido: o anterior continua valendo. */
    static synchronized Plan save(Context c, String json) {
        if (json == null || json.length() > MAX_JSON) return null;
        try {
            Plan p = parse(new JSONObject(json));
            prefs(c).edit().putString(KEY, json).apply();
            cached = p;
            return p;
        } catch (JSONException e) { return null; }
    }

    private static Plan parse(JSONObject o) {
        Plan p = new Plan();
        JSONObject days = o.optJSONObject("days");
        if (days != null) {
            java.util.Iterator<String> keys = days.keys();
            while (keys.hasNext() && p.days.size() < MAX_DAYS) {
                String iso = keys.next();
                JSONObject d = days.optJSONObject(iso);
                if (d == null || !iso.matches("\\d{4}-\\d{2}-\\d{2}")) continue;
                Day day = new Day();
                day.title = text(d, "title", MAX_TEXT);
                day.body = text(d, "body", 1200);
                day.left = Math.max(0, d.optInt("left"));
                day.done = Math.max(0, d.optInt("done"));
                JSONArray items = d.optJSONArray("items");
                for (int i = 0; items != null && i < items.length() && i < MAX_ITEMS; i++) {
                    JSONObject it = items.optJSONObject(i);
                    if (it == null) continue;
                    Item item = new Item();
                    item.time = text(it, "time", 5);
                    item.text = text(it, "text", MAX_TEXT);
                    day.items.add(item);
                }
                p.days.put(iso, day);
            }
        }
        JSONArray list = o.optJSONArray("reminders");
        for (int i = 0; list != null && i < list.length() && i < MAX_REMINDERS; i++) {
            JSONObject r = list.optJSONObject(i);
            if (r == null || r.optLong("at") <= 0) continue;
            Reminder rem = new Reminder();
            rem.id = text(r, "id", MAX_TEXT);
            rem.title = text(r, "title", MAX_TEXT);
            rem.text = text(r, "text", MAX_TEXT);
            rem.dose = text(r, "dose", MAX_TEXT);
            rem.done = r.optBoolean("done");
            rem.alarm = r.optBoolean("alarm");
            rem.at = r.optLong("at");
            if (!rem.id.isEmpty()) p.reminders.add(rem);
        }
        p.reminders.sort((a, b) -> Long.compare(a.at, b.at));
        p.summary = o.optBoolean("summary");
        p.accent = color(o.optString("accent"));
        p.heroTitle = text(o, "heroTitle", 40);
        p.streak = Math.max(0, o.optInt("streak"));
        return p;
    }

    private static String text(JSONObject o, String key, int max) {
        String s = o.isNull(key) ? "" : o.optString(key, "");
        return s.length() > max ? s.substring(0, max) : s;
    }

    private static int color(String hex) {
        if (hex == null || !hex.matches("#[0-9a-fA-F]{6}")) return DEFAULT_ACCENT;
        return Color.parseColor(hex);
    }

    static String iso(long when) { return new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(new Date(when)); }

    Reminder reminder(String id) {
        for (Reminder r : reminders) if (r.id.equals(id)) return r;
        return null;
    }

    Day today() { return days.get(iso(System.currentTimeMillis())); }

    /** Dia completo ganha da noite: quem termina às 22h quer ver a comemoração. */
    Mood mood() {
        Day d = today();
        if (d != null && d.left == 0 && d.done > 0) return Mood.VITORIA;
        int h = hour();
        return h >= 20 || h < 6 ? Mood.NOITE : Mood.DIA;
    }

    static int hour() { return Calendar.getInstance().get(Calendar.HOUR_OF_DAY); }

    /** Próxima vez que o desenho pode mudar sozinho: 0h, 6h, 15h ou 20h. */
    static long nextTurn(long now) {
        long best = Long.MAX_VALUE;
        for (int h : new int[]{0, 6, 15, 20}) {
            Calendar c = Calendar.getInstance();
            c.setTimeInMillis(now);
            c.set(Calendar.HOUR_OF_DAY, h); c.set(Calendar.MINUTE, 0); c.set(Calendar.SECOND, 5); c.set(Calendar.MILLISECOND, 0);
            if (c.getTimeInMillis() <= now) c.add(Calendar.DAY_OF_MONTH, 1);
            best = Math.min(best, c.getTimeInMillis());
        }
        return best;
    }
}
