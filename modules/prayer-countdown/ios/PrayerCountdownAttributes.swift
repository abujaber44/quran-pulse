// Compiled into both the app and the widget extension (see plugins/withPrayerCountdownWidget.js)
import ActivityKit
import Foundation

@available(iOS 16.2, *)
struct PrayerCountdownAttributes: ActivityAttributes {
  struct ContentState: Codable, Hashable {
    var prayerDate: Date
  }

  var prayerName: String
}
