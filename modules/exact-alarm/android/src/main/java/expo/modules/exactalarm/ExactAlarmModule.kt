package expo.modules.exactalarm

import android.app.AlarmManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class ExactAlarmModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("ExactAlarmModule")

    AsyncFunction<Boolean>("canScheduleExactAlarms") {
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
        true
      } else {
        val alarmManager = context.getSystemService(Context.ALARM_SERVICE) as? AlarmManager
        alarmManager?.canScheduleExactAlarms() == true
      }
    }

    AsyncFunction<Boolean>("openExactAlarmSettings") {
      // Some devices lack the exact alarm screen, so fall back to the app's settings page
      openSettings(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM) ||
        openSettings(Settings.ACTION_APPLICATION_DETAILS_SETTINGS)
    }

    AsyncFunction<Boolean>("isIgnoringBatteryOptimizations") {
      val powerManager = context.getSystemService(Context.POWER_SERVICE) as? PowerManager
      powerManager?.isIgnoringBatteryOptimizations(context.packageName) == true
    }
  }

  private fun openSettings(action: String): Boolean =
    try {
      context.startActivity(
        Intent(action).apply {
          data = Uri.parse("package:${context.packageName}")
          addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
      )
      true
    } catch (_: Exception) {
      false
    }
}
