import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

// Android used to schedule a plain "30 minutes to go" notification before each prayer.
// The countdown (liveCountdownService) replaced it; this removes what older versions
// left behind.
const LEGACY_REMINDER_PREFIX = 'prayer-reminder-30m-';
const LEGACY_CHANNEL_ID = 'prayer-countdown-v1';

export async function removeLegacyPrePrayerReminders(): Promise<void> {
  if (Platform.OS !== 'android') return;

  const scheduled = await Notifications.getAllScheduledNotificationsAsync();
  for (const { identifier } of scheduled) {
    if (identifier.startsWith(LEGACY_REMINDER_PREFIX)) {
      await Notifications.cancelScheduledNotificationAsync(identifier);
    }
  }
  await Notifications.deleteNotificationChannelAsync(LEGACY_CHANNEL_ID);
}
