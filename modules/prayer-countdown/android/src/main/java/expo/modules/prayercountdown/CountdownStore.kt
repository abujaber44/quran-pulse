package expo.modules.prayercountdown

import android.app.AlarmManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import org.json.JSONArray
import org.json.JSONObject

/** One countdown: shown from [startMs] until [prayerMs]. */
data class Countdown(
  val prayerMs: Long,
  val startMs: Long,
  val title: String,
  val body: String,
)

/**
 * Countdowns waiting or showing, kept on disk so they can be armed again after a
 * restart or an app update. Android has no list of them to ask, unlike iOS.
 */
object CountdownStore {
  private const val PREFS = "prayer_countdown"
  private const val KEY = "entries"
  const val CHANNEL_ID = "prayer-countdown-live"
  const val EXTRA_PRAYER_MS = "prayerMs"

  fun load(context: Context): List<Countdown> {
    val raw = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY, null) ?: return emptyList()
    return try {
      val array = JSONArray(raw)
      (0 until array.length()).map {
        val o = array.getJSONObject(it)
        Countdown(o.getLong("prayerMs"), o.getLong("startMs"), o.getString("title"), o.getString("body"))
      }
    } catch (_: Exception) {
      emptyList()
    }
  }

  fun save(context: Context, entries: List<Countdown>) {
    val array = JSONArray()
    entries.forEach {
      array.put(
        JSONObject().put("prayerMs", it.prayerMs).put("startMs", it.startMs).put("title", it.title).put("body", it.body)
      )
    }
    context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(KEY, array.toString()).apply()
  }

  /** Entries whose prayer has not passed yet. */
  fun live(context: Context): List<Countdown> = load(context).filter { it.prayerMs > System.currentTimeMillis() }

  private fun id(prayerMs: Long): Int = (prayerMs / 60_000L).toInt()

  private fun alarmIntent(context: Context, prayerMs: Long): PendingIntent =
    PendingIntent.getBroadcast(
      context,
      id(prayerMs),
      Intent(context, CountdownReceiver::class.java).putExtra(EXTRA_PRAYER_MS, prayerMs),
      PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
    )

  /** Show now if the start has passed, otherwise wait for it with an alarm. */
  fun arm(context: Context, entry: Countdown) {
    val now = System.currentTimeMillis()
    if (entry.prayerMs <= now) return
    if (entry.startMs <= now) {
      post(context, entry)
      return
    }
    val alarms = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
    val pending = alarmIntent(context, entry.prayerMs)
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S || alarms.canScheduleExactAlarms()) {
      alarms.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, entry.startMs, pending)
    } else {
      alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, entry.startMs, pending)
    }
  }

  fun disarm(context: Context, entry: Countdown, dismiss: Boolean) {
    (context.getSystemService(Context.ALARM_SERVICE) as AlarmManager).cancel(alarmIntent(context, entry.prayerMs))
    if (dismiss) (context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager).cancel(id(entry.prayerMs))
  }

  fun post(context: Context, entry: Countdown) {
    val now = System.currentTimeMillis()
    if (entry.prayerMs <= now) return
    val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    if (manager.getNotificationChannel(CHANNEL_ID) == null) {
      manager.createNotificationChannel(
        NotificationChannel(CHANNEL_ID, "Prayer countdown", NotificationManager.IMPORTANCE_LOW).apply {
          description = "Counts down to the next prayer"
          setSound(null, null)
          enableVibration(false)
          lockscreenVisibility = Notification.VISIBILITY_PUBLIC
        }
      )
    }

    val open = context.packageManager.getLaunchIntentForPackage(context.packageName)?.let {
      PendingIntent.getActivity(context, 0, it, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    }
    val icon = context.resources.getIdentifier("notification_icon", "drawable", context.packageName)
      .takeIf { it != 0 } ?: context.applicationInfo.icon

    val builder = Notification.Builder(context, CHANNEL_ID)
      .setSmallIcon(icon)
      // Samsung draws the countdown right against the title, so leave a gap.
      // An em space, which works for right-to-left titles too.
      .setContentTitle("${entry.title}\u2003")
      .setContentText(entry.body)
      .setColor(0xFF27AE60.toInt())
      .setOngoing(true)
      .setOnlyAlertOnce(true)
      .setVisibility(Notification.VISIBILITY_PUBLIC)
      .setShowWhen(true)
      .setWhen(entry.prayerMs)
      .setUsesChronometer(true)
      .setChronometerCountDown(true)
      // Gone when the prayer time arrives
      .setTimeoutAfter(entry.prayerMs - now)
    if (open != null) builder.setContentIntent(open)
    // Android 16 Live Update: status bar chip, Lock Screen and Now Bar
    if (Build.VERSION.SDK_INT >= 36) builder.setRequestPromotedOngoing(true)

    manager.notify(id(entry.prayerMs), builder.build())
  }
}
