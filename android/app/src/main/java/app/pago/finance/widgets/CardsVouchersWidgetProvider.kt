package app.pago.finance.widgets

import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.Context
import android.content.Intent
import android.view.View
import android.widget.RemoteViews
import app.pago.finance.PagoStorage
import app.pago.finance.R

class CardsVouchersWidgetProvider : AppWidgetProvider() {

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
        val views = RemoteViews(context.packageName, R.layout.widget_cards)
        val snap = PagoStorage.getSnapshot(context)
        val masked = PagoStorage.isWidgetMasked(context)

        views.setImageViewResource(R.id.btn_toggle_mask, if (masked) R.drawable.ic_eye_closed else R.drawable.ic_eye_open)
        views.setOnClickPendingIntent(R.id.widget_root, WidgetUtils.openAppIntent(context, "open_carteira", 4001))
        views.setOnClickPendingIntent(
            R.id.btn_toggle_mask,
            WidgetUtils.broadcastIntent(context, CardsVouchersWidgetProvider::class.java, WidgetUtils.ACTION_TOGGLE_MASK, 4002)
        )

        val cards = snap?.optJSONArray("cards")
        val cardRows = listOf(
            CardRow(R.id.card_row_1, R.id.c1_name, R.id.c1_amt, R.id.c1_prog, R.id.c1_sub),
            CardRow(R.id.card_row_2, R.id.c2_name, R.id.c2_amt, R.id.c2_prog, R.id.c2_sub),
        )
        val count = minOf(cardRows.size, cards?.length() ?: 0)
        views.setViewVisibility(R.id.tv_cards_empty, if (count == 0) View.VISIBLE else View.GONE)

        for (i in cardRows.indices) {
            val row = cardRows[i]
            if (i < count) {
                val c = cards!!.getJSONObject(i)
                val name = c.optString("name", "Cartão")
                val invText = c.optString("invoiceText", "R$ 0,00")
                val dueLabel = c.optString("dueLabel", "")
                val pct = c.optInt("limitPct", 0).coerceIn(0, 100)
                val sub = if (masked) {
                    if (dueLabel.isNotEmpty()) "Fatura $dueLabel" else "Limite oculto"
                } else {
                    val usedText = c.optString("usedText", "")
                    val limitText = c.optString("limitText", "")
                    if (dueLabel.isNotEmpty()) "Vence $dueLabel · $pct% do limite"
                    else if (limitText.isNotEmpty()) "$usedText de $limitText ($pct%)"
                    else "$pct% do limite"
                }

                views.setViewVisibility(row.container, View.VISIBLE)
                views.setTextViewText(row.name, name)
                views.setTextViewText(row.amt, WidgetUtils.maskIf(invText, masked, "••••"))
                views.setProgressBar(row.prog, 100, if (masked) 0 else pct, false)
                views.setTextViewText(row.sub, sub)
            } else {
                views.setViewVisibility(row.container, View.GONE)
            }
        }

        val vouchersText = snap?.optString("vouchersText", "R$ 0,00") ?: "R$ 0,00"
        val cashText = snap?.optString("cashText", "R$ 0,00") ?: "R$ 0,00"
        views.setTextViewText(R.id.tv_vouchers, "Vouchers: ${WidgetUtils.maskIf(vouchersText, masked, "••••")}")
        views.setTextViewText(R.id.tv_cash, "Dinheiro: ${WidgetUtils.maskIf(cashText, masked, "••••")}")

        mgr.updateAppWidget(widgetId, views)
    }

    private data class CardRow(
        val container: Int,
        val name: Int,
        val amt: Int,
        val prog: Int,
        val sub: Int,
    )
}
