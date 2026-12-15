package app.pago.finance

import android.Manifest
import android.graphics.Color
import android.os.Build
import androidx.core.view.WindowCompat
import app.pago.finance.notifications.PagoNotificationManager
import app.pago.finance.widgets.WidgetUtils
import com.getcapacitor.JSObject
import com.getcapacitor.PermissionState
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback
import org.json.JSONArray
import org.json.JSONObject
import java.lang.ref.WeakReference

@CapacitorPlugin(
    name = "PagoNative",
    permissions = [
        Permission(
            strings = [Manifest.permission.POST_NOTIFICATIONS],
            alias = "notifications",
        )
    ]
)
class PagoNativePlugin : Plugin() {
    companion object {
        private var instanceRef: WeakReference<PagoNativePlugin>? = null

        fun emitAction(action: String) {
            val plugin = instanceRef?.get() ?: return
            val payload = JSObject().put("action", action)
            plugin.notifyListeners("pagoAction", payload, true)
        }
    }

    override fun load() {
        super.load()
        instanceRef = WeakReference(this)
        PagoNotificationManager.ensureChannels(context)
    }

    override fun handleOnDestroy() {
        if (instanceRef?.get() === this) {
            instanceRef = null
        }
        super.handleOnDestroy()
    }

    @PluginMethod
    fun syncSnapshot(call: PluginCall) {
        val data = call.getObject("snapshot")
        if (data == null) {
            call.reject("Missing snapshot object")
            return
        }
        try {
            val json = JSONObject(data.toString())
            PagoStorage.saveSnapshot(context, json)
            val heroMode = json.optString("heroMode", "")
            if (heroMode == "divida" || heroMode == "saldo") {
                PagoStorage.setWidgetHeroMode(context, heroMode)
            }
            WidgetUtils.refreshAllWidgets(context)
            call.resolve(JSObject().put("ok", true))
        } catch (e: Exception) {
            call.reject("Failed to sync widget snapshot: ${e.message}")
        }
    }

    @PluginMethod
    fun scheduleNotifications(call: PluginCall) {
        try {
            val settingsObj = call.getObject("settings")
            if (settingsObj != null) {
                PagoStorage.saveNotifSettings(context, JSONObject(settingsObj.toString()))
            }
            val remindersArr = call.getArray("reminders")
            if (remindersArr != null) {
                PagoStorage.saveReminders(context, JSONArray(remindersArr.toString()))
            }
            PagoNotificationManager.scheduleDailyAlarm(context)
            call.resolve(JSObject().put("ok", true))
        } catch (e: Exception) {
            call.reject("Failed to schedule notifications: ${e.message}")
        }
    }

    @PluginMethod
    fun checkNotificationPermission(call: PluginCall) {
        val granted = PagoNotificationManager.hasPermission(context)
        call.resolve(JSObject().put("granted", granted))
    }

    @PluginMethod
    fun requestNotificationPermission(call: PluginCall) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
            call.resolve(JSObject().put("granted", PagoNotificationManager.hasPermission(context)))
            return
        }
        if (getPermissionState("notifications") == PermissionState.GRANTED) {
            call.resolve(JSObject().put("granted", true))
            return
        }
        requestPermissionForAlias("notifications", call, "notificationsPermsCallback")
    }

    @PermissionCallback
    private fun notificationsPermsCallback(call: PluginCall) {
        val granted = PagoNotificationManager.hasPermission(context)
        call.resolve(JSObject().put("granted", granted))
    }

    @PluginMethod
    fun previewSound(call: PluginCall) {
        val sound = call.getString("sound") ?: "cash_register"
        PagoNotificationManager.previewSound(context, sound)
        call.resolve(JSObject().put("ok", true))
    }

    @PluginMethod
    fun sendTestNotification(call: PluginCall) {
        val sound = call.getString("sound") ?: "cash_register"
        val maskValues = call.getBoolean("maskValues", false) ?: false
        if (!PagoNotificationManager.hasPermission(context)) {
            call.resolve(JSObject().put("sent", false).put("reason", "permission_denied"))
            return
        }
        PagoNotificationManager.sendTestNotification(context, sound, maskValues)
        call.resolve(JSObject().put("sent", true))
    }

    @PluginMethod
    fun triggerReminderCheck(call: PluginCall) {
        PagoNotificationManager.evaluateAndNotify(context, isSnooze = false)
        call.resolve(JSObject().put("ok", true))
    }

    @PluginMethod
    fun consumePendingAction(call: PluginCall) {
        val action = PagoStorage.consumePendingAction(context)
        val ret = JSObject()
        if (action != null) ret.put("action", action)
        call.resolve(ret)
    }

    @PluginMethod
    fun setStatusBarTheme(call: PluginCall) {
        val dark = call.getBoolean("dark", true) ?: true
        val colorHex = call.getString("color") ?: if (dark) "#0F1217" else "#F5F6F8"
        val act = activity
        act?.runOnUiThread {
            try {
                val window = act.window
                val color = Color.parseColor(colorHex)
                window.statusBarColor = color
                window.navigationBarColor = color
                val controller = WindowCompat.getInsetsController(window, window.decorView)
                controller.isAppearanceLightStatusBars = !dark
                controller.isAppearanceLightNavigationBars = !dark
            } catch (_: Exception) {
                // Ignore invalid colors
            }
        }
        call.resolve(JSObject().put("ok", true))
    }
}
