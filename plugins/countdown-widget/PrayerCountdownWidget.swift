import ActivityKit
import SwiftUI
import WidgetKit

private let navy = Color(red: 0.06, green: 0.10, blue: 0.14)
private let gold = Color(red: 0.97, green: 0.79, blue: 0.36)
private let teal = Color(red: 0.36, green: 0.82, blue: 0.76)

private func timer(to date: Date) -> Text {
  Text(timerInterval: min(Date(), date)...date, countsDown: true)
}

private struct Logo: View {
  let size: CGFloat

  var body: some View {
    Image("Logo")
      .resizable()
      .scaledToFill()
      .frame(width: size, height: size)
      .clipShape(Circle())
  }
}

struct PrayerCountdownLiveActivity: Widget {
  var body: some WidgetConfiguration {
    ActivityConfiguration(for: PrayerCountdownAttributes.self) { context in
      // Lock Screen and banner. Once stale (2 minutes after the prayer) there is nothing to
      // show: iOS keeps the activity until the app removes it, so it empties itself.
      if context.isStale {
        Color.clear.frame(height: 1).activityBackgroundTint(.clear)
      } else {
        HStack(spacing: 12) {
          Logo(size: 48)
          VStack(alignment: .leading, spacing: 2) {
            Text("Quran Pulse").font(.caption.weight(.semibold)).foregroundStyle(teal)
            Text("Until \(context.attributes.prayerName)").font(.headline)
            Text(context.state.prayerDate, style: .time).font(.subheadline).opacity(0.7)
          }
          .foregroundStyle(.white)
          Spacer(minLength: 0)
          timer(to: context.state.prayerDate)
            .font(.system(size: 34, weight: .semibold, design: .rounded))
            .monospacedDigit()
            .foregroundStyle(gold)
            .multilineTextAlignment(.trailing)
            .frame(maxWidth: 118)
        }
        .padding(16)
        .activityBackgroundTint(navy)
        .activitySystemActionForegroundColor(.white)
      }
    } dynamicIsland: { context in
      DynamicIsland {
        DynamicIslandExpandedRegion(.leading) {
          if !context.isStale { Logo(size: 44) }
        }
        DynamicIslandExpandedRegion(.center) {
          if !context.isStale {
            VStack(spacing: 2) {
              Text("Quran Pulse").font(.caption.weight(.semibold)).foregroundStyle(teal)
              Text("Until \(context.attributes.prayerName)").font(.headline)
            }
          }
        }
        DynamicIslandExpandedRegion(.bottom) {
          if !context.isStale {
            timer(to: context.state.prayerDate)
              .font(.system(size: 30, weight: .semibold, design: .rounded))
              .monospacedDigit()
              .foregroundStyle(gold)
              .multilineTextAlignment(.center)
          }
        }
      } compactLeading: {
        if !context.isStale { Logo(size: 22) }
      } compactTrailing: {
        if !context.isStale {
          timer(to: context.state.prayerDate)
            .monospacedDigit()
            .foregroundStyle(gold)
            .multilineTextAlignment(.trailing)
            .frame(maxWidth: 52)
        }
      } minimal: {
        if !context.isStale { Logo(size: 22) }
      }
      .keylineTint(gold)
    }
  }
}

@main
struct PrayerCountdownWidgets: WidgetBundle {
  var body: some Widget {
    PrayerCountdownLiveActivity()
  }
}
