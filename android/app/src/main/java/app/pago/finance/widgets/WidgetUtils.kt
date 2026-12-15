package app.pago.finance.widgets

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import app.pago.finance.MainActivity

object WidgetUtils {
    const val ACTION_TOGGLE_MASK = "app.pago.finance.WIDGET_TOGGLE_MASK"
    const val ACTION_TOGGLE_MODE = "app.pago.finance.WIDGET_TOGGLE_MODE"
    const val MASKED_VALUE = "R$ •••••"

    fun openAppIntent(context: Context, action: String, requestCode: Int): PendingIntent {
        val intent = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP
            putExtra(MainActivity.EXTRA_PAGO_ACTION, action)
        }
        return PendingIntent.getActivity(
            context,
            requestCode,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
    }

    fun broadcastIntent(context: Context, receiverClass: Class<*>, action: String, requestCode: Int): PendingIntent {
        val intent = Intent(context, receiverClass).apply {
            this.action = action
        }
        return PendingIntent.getBroadcast(
            context,
            requestCode,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
    }

    fun maskIf(value: String, masked: Boolean, placeholder: String = MASKED_VALUE): String =
        if (masked) placeholder else value

    fun refreshAllWidgets(context: Context) {
        val mgr = AppWidgetManager.getInstance(context)
        val providers = listOf(
            SummaryWidgetProvider::class.java,
            UpcomingWidgetProvider::class.java,
            QuickAddWidgetProvider::class.java,
            CardsVouchersWidgetProvider::class.java,
            CofrinhoWidgetProvider::class.java,
        )
        for (cls in providers) {
            val ids = mgr.getAppWidgetIds(ComponentName(context, cls))
            if (ids.isNotEmpty()) {
                val intent = Intent(context, cls).apply {
                    action = AppWidgetManager.ACTION_APPWIDGET_UPDATE
                    putExtra(AppWidgetManager.EXTRA_APPWIDGET_IDS, ids)
                }
                context.sendBroadcast(intent)
            }
        }
    }
}
