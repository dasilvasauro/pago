package app.pago.finance.widgets

import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.Context
import android.content.Intent
import android.view.View
import android.widget.RemoteViews
import androidx.core.content.ContextCompat
import app.pago.finance.PagoStorage
import app.pago.finance.R

class UpcomingWidgetProvider : AppWidgetProvider() {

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
        val views = RemoteViews(context.packageName, R.layout.widget_upcoming)
        val snap = PagoStorage.getSnapshot(context)
        val masked = PagoStorage.isWidgetMasked(context)

        views.setImageViewResource(R.id.btn_toggle_mask, if (masked) R.drawable.ic_eye_closed else R.drawable.ic_eye_open)
        views.setOnClickPendingIntent(R.id.widget_root, WidgetUtils.openAppIntent(context, "open_planejar", 2001))
        views.setOnClickPendingIntent(
            R.id.btn_toggle_mask,
            WidgetUtils.broadcastIntent(context, UpcomingWidgetProvider::class.java, WidgetUtils.ACTION_TOGGLE_MASK, 2002)
        )

        val rows = listOf(
            RowIds(R.id.row_1, R.id.r1_title, R.id.r1_sub, R.id.r1_amt, R.id.r1_pay, 2101),
            RowIds(R.id.row_2, R.id.r2_title, R.id.r2_sub, R.id.r2_amt, R.id.r2_pay, 2102),
            RowIds(R.id.row_3, R.id.r3_title, R.id.r3_sub, R.id.r3_amt, R.id.r3_pay, 2103),
        )

        val lateCount = snap?.optInt("lateCount", 0) ?: 0
        val lateTotalText = snap?.optString("lateTotalText", "") ?: ""
        if (lateCount > 0) {
            val badge = if (masked) {
                "$lateCount em atraso"
            } else {
                "$lateCount em atraso · $lateTotalText"
            }
            views.setTextViewText(R.id.tv_late_badge, badge)
            views.setViewVisibility(R.id.tv_late_badge, View.VISIBLE)
        } else {
            views.setViewVisibility(R.id.tv_late_badge, View.GONE)
        }

        val upcoming = snap?.optJSONArray("upcoming")
        val count = minOf(rows.size, upcoming?.length() ?: 0)

        if (count == 0) {
            views.setViewVisibility(R.id.tv_empty, View.VISIBLE)
            views.setTextViewText(
                R.id.tv_empty,
                if (snap == null) "Abra o Pago para carregar vencimentos" else "Nada vencendo nos próximos 10 dias"
            )
            rows.forEach { views.setViewVisibility(it.container, View.GONE) }
        } else {
            views.setViewVisibility(R.id.tv_empty, View.GONE)
            for (i in rows.indices) {
                val r = rows[i]
                if (i < count) {
                    val item = upcoming!!.getJSONObject(i)
                    val id = item.optString("id", "")
                    val title = item.optString("title", "Conta")
                    val dueLabel = item.optString("dueLabel", "")
                    val amtText = item.optString("amountText", "R$ 0,00")
                    val isLate = item.optBoolean("isLate", false)
                    val isIn = item.optString("dir", "out") == "in"

                    views.setViewVisibility(r.container, View.VISIBLE)
                    views.setTextViewText(r.title, title)
                    views.setTextViewText(r.sub, dueLabel)
                    views.setTextColor(
                        r.sub,
                        ContextCompat.getColor(context, if (isLate) R.color.pago_neg else R.color.pago_muted)
                    )
                    views.setTextViewText(r.amt, WidgetUtils.maskIf(amtText, masked, "••••"))
                    views.setTextColor(
                        r.amt,
                        ContextCompat.getColor(context, if (!masked && isIn) R.color.pago_pos else R.color.pago_text)
                    )
                    views.setTextViewText(r.payBtn, if (isIn) "Receber" else "Pagar")
                    val action = if (id.isNotEmpty()) "open_pay:$id" else "open_planejar"
                    views.setOnClickPendingIntent(r.payBtn, WidgetUtils.openAppIntent(context, action, r.reqCode))
                } else {
                    views.setViewVisibility(r.container, View.GONE)
                }
            }
        }

        mgr.updateAppWidget(widgetId, views)
    }

    private data class RowIds(
        val container: Int,
        val title: Int,
        val sub: Int,
        val amt: Int,
        val payBtn: Int,
        val reqCode: Int,
    )
}
