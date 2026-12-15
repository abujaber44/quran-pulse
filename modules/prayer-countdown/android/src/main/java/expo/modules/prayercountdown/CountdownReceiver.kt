package expo.modules.prayercountdown

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/** Fires when a countdown is due to appear. */
class CountdownReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    val prayerMs = intent.getLongExtra(CountdownStore.EXTRA_PRAYER_MS, 0L)
    CountdownStore.load(context).firstOrNull { it.prayerMs == prayerMs }?.let { CountdownStore.post(context, it) }
  }
}

/** Alarms are lost on restart and app update, so arm what is still due again. */
class CountdownBootReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    val entries = CountdownStore.live(context)
    CountdownStore.save(context, entries)
    entries.forEach { CountdownStore.arm(context, it) }
  }
}
