package expo.modules.prayercountdown

import android.app.NotificationManager
import android.content.Context
import android.os.Build
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Same calls as the iPhone module. Android 16 and newer show the countdown as a
 * Live Update; older versions are not supported.
 */
class PrayerCountdownModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("PrayerCountdown")

    Function("isSupported") { Build.VERSION.SDK_INT >= 36 }

    Function("isAllowed") {
      if (Build.VERSION.SDK_INT < 36) {
        false
      } else {
        val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        manager.areNotificationsEnabled() && manager.canPostPromotedNotifications()
      }
    }

    // Shows the countdown to `prayerMs` from `startMs`, or at once if that has passed
    AsyncFunction("schedule") { _: String, startMs: Double, prayerMs: Double, alertTitle: String, alertBody: String ->
      if (Build.VERSION.SDK_INT < 36) return@AsyncFunction
      val entry = Countdown(prayerMs.toLong(), startMs.toLong(), alertTitle, alertBody)
      val others = CountdownStore.live(context).filter { it.prayerMs != entry.prayerMs }
      CountdownStore.save(context, others + entry)
      CountdownStore.arm(context, entry)
    }

    // Removes countdowns that have not appeared yet and those whose prayer has passed.
    // With `all`, removes the ones still showing too.
    AsyncFunction("clear") { all: Boolean ->
      val now = System.currentTimeMillis()
      val keep = mutableListOf<Countdown>()
      for (entry in CountdownStore.load(context)) {
        val showing = entry.startMs <= now && entry.prayerMs > now
        if (showing && !all) {
          keep.add(entry)
        } else {
          CountdownStore.disarm(context, entry, dismiss = all || entry.prayerMs <= now)
        }
      }
      CountdownStore.save(context, keep)
    }

    // Prayer times (ms) that already have a countdown, waiting or showing
    Function("prayerTimes") { CountdownStore.live(context).map { it.prayerMs.toDouble() } }
  }
}
