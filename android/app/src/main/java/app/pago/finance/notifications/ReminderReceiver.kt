package app.pago.finance.notifications

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

class ReminderReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        when (intent.action) {
            PagoNotificationManager.ACTION_DAILY_REMINDER -> {
                PagoNotificationManager.evaluateAndNotify(context, isSnooze = false)
            }
            PagoNotificationManager.ACTION_SNOOZE_REMINDER -> {
                PagoNotificationManager.scheduleSnooze(context, minutes = 60)
            }
            PagoNotificationManager.ACTION_SNOOZE_TRIGGER -> {
                PagoNotificationManager.evaluateAndNotify(context, isSnooze = true)
            }
        }
    }
}
