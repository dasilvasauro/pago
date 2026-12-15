package app.pago.finance

import android.content.Intent
import android.os.Bundle
import androidx.core.splashscreen.SplashScreen.Companion.installSplashScreen
import app.pago.finance.notifications.PagoNotificationManager
import com.getcapacitor.BridgeActivity

class MainActivity : BridgeActivity() {
    companion object {
        const val EXTRA_PAGO_ACTION = "pago_action"
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        installSplashScreen()
        registerPlugin(PagoNativePlugin::class.java)
        super.onCreate(savedInstanceState)
        PagoNotificationManager.ensureChannels(this)
        handleActionIntent(intent)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handleActionIntent(intent)
    }

    private fun handleActionIntent(intent: Intent?) {
        val action = intent?.getStringExtra(EXTRA_PAGO_ACTION)
        if (!action.isNullOrBlank()) {
            PagoStorage.setPendingAction(this, action)
            PagoNativePlugin.emitAction(action)
            intent.removeExtra(EXTRA_PAGO_ACTION)
        }
    }
}
