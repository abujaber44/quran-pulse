import ActivityKit
import ExpoModulesCore
import SwiftUI
#if canImport(AlarmKit)
import AlarmKit

@available(iOS 26.1, *)
struct AthanAlarmMetadata: AlarmMetadata {}

@available(iOS 26.1, *)
private func permissionName(_ state: AlarmManager.AuthorizationState) -> String {
  switch state {
  case .authorized: return "authorized"
  case .notDetermined: return "notDetermined"
  default: return "denied"
  }
}
#endif

public class AthanAlarmModule: Module {
  public func definition() -> ModuleDefinition {
    Name("AthanAlarm")

    Function("isSupported") { () -> Bool in
      #if canImport(AlarmKit)
      if #available(iOS 26.1, *) { return true }
      #endif
      return false
    }

    // "authorized", "denied", "notDetermined" or "unsupported"
    Function("permission") { () -> String in
      #if canImport(AlarmKit)
      if #available(iOS 26.1, *) { return permissionName(AlarmManager.shared.authorizationState) }
      #endif
      return "unsupported"
    }

    AsyncFunction("requestPermission") { () async throws -> String in
      #if canImport(AlarmKit)
      if #available(iOS 26.1, *) {
        return permissionName(try await AlarmManager.shared.requestAuthorization())
      }
      #endif
      return "unsupported"
    }

    // Rings once at `epochMs`
    AsyncFunction("schedule") { (epochMs: Double, title: String, sound: String) async throws in
      #if canImport(AlarmKit)
      if #available(iOS 26.1, *) {
        let alert = AlarmPresentation.Alert(title: LocalizedStringResource(String.LocalizationValue(title)))
        let attributes = AlarmAttributes<AthanAlarmMetadata>(
          presentation: AlarmPresentation(alert: alert),
          tintColor: .green
        )
        _ = try await AlarmManager.shared.schedule(
          id: UUID(),
          configuration: .alarm(
            schedule: .fixed(Date(timeIntervalSince1970: epochMs / 1000)),
            attributes: attributes,
            sound: .named(sound)
          )
        )
      }
      #endif
    }

    // Cancels alarms that are still waiting. One that is ringing is left alone,
    // so opening the app during the athan does not cut it off.
    AsyncFunction("cancelPending") { () throws in
      #if canImport(AlarmKit)
      if #available(iOS 26.1, *) {
        for alarm in try AlarmManager.shared.alarms where alarm.state == .scheduled {
          try AlarmManager.shared.cancel(id: alarm.id)
        }
      }
      #endif
    }

    Function("pendingCount") { () -> Int in
      #if canImport(AlarmKit)
      if #available(iOS 26.1, *) {
        return ((try? AlarmManager.shared.alarms) ?? []).filter { $0.state == .scheduled }.count
      }
      #endif
      return 0
    }
  }
}
