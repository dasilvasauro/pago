package app.pago.finance.widgets

import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.Context
import android.widget.RemoteViews
import app.pago.finance.R

class QuickAddWidgetProvider : AppWidgetProvider() {

    override fun onUpdate(context: Context, appWidgetManager: AppWidgetManager, appWidgetIds: IntArray) {
        for (id in appWidgetIds) {
            val views = RemoteViews(context.packageName, R.layout.widget_quick_add)
            views.setOnClickPendingIntent(R.id.btn_quick_out, WidgetUtils.openAppIntent(context, "open_novo_saida", 3001))
            views.setOnClickPendingIntent(R.id.btn_quick_in, WidgetUtils.openAppIntent(context, "open_novo_entrada", 3002))
            views.setOnClickPendingIntent(R.id.btn_quick_pix, WidgetUtils.openAppIntent(context, "open_novo_pix", 3003))
            views.setOnClickPendingIntent(R.id.btn_quick_calc, WidgetUtils.openAppIntent(context, "open_calc", 3004))
            appWidgetManager.updateAppWidget(id, views)
        }
    }
}
