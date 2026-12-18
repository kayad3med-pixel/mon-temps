package fr.montemps.app;

import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Context;
import android.os.Build;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import org.json.JSONObject;

/** Pont entre l'appli web et le widget : l'appli envoie un instantané (JSON), le widget l'affiche. */
@CapacitorPlugin(name = "MonTempsWidget")
public class WidgetPlugin extends Plugin {

    @PluginMethod
    public void update(PluginCall call) {
        String json = call.getString("json");
        if (json == null) { call.reject("json manquant"); return; }
        Context c = getContext();
        c.getSharedPreferences(MonTempsWidget.PREFS, Context.MODE_PRIVATE).edit().putString(MonTempsWidget.KEY, json).apply();
        MonTempsWidget.refresh(c);
        long endAt = 0;
        try {
            JSONObject t = new JSONObject(json).optJSONObject("timer");
            if (t != null && "running".equals(t.optString("status"))) endAt = t.optLong("endAt");
        } catch (Exception ignored) { }
        MonTempsWidget.scheduleEnd(c, endAt);
        call.resolve();
    }

    /** Nombre de widgets déjà posés + possibilité de proposer l'ajout en un geste. */
    @PluginMethod
    public void status(PluginCall call) {
        Context c = getContext();
        AppWidgetManager m = AppWidgetManager.getInstance(c);
        JSObject r = new JSObject();
        r.put("count", m.getAppWidgetIds(new ComponentName(c, MonTempsWidget.class)).length);
        r.put("pinSupported", Build.VERSION.SDK_INT >= 26 && m.isRequestPinAppWidgetSupported());
        call.resolve(r);
    }

    @PluginMethod
    public void pin(PluginCall call) {
        Context c = getContext();
        AppWidgetManager m = AppWidgetManager.getInstance(c);
        boolean ok = false;
        if (Build.VERSION.SDK_INT >= 26 && m.isRequestPinAppWidgetSupported()) {
            ok = m.requestPinAppWidget(new ComponentName(c, MonTempsWidget.class), null, null);
        }
        JSObject r = new JSObject();
        r.put("requested", ok);
        call.resolve(r);
    }
}
