package app.pago.finance

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject

object PagoStorage {
    private const val PREFS = "pago_native_prefs"
    private const val KEY_SNAPSHOT = "widget_snapshot"
    private const val KEY_MASKED = "widget_masked"
    private const val KEY_HERO_MODE = "widget_hero_mode"
    private const val KEY_NOTIF_SETTINGS = "notif_settings"
    private const val KEY_REMINDERS = "notif_reminders"
    private const val KEY_LAST_NOTIFIED_DATE = "notif_last_date"
    private const val KEY_PENDING_ACTION = "pending_action"

    private fun prefs(context: Context) =
        context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    fun saveSnapshot(context: Context, json: JSONObject) {
        prefs(context).edit().putString(KEY_SNAPSHOT, json.toString()).apply()
        val mode = json.optString("heroMode", "")
        if (mode == "divida" || mode == "saldo") {
            if (!prefs(context).contains(KEY_HERO_MODE)) {
                prefs(context).edit().putString(KEY_HERO_MODE, mode).apply()
            }
        }
    }

    fun getSnapshot(context: Context): JSONObject? {
        val raw = prefs(context).getString(KEY_SNAPSHOT, null) ?: return null
        return try {
            JSONObject(raw)
        } catch (_: Exception) {
            null
        }
    }

    fun isWidgetMasked(context: Context): Boolean =
        prefs(context).getBoolean(KEY_MASKED, false)

    fun toggleWidgetMasked(context: Context): Boolean {
        val next = !isWidgetMasked(context)
        prefs(context).edit().putBoolean(KEY_MASKED, next).apply()
        return next
    }

    fun getWidgetHeroMode(context: Context): String {
        val saved = prefs(context).getString(KEY_HERO_MODE, null)
        if (saved == "divida" || saved == "saldo") return saved
        val snap = getSnapshot(context)
        val fromSnap = snap?.optString("heroMode", "divida") ?: "divida"
        return if (fromSnap == "saldo") "saldo" else "divida"
    }

    fun setWidgetHeroMode(context: Context, mode: String) {
        if (mode == "divida" || mode == "saldo") {
            prefs(context).edit().putString(KEY_HERO_MODE, mode).apply()
        }
    }

    fun toggleWidgetHeroMode(context: Context): String {
        val next = if (getWidgetHeroMode(context) == "saldo") "divida" else "saldo"
        setWidgetHeroMode(context, next)
        return next
    }

    fun saveNotifSettings(context: Context, json: JSONObject) {
        prefs(context).edit().putString(KEY_NOTIF_SETTINGS, json.toString()).apply()
    }

    fun getNotifSettings(context: Context): JSONObject {
        val raw = prefs(context).getString(KEY_NOTIF_SETTINGS, null)
        return try {
            if (raw != null) JSONObject(raw) else JSONObject()
        } catch (_: Exception) {
            JSONObject()
        }
    }

    fun saveReminders(context: Context, array: JSONArray) {
        prefs(context).edit().putString(KEY_REMINDERS, array.toString()).apply()
    }

    fun getReminders(context: Context): JSONArray {
        val raw = prefs(context).getString(KEY_REMINDERS, null)
        return try {
            if (raw != null) JSONArray(raw) else JSONArray()
        } catch (_: Exception) {
            JSONArray()
        }
    }

    fun getLastNotifiedDate(context: Context): String =
        prefs(context).getString(KEY_LAST_NOTIFIED_DATE, "") ?: ""

    fun setLastNotifiedDate(context: Context, isoDate: String) {
        prefs(context).edit().putString(KEY_LAST_NOTIFIED_DATE, isoDate).apply()
    }

    fun setPendingAction(context: Context, action: String?) {
        val ed = prefs(context).edit()
        if (action.isNullOrBlank()) ed.remove(KEY_PENDING_ACTION) else ed.putString(KEY_PENDING_ACTION, action)
        ed.apply()
    }

    fun consumePendingAction(context: Context): String? {
        val p = prefs(context)
        val v = p.getString(KEY_PENDING_ACTION, null)
        if (v != null) p.edit().remove(KEY_PENDING_ACTION).apply()
        return v
    }
}
