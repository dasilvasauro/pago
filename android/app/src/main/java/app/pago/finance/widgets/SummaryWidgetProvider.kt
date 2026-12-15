package app.pago.finance.widgets

import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.Context
import android.content.Intent
import android.widget.RemoteViews
import androidx.core.content.ContextCompat
import app.pago.finance.PagoStorage
import app.pago.finance.R

class SummaryWidgetProvider : AppWidgetProvider() {

    override fun onReceive(context: Context, intent: Intent) {
        super.onReceive(context, intent)
        when (intent.action) {
            WidgetUtils.ACTION_TOGGLE_MASK -> {
                PagoStorage.toggleWidgetMasked(context)
                WidgetUtils.refreshAllWidgets(context)
            }
            WidgetUtils.ACTION_TOGGLE_MODE -> {
                PagoStorage.toggleWidgetHeroMode(context)
                WidgetUtils.refreshAllWidgets(context)
            }
        }
    }

    override fun onUpdate(context: Context, appWidgetManager: AppWidgetManager, appWidgetIds: IntArray) {
        for (id in appWidgetIds) {
            updateWidget(context, appWidgetManager, id)
        }
    }

    private fun updateWidget(context: Context, mgr: AppWidgetManager, widgetId: Int) {
        val views = RemoteViews(context.packageName, R.layout.widget_summary)
        val snap = PagoStorage.getSnapshot(context)
        val masked = PagoStorage.isWidgetMasked(context)
        val mode = PagoStorage.getWidgetHeroMode(context)
        val isSaldo = mode == "saldo"

        views.setTextViewText(R.id.btn_toggle_mode, if (isSaldo) "Saldo total ⇄" else "Dívida total ⇄")
        views.setImageViewResource(R.id.btn_toggle_mask, if (masked) R.drawable.ic_eye_closed else R.drawable.ic_eye_open)

        if (snap != null) {
            val heroVal = if (isSaldo) snap.optString("liquidText", "R$ 0,00") else snap.optString("debtText", "R$ 0,00")
            val deltaText = if (isSaldo) snap.optString("liquidDeltaText", "Sem variação") else snap.optString("debtDeltaText", "Sem variação")
            val deltaGood = if (isSaldo) snap.optBoolean("liquidDeltaGood", true) else snap.optBoolean("debtDeltaGood", true)
            val deltaNeutral = if (isSaldo) snap.optBoolean("liquidDeltaNeutral", true) else snap.optBoolean("debtDeltaNeutral", true)
            val netText = snap.optString("netText", "R$ 0,00")
            val netNeg = snap.optBoolean("netNeg", false)
            val projText = snap.optString("projEndText", "R$ 0,00")
            val projNeg = snap.optBoolean("projEndNeg", false)

            views.setTextViewText(R.id.tv_hero_value, WidgetUtils.maskIf(heroVal, masked))
            views.setTextViewText(
                R.id.tv_hero_delta,
                if (masked) "Valores ocultos · toque no olho" else "$deltaText (30d)"
            )
            val deltaColor = when {
                masked || deltaNeutral -> R.color.pago_muted
                deltaGood -> R.color.pago_pos
                else -> R.color.pago_neg
            }
            views.setTextColor(R.id.tv_hero_delta, ContextCompat.getColor(context, deltaColor))

            views.setTextViewText(R.id.tv_net_value, WidgetUtils.maskIf(netText, masked))
            views.setTextColor(
                R.id.tv_net_value,
                ContextCompat.getColor(context, if (masked) R.color.pago_text else if (netNeg) R.color.pago_neg else R.color.pago_pos)
            )

            views.setTextViewText(R.id.tv_proj_value, WidgetUtils.maskIf(projText, masked))
            views.setTextColor(
                R.id.tv_proj_value,
                ContextCompat.getColor(context, if (masked) R.color.pago_text else if (projNeg) R.color.pago_neg else R.color.pago_text)
            )
        }

        views.setOnClickPendingIntent(R.id.widget_root, WidgetUtils.openAppIntent(context, "open_inicio", 1001))
        views.setOnClickPendingIntent(
            R.id.btn_toggle_mask,
            WidgetUtils.broadcastIntent(context, SummaryWidgetProvider::class.java, WidgetUtils.ACTION_TOGGLE_MASK, 1002)
        )
        views.setOnClickPendingIntent(
            R.id.btn_toggle_mode,
            WidgetUtils.broadcastIntent(context, SummaryWidgetProvider::class.java, WidgetUtils.ACTION_TOGGLE_MODE, 1003)
        )

        mgr.updateAppWidget(widgetId, views)
    }
}
