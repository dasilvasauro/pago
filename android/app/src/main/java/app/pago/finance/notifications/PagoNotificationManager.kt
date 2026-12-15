package app.pago.finance.notifications

import android.Manifest
import android.annotation.SuppressLint
import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.media.AudioAttributes
import android.media.MediaPlayer
import android.media.RingtoneManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import app.pago.finance.MainActivity
import app.pago.finance.PagoStorage
import app.pago.finance.R
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale

object PagoNotificationManager {
    const val ACTION_DAILY_REMINDER = "app.pago.finance.ACTION_DAILY_REMINDER"
    const val ACTION_SNOOZE_REMINDER = "app.pago.finance.ACTION_SNOOZE_REMINDER"
    const val ACTION_SNOOZE_TRIGGER = "app.pago.finance.ACTION_SNOOZE_TRIGGER"

    private const val REQ_DAILY = 4101
    private const val REQ_SNOOZE = 4102
    private const val NOTIF_ID_SUMMARY = 7001
    private const val NOTIF_ID_TEST = 7099

    private var previewPlayer: MediaPlayer? = null

    fun ensureChannels(context: Context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        val attrs = AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_NOTIFICATION)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .build()

        for (sound in NotificationSound.values()) {
            val ch = NotificationChannel(sound.channelId, sound.channelName, sound.importance).apply {
                description = "Lembretes financeiros do Pago: vencimentos, faturas e acordos."
                if (sound == NotificationSound.SILENT) {
                    setSound(null, null)
                    enableVibration(false)
                } else {
                    setSound(sound.soundUri(context), attrs)
                    enableVibration(true)
                    vibrationPattern = longArrayOf(0, 140, 90, 180)
                }
            }
            nm.createNotificationChannel(ch)
        }
    }

    fun hasPermission(context: Context): Boolean {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            if (ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                return false
            }
        }
        return NotificationManagerCompat.from(context).areNotificationsEnabled()
    }

    fun scheduleDailyAlarm(context: Context) {
        ensureChannels(context)
        val settings = PagoStorage.getNotifSettings(context)
        val enabled = settings.optBoolean("on", false)
        val am = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        val pi = dailyPendingIntent(context)

        if (!enabled) {
            am.cancel(pi)
            return
        }

        val hour = settings.optInt("hour", 8).coerceIn(0, 23)
        val minute = settings.optInt("minute", 30).coerceIn(0, 59)

        val cal = Calendar.getInstance().apply {
            set(Calendar.HOUR_OF_DAY, hour)
            set(Calendar.MINUTE, minute)
            set(Calendar.SECOND, 0)
            set(Calendar.MILLISECOND, 0)
            if (timeInMillis <= System.currentTimeMillis() + 5_000L) {
                add(Calendar.DAY_OF_YEAR, 1)
            }
        }

        scheduleAt(am, cal.timeInMillis, pi)
    }

    fun scheduleSnooze(context: Context, minutes: Int = 60) {
        val am = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        val intent = Intent(context, ReminderReceiver::class.java).apply {
            action = ACTION_SNOOZE_TRIGGER
        }
        val pi = PendingIntent.getBroadcast(
            context,
            REQ_SNOOZE,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val triggerAt = System.currentTimeMillis() + minutes * 60_000L
        scheduleAt(am, triggerAt, pi)
        NotificationManagerCompat.from(context).cancel(NOTIF_ID_SUMMARY)
    }

    private fun scheduleAt(am: AlarmManager, triggerAtMillis: Long, pi: PendingIntent) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && !am.canScheduleExactAlarms()) {
                am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMillis, pi)
            } else {
                am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMillis, pi)
            }
        } catch (_: SecurityException) {
            am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMillis, pi)
        }
    }

    private fun dailyPendingIntent(context: Context): PendingIntent {
        val intent = Intent(context, ReminderReceiver::class.java).apply {
            action = ACTION_DAILY_REMINDER
        }
        return PendingIntent.getBroadcast(
            context,
            REQ_DAILY,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
    }

    fun previewSound(context: Context, soundKey: String) {
        val sound = NotificationSound.fromKey(soundKey)
        if (sound == NotificationSound.SILENT) return
        try {
            previewPlayer?.release()
            previewPlayer = null
            if (sound.rawResId != null) {
                val mp = MediaPlayer.create(context.applicationContext, sound.rawResId)
                previewPlayer = mp
                mp?.setOnCompletionListener {
                    it.release()
                    if (previewPlayer === it) previewPlayer = null
                }
                mp?.start()
            } else {
                val uri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION)
                RingtoneManager.getRingtone(context.applicationContext, uri)?.play()
            }
        } catch (_: Exception) {
            // Ignore audio playback errors on muted/restricted devices
        }
    }

    fun evaluateAndNotify(context: Context, isSnooze: Boolean = false) {
        ensureChannels(context)
        if (!hasPermission(context)) return

        val settings = PagoStorage.getNotifSettings(context)
        if (!settings.optBoolean("on", false)) return

        val todayIso = todayIso()
        if (!isSnooze && PagoStorage.getLastNotifiedDate(context) == todayIso) {
            scheduleDailyAlarm(context)
            return
        }

        val leadDays = settings.optInt("lead", 1).coerceIn(0, 14)
        val maskValues = settings.optBoolean("maskValues", false)
        val sound = NotificationSound.fromKey(settings.optString("sound", NotificationSound.CASH_REGISTER.key))
        val types = settings.optJSONObject("types") ?: JSONObject()

        val allowDue = types.optBoolean("due", true)
        val allowLate = types.optBoolean("late", true)
        val allowCardClose = types.optBoolean("cardClose", true)
        val allowCardDue = types.optBoolean("cardDue", true)
        val allowPlans = types.optBoolean("plans", true)
        val allowIncome = types.optBoolean("income", false)

        val maxDateIso = addDaysIso(todayIso, leadDays)
        val reminders = PagoStorage.getReminders(context)

        val matched = mutableListOf<JSONObject>()
        for (i in 0 until reminders.length()) {
            val item = reminders.optJSONObject(i) ?: continue
            val date = item.optString("date", "")
            val kind = item.optString("kind", "bill")
            val dir = item.optString("dir", "out")
            val isLate = date.isNotEmpty() && date < todayIso

            if (date.isEmpty() || date > maxDateIso) continue

            val include = when {
                kind == "card_close" -> allowCardClose && date >= todayIso
                dir == "in" -> allowIncome && date >= todayIso
                isLate -> allowLate
                kind == "invoice" -> allowCardDue
                kind == "plan" -> allowPlans
                else -> allowDue
            }
            if (include) matched.add(item)
        }

        if (matched.isEmpty()) {
            scheduleDailyAlarm(context)
            return
        }

        val lateItems = matched.filter { it.optString("date") < todayIso }
        val todayItems = matched.filter { it.optString("date") == todayIso }
        val soonItems = matched.filter { it.optString("date") > todayIso }

        val headline = when {
            lateItems.isNotEmpty() && todayItems.isNotEmpty() ->
                "${lateItems.size} em atraso e ${todayItems.size} vencendo hoje"
            lateItems.isNotEmpty() ->
                if (lateItems.size == 1) "1 conta em atraso" else "${lateItems.size} contas em atraso"
            todayItems.isNotEmpty() ->
                if (todayItems.size == 1) "1 compromisso hoje" else "${todayItems.size} compromissos hoje"
            else ->
                if (soonItems.size == 1) "1 vencimento próximo" else "${soonItems.size} vencimentos próximos"
        }

        val lines = mutableListOf<String>()
        for (item in lateItems.take(4)) {
            lines.add(formatLine("Atrasado", item, maskValues))
        }
        for (item in todayItems.take(4)) {
            val tag = when {
                item.optString("kind") == "card_close" -> "Fecha hoje"
                item.optString("dir") == "in" -> "Receber hoje"
                else -> "Hoje"
            }
            lines.add(formatLine(tag, item, maskValues))
        }
        for (item in soonItems.take(4)) {
            val d = item.optString("dayLabel", item.optString("date"))
            val tag = if (item.optString("kind") == "card_close") "Fecha $d" else d
            lines.add(formatLine(tag, item, maskValues))
        }

        val primaryPayable = (lateItems + todayItems + soonItems)
            .firstOrNull { it.optString("kind") != "card_close" && it.optString("id").isNotEmpty() }

        val openAction = if (primaryPayable != null && matched.size == 1) {
            "open_pay:${primaryPayable.optString("id")}"
        } else {
            "open_planejar"
        }

        postNotification(
            context = context,
            notifId = NOTIF_ID_SUMMARY,
            sound = sound,
            title = "Pago · $headline",
            summaryText = lines.firstOrNull() ?: "Confira seus vencimentos no Pago.",
            lines = lines,
            openAction = openAction,
            payAction = primaryPayable?.let { "open_pay:${it.optString("id")}" },
            showSnooze = true,
        )

        if (!isSnooze) {
            PagoStorage.setLastNotifiedDate(context, todayIso)
        }
        scheduleDailyAlarm(context)
    }

    fun sendTestNotification(context: Context, soundKey: String, maskValues: Boolean) {
        ensureChannels(context)
        if (!hasPermission(context)) return
        val sound = NotificationSound.fromKey(soundKey)
        val amt1 = if (maskValues) "••••" else "R$ 189,90"
        val amt2 = if (maskValues) "••••" else "R$ 1.240,00"
        postNotification(
            context = context,
            notifId = NOTIF_ID_TEST,
            sound = sound,
            title = "Pago · Teste de alerta financeiro",
            summaryText = "Hoje: Energia elétrica ($amt1)",
            lines = listOf(
                "Hoje · Energia elétrica · $amt1",
                "Amanhã · Fatura do cartão · $amt2",
                "Som ativo: ${sound.channelName.substringAfter("· ").trim()}",
            ),
            openAction = "open_planejar",
            payAction = "open_planejar",
            showSnooze = false,
        )
    }

    private fun formatLine(prefix: String, item: JSONObject, maskValues: Boolean): String {
        val title = item.optString("title", "Compromisso")
        val amount = item.optString("amountText", "")
        val prio = when (item.optString("priority", "")) {
            "essential" -> "[Essencial] "
            "important" -> "[Importante] "
            else -> ""
        }
        val amtPart = when {
            amount.isEmpty() -> ""
            maskValues -> " · ••••"
            else -> " · $amount"
        }
        return "$prefix · $prio$title$amtPart"
    }

    @SuppressLint("MissingPermission")
    private fun postNotification(
        context: Context,
        notifId: Int,
        sound: NotificationSound,
        title: String,
        summaryText: String,
        lines: List<String>,
        openAction: String,
        payAction: String?,
        showSnooze: Boolean,
    ) {
        val contentIntent = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP
            putExtra(MainActivity.EXTRA_PAGO_ACTION, openAction)
        }
        val contentPi = PendingIntent.getActivity(
            context,
            notifId,
            contentIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )

        val style = NotificationCompat.InboxStyle()
            .setBigContentTitle(title)
            .setSummaryText("Pago · Lembretes financeiros")
        lines.take(6).forEach { style.addLine(it) }

        val builder = NotificationCompat.Builder(context, sound.channelId)
            .setSmallIcon(R.drawable.ic_stat_pago)
            .setColor(ContextCompat.getColor(context, R.color.pago_indigo))
            .setContentTitle(title)
            .setContentText(summaryText)
            .setStyle(style)
            .setContentIntent(contentPi)
            .setAutoCancel(true)
            .setCategory(NotificationCompat.CATEGORY_REMINDER)
            .setPriority(
                if (sound == NotificationSound.SILENT) NotificationCompat.PRIORITY_LOW
                else NotificationCompat.PRIORITY_HIGH
            )

        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            val uri = sound.soundUri(context)
            if (uri != null) builder.setSound(uri) else builder.setSilent(true)
        }

        if (payAction != null) {
            val payIntent = Intent(context, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP
                putExtra(MainActivity.EXTRA_PAGO_ACTION, payAction)
            }
            val payPi = PendingIntent.getActivity(
                context,
                notifId + 100,
                payIntent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
            )
            builder.addAction(0, "Pagar agora", payPi)
        }

        if (showSnooze) {
            val snoozeIntent = Intent(context, ReminderReceiver::class.java).apply {
                action = ACTION_SNOOZE_REMINDER
            }
            val snoozePi = PendingIntent.getBroadcast(
                context,
                notifId + 200,
                snoozeIntent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
            )
            builder.addAction(0, "Adiar 1h", snoozePi)
        }

        NotificationManagerCompat.from(context).notify(notifId, builder.build())
    }

    private fun todayIso(): String =
        SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date())

    private fun addDaysIso(iso: String, days: Int): String {
        val sdf = SimpleDateFormat("yyyy-MM-dd", Locale.US)
        val cal = Calendar.getInstance()
        cal.time = sdf.parse(iso) ?: Date()
        cal.add(Calendar.DAY_OF_YEAR, days)
        return sdf.format(cal.time)
    }
}
