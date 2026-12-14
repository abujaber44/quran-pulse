import ActivityKit
import ExpoModulesCore
import SwiftUI
#if canImport(AlarmKit)
import AlarmKit

@available(iOS 26.1, *)
struct AthanAlarmMetadata: AlarmMetadata {}
#endif

public class AthanAlarmModule: Module {
  public func definition() -> ModuleDefinition {
    Name("AthanAlarm")

    // Rings once, `seconds` from now. Returns "scheduled", "denied" or "unsupported".
    AsyncFunction("scheduleTest") { (seconds: Double, title: String, sound: String) async throws -> String in
      #if canImport(AlarmKit)
      if #available(iOS 26.1, *) {
        let manager = AlarmManager.shared
        var state = manager.authorizationState
        if state == .notDetermined {
          state = try await manager.requestAuthorization()
        }
        guard state == .authorized else { return "denied" }

        let alert = AlarmPresentation.Alert(title: LocalizedStringResource(String.LocalizationValue(title)))
        let attributes = AlarmAttributes<AthanAlarmMetadata>(
          presentation: AlarmPresentation(alert: alert),
          tintColor: .green
        )
        _ = try await manager.schedule(
          id: UUID(),
          configuration: .alarm(
            schedule: .fixed(Date().addingTimeInterval(seconds)),
            attributes: attributes,
            sound: .named(sound)
          )
        )
        return "scheduled"
      }
      #endif
      return "unsupported"
    }
  }
}
