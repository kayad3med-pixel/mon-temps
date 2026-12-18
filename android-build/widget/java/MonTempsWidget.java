package fr.montemps.app;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.os.SystemClock;
import android.view.View;
import android.widget.RemoteViews;
import org.json.JSONArray;
import org.json.JSONObject;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

/** Widget « Mon Temps » : tâches du jour, objectif, minuteur. Les données viennent d'un instantané écrit par l'appli. */
public class MonTempsWidget extends AppWidgetProvider {
    static final String PREFS = "montemps_widget";
    static final String KEY = "snapshot";
    private static final int[] TASK_IDS = { R.id.w_task1, R.id.w_task2, R.id.w_task3, R.id.w_task4 };

    @Override
    public void onUpdate(Context ctx, AppWidgetManager mgr, int[] ids) {
        for (int id : ids) mgr.updateAppWidget(id, build(ctx));
    }

    static void refresh(Context ctx) {
        AppWidgetManager mgr = AppWidgetManager.getInstance(ctx);
        int[] ids = mgr.getAppWidgetIds(new ComponentName(ctx, MonTempsWidget.class));
        for (int id : ids) mgr.updateAppWidget(id, build(ctx));
    }

    /** Programme une mise à jour juste après la fin du minuteur (le widget affichera « Terminé »). */
    static void scheduleEnd(Context ctx, long endAtMs) {
        AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
        Intent i = new Intent(ctx, MonTempsWidget.class).setAction(AppWidgetManager.ACTION_APPWIDGET_UPDATE);
        AppWidgetManager mgr = AppWidgetManager.getInstance(ctx);
        i.putExtra(AppWidgetManager.EXTRA_APPWIDGET_IDS, mgr.getAppWidgetIds(new ComponentName(ctx, MonTempsWidget.class)));
        PendingIntent pi = PendingIntent.getBroadcast(ctx, 77, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        if (am == null) return;
        am.cancel(pi);
        if (endAtMs > System.currentTimeMillis()) am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, endAtMs + 1500, pi);
    }

    static RemoteViews build(Context ctx) {
        RemoteViews v = new RemoteViews(ctx.getPackageName(), R.layout.widget);
        Intent launch = ctx.getPackageManager().getLaunchIntentForPackage(ctx.getPackageName());
        if (launch != null) {
            PendingIntent pi = PendingIntent.getActivity(ctx, 0, launch, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
            v.setOnClickPendingIntent(R.id.w_root, pi);
        }
        for (int id : TASK_IDS) v.setViewVisibility(id, View.GONE);
        v.setViewVisibility(R.id.w_more, View.GONE);
        v.setViewVisibility(R.id.w_timer_box, View.GONE);
        v.setViewVisibility(R.id.w_msg, View.GONE);

        String raw = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY, null);
        if (raw == null) {
            v.setTextViewText(R.id.w_goal, "");
            v.setProgressBar(R.id.w_bar, 100, 0, false);
            showMsg(v, "Ouvre Mon Temps une première fois pour remplir ce widget.");
            return v;
        }
        try {
            JSONObject o = new JSONObject(raw);
            String today = new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(new Date());
            boolean stale = !today.equals(o.optString("date"));
            long now = System.currentTimeMillis();

            // Minuteur
            JSONObject t = o.optJSONObject("timer");
            if (t != null) {
                String status = t.optString("status");
                long endAt = t.optLong("endAt");
                v.setViewVisibility(R.id.w_timer_box, View.VISIBLE);
                v.setTextViewText(R.id.w_timer_label, t.optString("phase") + " · " + t.optString("title"));
                if ("running".equals(status) && endAt > now) {
                    v.setViewVisibility(R.id.w_chrono, View.VISIBLE);
                    v.setViewVisibility(R.id.w_timer_state, View.GONE);
                    v.setChronometerCountDown(R.id.w_chrono, true);
                    v.setChronometer(R.id.w_chrono, SystemClock.elapsedRealtime() + (endAt - now), null, true);
                } else {
                    v.setViewVisibility(R.id.w_chrono, View.GONE);
                    v.setViewVisibility(R.id.w_timer_state, View.VISIBLE);
                    String text;
                    if ("running".equals(status)) text = "Terminé ✓ Touche pour continuer";
                    else {
                        long s = Math.max(0, t.optLong("remaining")) / 1000;
                        text = ("paused".equals(status) ? "En pause · " : "Prêt · ") + String.format(Locale.FRANCE, "%02d:%02d", s / 60, s % 60);
                    }
                    v.setTextViewText(R.id.w_timer_state, text);
                }
            }

            // Objectif
            if (stale) {
                v.setTextViewText(R.id.w_goal, "🎯 0 min");
                v.setProgressBar(R.id.w_bar, 100, 0, false);
                if (t == null) showMsg(v, "Nouvelle journée : ouvre Mon Temps pour préparer tes tâches.");
                return v;
            }
            String goal = o.optString("goalText");
            int streak = o.optInt("streak");
            v.setTextViewText(R.id.w_goal, goal + (streak > 0 ? "   🔥 " + streak : ""));
            v.setProgressBar(R.id.w_bar, 100, o.optInt("goalPct"), false);

            // Tâches
            JSONArray tasks = o.optJSONArray("tasks");
            int n = tasks == null ? 0 : tasks.length();
            for (int i = 0; i < n && i < TASK_IDS.length; i++) {
                JSONObject k = tasks.getJSONObject(i);
                String line = k.optString("time") + "   " + k.optString("title");
                if (k.optInt("est") > 0) line += "   🍅 " + k.optInt("sess") + "/" + k.optInt("est");
                v.setViewVisibility(TASK_IDS[i], View.VISIBLE);
                v.setTextViewText(TASK_IDS[i], line);
            }
            int more = o.optInt("more");
            if (more > 0) { v.setViewVisibility(R.id.w_more, View.VISIBLE); v.setTextViewText(R.id.w_more, "+ " + more + " autre" + (more > 1 ? "s" : "")); }
            if (n == 0 && t == null) showMsg(v, o.optInt("total") > 0 ? "Tout est fait aujourd’hui, bravo ! 🎉" : "Aucune tâche aujourd’hui. Touche pour en ajouter.");
        } catch (Exception e) {
            showMsg(v, "Touche pour ouvrir Mon Temps.");
        }
        return v;
    }

    private static void showMsg(RemoteViews v, String text) {
        v.setViewVisibility(R.id.w_msg, View.VISIBLE);
        v.setTextViewText(R.id.w_msg, text);
    }
}
