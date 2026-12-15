package app.pago.finance.notifications

import android.app.NotificationManager
import android.content.Context
import android.media.RingtoneManager
import android.net.Uri
import app.pago.finance.R

enum class NotificationSound(
    val key: String,
    val channelId: String,
    val channelName: String,
    val rawResId: Int?,
    val importance: Int,
) {
    CASH_REGISTER(
        key = "cash_register",
        channelId = "pago_alerts_cash_register_v1",
        channelName = "Alertas Pago · Caixa registradora",
        rawResId = R.raw.pago_cash_register,
        importance = NotificationManager.IMPORTANCE_HIGH,
    ),
    COINS(
        key = "coins",
        channelId = "pago_alerts_coins_v1",
        channelName = "Alertas Pago · Moedas",
        rawResId = R.raw.pago_coins,
        importance = NotificationManager.IMPORTANCE_HIGH,
    ),
    CLEAR_BELL(
        key = "clear_bell",
        channelId = "pago_alerts_clear_bell_v1",
        channelName = "Alertas Pago · Sino nítido",
        rawResId = R.raw.pago_clear_bell,
        importance = NotificationManager.IMPORTANCE_HIGH,
    ),
    CLEAN_TONE(
        key = "clean_tone",
        channelId = "pago_alerts_clean_tone_v1",
        channelName = "Alertas Pago · Toque limpo",
        rawResId = R.raw.pago_clean_tone,
        importance = NotificationManager.IMPORTANCE_HIGH,
    ),
    SYSTEM(
        key = "system",
        channelId = "pago_alerts_system_v1",
        channelName = "Alertas Pago · Padrão do celular",
        rawResId = null,
        importance = NotificationManager.IMPORTANCE_HIGH,
    ),
    SILENT(
        key = "silent",
        channelId = "pago_alerts_silent_v1",
        channelName = "Alertas Pago · Silencioso",
        rawResId = null,
        importance = NotificationManager.IMPORTANCE_LOW,
    );

    fun soundUri(context: Context): Uri? {
        return when {
            this == SILENT -> null
            rawResId != null -> Uri.parse("android.resource://${context.packageName}/$rawResId")
            else -> RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION)
        }
    }

    companion object {
        fun fromKey(key: String?): NotificationSound =
            values().firstOrNull { it.key == key } ?: CASH_REGISTER
    }
}
