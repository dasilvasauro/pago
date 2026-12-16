package app.pago.finance

import android.Manifest
import android.graphics.Color
import android.os.Build
import androidx.core.view.WindowCompat
import androidx.credentials.ClearCredentialStateRequest
import androidx.credentials.CredentialManager
import androidx.credentials.CustomCredential
import androidx.credentials.GetCredentialRequest
import androidx.credentials.exceptions.GetCredentialCancellationException
import androidx.credentials.exceptions.GetCredentialException
import androidx.credentials.exceptions.NoCredentialException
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
import com.google.android.libraries.identity.googleid.GetGoogleIdOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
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

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)

    override fun load() {
        super.load()
        instanceRef = WeakReference(this)
        PagoNotificationManager.ensureChannels(context)
    }

    override fun handleOnDestroy() {
        scope.cancel()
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

    private fun resolveWebClientId(explicit: String?): String {
        if (!explicit.isNullOrBlank()) return explicit.trim()
        val defaultId = context.resources.getIdentifier("default_web_client_id", "string", context.packageName)
        if (defaultId != 0) {
            val v = context.getString(defaultId).trim()
            if (v.isNotEmpty()) return v
        }
        val fallbackId = context.resources.getIdentifier("pago_web_client_id", "string", context.packageName)
        if (fallbackId != 0) {
            val v = context.getString(fallbackId).trim()
            if (v.isNotEmpty()) return v
        }
        return ""
    }

    @PluginMethod
    fun googleSignIn(call: PluginCall) {
        val act = activity
        if (act == null) {
            call.reject("Atividade Android indisponível.", "NO_ACTIVITY")
            return
        }
        val webClientId = resolveWebClientId(call.getString("serverClientId"))
        if (webClientId.isEmpty()) {
            call.reject(
                "Login Google no Android requer configurar o app app.pago.finance no Firebase (SHA-1 + google-services.json ou Web Client ID). Veja ANDROID.md.",
                "MISSING_WEB_CLIENT_ID",
            )
            return
        }

        val googleIdOption = GetGoogleIdOption.Builder()
            .setFilterByAuthorizedAccounts(false)
            .setServerClientId(webClientId)
            .setAutoSelectEnabled(false)
            .build()

        val request = GetCredentialRequest.Builder()
            .addCredentialOption(googleIdOption)
            .build()

        val credentialManager = CredentialManager.create(act)
        scope.launch {
            try {
                val result = credentialManager.getCredential(act, request)
                val cred = result.credential
                if (cred is CustomCredential && cred.type == GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL) {
                    val tokenCred = GoogleIdTokenCredential.createFrom(cred.data)
                    val ret = JSObject()
                        .put("idToken", tokenCred.idToken)
                        .put("email", tokenCred.id)
                        .put("displayName", tokenCred.displayName ?: "")
                        .put("photoUrl", tokenCred.profilePictureUri?.toString() ?: "")
                    call.resolve(ret)
                } else {
                    call.reject("Tipo de credencial Google inesperado.", "INVALID_CREDENTIAL")
                }
            } catch (_: GetCredentialCancellationException) {
                call.reject("Login cancelado.", "CANCELLED")
            } catch (_: NoCredentialException) {
                call.reject(
                    "Nenhuma conta Google encontrada ou SHA-1 do APK não cadastrado no Firebase (pago-1124d).",
                    "NO_CREDENTIAL",
                )
            } catch (e: GetCredentialException) {
                call.reject(e.errorMessage?.toString() ?: e.message ?: "Erro ao autenticar com Google.", "GOOGLE_ERROR")
            } catch (e: Exception) {
                call.reject(e.message ?: "Erro inesperado no login Google.", "UNKNOWN")
            }
        }
    }

    @PluginMethod
    fun googleSignOut(call: PluginCall) {
        val act = activity
        if (act == null) {
            call.resolve(JSObject().put("ok", true))
            return
        }
        val credentialManager = CredentialManager.create(act)
        scope.launch {
            try {
                credentialManager.clearCredentialState(ClearCredentialStateRequest())
            } catch (_: Exception) {
                // Ignore clear state errors
            }
            call.resolve(JSObject().put("ok", true))
        }
    }
}
