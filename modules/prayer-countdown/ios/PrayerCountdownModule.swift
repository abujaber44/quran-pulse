import ActivityKit
import ExpoModulesCore

// How long a countdown stays after its prayer. iOS cannot end a Live Activity at a set
// time while the app is not running, so this is when it goes stale (and the widget
// empties itself) and when the app removes it the next time it wakes.
private let lingerSeconds: TimeInterval = 120

public class PrayerCountdownModule: Module {
  public func definition() -> ModuleDefinition {
    Name("PrayerCountdown")

    // Scheduling a Live Activity ahead of time needs iOS 26
    Function("isSupported") { () -> Bool in
      if #available(iOS 26.0, *) { return true }
      return false
    }

    Function("isAllowed") { () -> Bool in
      if #available(iOS 26.0, *) { return ActivityAuthorizationInfo().areActivitiesEnabled }
      return false
    }

    // Shows the countdown to `prayerMs` from `startMs`, or at once if that has passed
    AsyncFunction("schedule") { (prayerName: String, startMs: Double, prayerMs: Double, alertTitle: String, alertBody: String) throws in
      guard #available(iOS 26.0, *) else { return }
      let prayerDate = Date(timeIntervalSince1970: prayerMs / 1000)
      let start = Date(timeIntervalSince1970: startMs / 1000)
      let attributes = PrayerCountdownAttributes(prayerName: prayerName)
      let content = ActivityContent(
        state: PrayerCountdownAttributes.ContentState(prayerDate: prayerDate),
        staleDate: prayerDate.addingTimeInterval(lingerSeconds)
      )

      if start <= Date() {
        _ = try Activity.request(attributes: attributes, content: content)
      } else {
        _ = try Activity.request(
          attributes: attributes,
          content: content,
          pushType: nil,
          style: .standard,
          alertConfiguration: AlertConfiguration(
            title: LocalizedStringResource(String.LocalizationValue(alertTitle)),
            body: LocalizedStringResource(String.LocalizationValue(alertBody)),
            sound: .default
          ),
          start: start
        )
      }
    }

    // Removes countdowns that have not appeared yet and those that stayed long enough after their prayer.
    // With `all`, removes the ones still counting down too.
    AsyncFunction("clear") { (all: Bool) async in
      guard #available(iOS 26.0, *) else { return }
      for activity in Activity<PrayerCountdownAttributes>.activities {
        if all || activity.activityState == .pending || activity.content.state.prayerDate.addingTimeInterval(lingerSeconds) <= Date() {
          await activity.end(nil, dismissalPolicy: .immediate)
        }
      }
    }

    // Prayer times (ms) that already have a countdown, waiting or showing
    Function("prayerTimes") { () -> [Double] in
      guard #available(iOS 26.0, *) else { return [] }
      return Activity<PrayerCountdownAttributes>.activities
        .filter { $0.activityState == .pending || $0.activityState == .active || $0.activityState == .stale }
        .map { $0.content.state.prayerDate.timeIntervalSince1970 * 1000 }
    }
  }
}
