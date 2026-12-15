package app.pago.finance.widgets

import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.Context
import android.content.Intent
import android.widget.RemoteViews
import app.pago.finance.PagoStorage
import app.pago.finance.R

class CofrinhoWidgetProvider : AppWidgetProvider() {

    override fun onReceive(context: Context, intent: Intent) {
        super.onReceive(context, intent)
        if (intent.action == WidgetUtils.ACTION_TOGGLE_MASK) {
            PagoStorage.toggleWidgetMasked(context)
            WidgetUtils.refreshAllWidgets(context)
        }
    }

    override fun onUpdate(context: Context, appWidgetManager: AppWidgetManager, appWidgetIds: IntArray) {
        for (id in appWidgetIds) {
            updateWidget(context, appWidgetManager, id)
        }
    }

    private fun updateWidget(context: Context, mgr: AppWidgetManager, widgetId: Int) {
        val views = RemoteViews(context.packageName, R.layout.widget_cofrinho)
        val snap = PagoStorage.getSnapshot(context)
        val masked = PagoStorage.isWidgetMasked(context)

        views.setImageViewResource(R.id.btn_toggle_mask, if (masked) R.drawable.ic_eye_closed else R.drawable.ic_eye_open)
        views.setOnClickPendingIntent(
            R.id.btn_toggle_mask,
            WidgetUtils.broadcastIntent(context, CofrinhoWidgetProvider::class.java, WidgetUtils.ACTION_TOGGLE_MASK, 5002)
        )

        val cof = snap?.optJSONObject("cofrinho")
        if (cof != null) {
            val id = cof.optString("id", "")
            val name = cof.optString("name", "Cofrinho")
            val pct = cof.optInt("pct", 0).coerceIn(0, 100)
            val balText = cof.optString("balanceText", "R$ 0,00")
            val goalText = cof.optString("goalText", "R$ 0,00")
            val done = cof.optBoolean("done", false)
            val daysWithout = cof.optInt("daysWithout", 0)

            views.setTextViewText(R.id.tv_cof_name, name)
            views.setTextViewText(R.id.tv_cof_pct, "$pct%")
            views.setTextViewText(R.id.tv_cof_balance, WidgetUtils.maskIf(balText, masked))
            views.setTextViewText(R.id.tv_cof_goal, "Meta: ${WidgetUtils.maskIf(goalText, masked, "••••")}")
            views.setProgressBar(R.id.pb_cof, 100, pct, false)
            views.setTextViewText(
                R.id.tv_cof_days,
                when {
                    done -> "Meta atingida!"
                    daysWithout == 0 -> "Depósito hoje"
                    daysWithout == 1 -> "1 dia sem guardar"
                    else -> "$daysWithout dias sem guardar"
                }
            )
            val saveAction = if (id.isNotEmpty()) "open_cofrinho_deposit:$id" else "open_carteira"
            views.setOnClickPendingIntent(R.id.btn_cof_save, WidgetUtils.openAppIntent(context, saveAction, 5003))
            views.setOnClickPendingIntent(R.id.widget_root, WidgetUtils.openAppIntent(context, "open_carteira", 5001))
        } else {
            views.setTextViewText(R.id.tv_cof_name, "Cofrinho")
            views.setTextViewText(R.id.tv_cof_pct, "0%")
            views.setTextViewText(R.id.tv_cof_balance, WidgetUtils.maskIf("R$ 0,00", masked))
            views.setTextViewText(R.id.tv_cof_goal, "Crie um cofrinho na Carteira")
            views.setProgressBar(R.id.pb_cof, 100, 0, false)
            views.setTextViewText(R.id.tv_cof_days, "")
            views.setOnClickPendingIntent(R.id.btn_cof_save, WidgetUtils.openAppIntent(context, "open_carteira", 5003))
            views.setOnClickPendingIntent(R.id.widget_root, WidgetUtils.openAppIntent(context, "open_carteira", 5001))
        }

        mgr.updateAppWidget(widgetId, views)
    }
}
