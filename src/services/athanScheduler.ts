// Athan scheduling, independent of any screen. It used to run only when Prayer
// Times was opened, so the athan stopped a week after the last visit.
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import {
  ATHAN_CHANNEL_ID,
  ATHAN_DUA,
  ATHAN_IOS_SOUND,
  ATHAN_NOTIFICATION_ID_PREFIX,
  ATHAN_NOTIFICATION_TITLE_PREFIX,
  ATHAN_EARLY_REMINDER_ID,
  ATHAN_REFRESH_REMINDER_ID,
  EARLY_REMINDER_DAYS,
  ATHAN_REMINDER_CHANNEL_ID,
  ATHAN_SCHEDULE_WINDOW_DAYS,
  STALE_ATHAN_CHANNEL_IDS,
  buildAthanNotificationId,
} from '../utils/athanNotifications';
import {
  cancelAthanAlarms,
  scheduleAthanAlarm,
  shouldRingAthanAsAlarm,
} from './athanAlarmService';
import { scheduleLiveCountdowns } from './liveCountdownService';
import { logRefresh } from './refreshLog';
import { removeLegacyPrePrayerReminders } from './legacyReminders';
import {
  PRAYER_NAMES,
  fetchPrayerScheduleWindow,
  getCalculationMethod,
  prayerInstant,
  dateKeyToLocalDate,
  saveAthanDebugTrace,
  type AthanDebugTrace,
  type PrayerName,
  type PrayerScheduleDay,
} from './prayerTimesService';

export const CITY_STORAGE_KEY = 'prayer_city';
export const PRAYER_PREFS_KEY = 'prayer_athan_prefs';

export interface AthanPrayer {
  name: string;
  enabled: boolean;
}

export async function setupAthanNotificationChannels(): Promise<void> {
  if (Platform.OS !== 'android') return;

  // Remove superseded athan channels (created by older builds, possibly with a
  // broken sound URI) so only the current one appears in Android settings.
  for (const staleId of STALE_ATHAN_CHANNEL_IDS) {
    await Notifications.deleteNotificationChannelAsync(staleId).catch(() => {});
  }

  await Notifications.setNotificationChannelAsync(ATHAN_CHANNEL_ID, {
    name: 'Athan Alerts',
    description: 'Prayer time notifications with Athan sound',
    importance: Notifications.AndroidImportance.MAX,
    vibrationPattern: [0, 250, 250, 250],
    lightColor: '#27ae60',
    enableLights: true,
    enableVibrate: true,
    lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
    sound: 'athan_v2.mp3',
  });

  await Notifications.setNotificationChannelAsync(ATHAN_REMINDER_CHANNEL_ID, {
    name: 'Athan Schedule Reminders',
    description: 'Reminder to open Quran Pulse and schedule the next 7 days of athan',
    importance: Notifications.AndroidImportance.HIGH,
    vibrationPattern: [0, 180, 120, 180],
    lightColor: '#27ae60',
    enableLights: true,
    enableVibrate: true,
    lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
  });
}

// Runs go one at a time, and a queued run is skipped once a newer one exists,
// so two callers can never interleave their cancels and schedules.
let queue: Promise<void> = Promise.resolve();
let latestRun = 0;

function enqueue(job: (isStale: () => boolean) => Promise<void>): Promise<void> {
  const run = ++latestRun;
  const isStale = () => run !== latestRun;
  queue = queue
    .then(() => (isStale() ? undefined : job(isStale)))
    .catch((error) => console.error('Athan scheduling failed:', error));
  return queue;
}

export function scheduleAthan(prayers: AthanPrayer[], days: PrayerScheduleDay[]): Promise<void> {
  const snapshot = prayers.map(({ name, enabled }) => ({ name, enabled }));
  return enqueue((isStale) => replaceAthanNotifications(snapshot, days, isStale));
}

/**
 * Re-schedule the coming week from what the user saved. Called when the app
 * opens or returns to the foreground. Does nothing until a city has been chosen
 * and notifications allowed; asking for those stays with the screens.
 */
export function refreshAthanSchedule(): Promise<void> {
  return enqueue(async (isStale) => {
    const { status } = await Notifications.getPermissionsAsync();
    if (status !== 'granted') return void (await logRefresh('Refresh skipped: notifications are not allowed'));

    const city = await AsyncStorage.getItem(CITY_STORAGE_KEY);
    if (!city) return void (await logRefresh('Refresh skipped: no city saved'));
    const savedPrefs = await AsyncStorage.getItem(PRAYER_PREFS_KEY);
    const prefs: Record<string, boolean> = savedPrefs ? JSON.parse(savedPrefs) : {};
    const prayers = PRAYER_NAMES.map((name) => ({ name, enabled: prefs[name] ?? true }));

    let days: PrayerScheduleDay[];
    try {
      ({ days } = await fetchPrayerScheduleWindow(
        city,
        await getCalculationMethod(),
        new Date(),
        ATHAN_SCHEDULE_WINDOW_DAYS,
      ));
    } catch (error) {
      await logRefresh(`Refresh failed: could not get prayer times (${error instanceof Error ? error.message : String(error)})`);
      throw error;
    }
    // Keep what is already scheduled rather than cancel it with nothing to add
    if (days.length === 0) return void (await logRefresh('Refresh skipped: no prayer times came back (offline?), kept what was scheduled'));
    if (isStale()) return;
    await logRefresh(`Refresh started: ${days.length} days of prayer times`);

    await setupAthanNotificationChannels();
    await replaceAthanNotifications(prayers, days, isStale);

    await removeLegacyPrePrayerReminders().catch((error) => console.warn('Failed to remove old reminders:', error));
  });
}

async function cancelAthanNotifications(): Promise<void> {
  const scheduled = await Notifications.getAllScheduledNotificationsAsync();
  const ids = scheduled
    .filter(({ identifier, content }) => {
      const title = typeof content.title === 'string' ? content.title : '';
      const source = content.data?.source;
      return (
        identifier.startsWith(ATHAN_NOTIFICATION_ID_PREFIX) ||
        identifier === ATHAN_REFRESH_REMINDER_ID ||
        source === 'athan' ||
        source === 'athan-refresh-reminder' ||
        title.startsWith(ATHAN_NOTIFICATION_TITLE_PREFIX)
      );
    })
    .map((n) => n.identifier);

  for (const id of ids) {
    try {
      await Notifications.cancelScheduledNotificationAsync(id);
    } catch (error) {
      console.warn(`Failed to cancel scheduled notification ${id}:`, error);
    }
  }
}

const dateTrigger = (date: Date, channelId: string): Notifications.NotificationTriggerInput => ({
  type: Notifications.SchedulableTriggerInputTypes.DATE,
  date,
  ...(Platform.OS === 'android' ? { channelId } : {}),
});

/** What every athan notification carries. The diagnostics sound test sends the same. */
export function athanContent(prayerName: string): Notifications.NotificationContentInput {
  return {
    title: `${ATHAN_NOTIFICATION_TITLE_PREFIX} ${prayerName}`,
    body: `🕌 ${ATHAN_DUA}`,
    priority: Notifications.AndroidNotificationPriority.HIGH,
    vibrate: [0, 250, 250, 250],
    data: { source: 'athan', prayerName },
    // iOS has no channels, so the sound is set per notification (a 29s clip;
    // see ATHAN_IOS_SOUND). On Android it comes from the channel: setting it
    // here too throws and silently drops every athan.
    ...(Platform.OS === 'ios' ? { sound: ATHAN_IOS_SOUND, interruptionLevel: 'timeSensitive' as const } : {}),
  };
}

async function replaceAthanNotifications(
  prayers: AthanPrayer[],
  days: PrayerScheduleDay[],
  isStale: () => boolean,
): Promise<void> {
  const trace: AthanDebugTrace = {
    ranAt: Date.now(),
    attempted: 0,
    succeeded: 0,
    failed: 0,
    errors: [],
    outerError: null,
  };

  try {
    // Both kinds, whichever is in use now, so switching never leaves a double athan
    await cancelAthanNotifications();
    await cancelAthanAlarms().catch((error) => console.warn('Failed to cancel athan alarms:', error));
    if (days.length === 0 || isStale()) return;

    const asAlarm = await shouldRingAthanAsAlarm();
    const now = new Date();
    const upcoming: { name: string; date: Date }[] = [];
    for (const prayer of prayers) {
      if (!prayer.enabled) continue;

      for (const day of days) {
        if (isStale()) return;
        const date = prayerInstant(day, prayer.name as PrayerName);
        if (!date || date <= now) continue;

        upcoming.push({ name: prayer.name, date });
        trace.attempted += 1;
        try {
          const content = athanContent(prayer.name);

          if (asAlarm) {
            try {
              await scheduleAthanAlarm(date, content.title as string, ATHAN_IOS_SOUND);
              trace.succeeded += 1;
              continue;
            } catch (error) {
              // iOS limits how many alarms an app may hold. A notification is
              // better than no athan.
              console.warn(`No alarm for ${prayer.name}, sending a notification:`, error);
            }
          }

          await Notifications.scheduleNotificationAsync({
            identifier: buildAthanNotificationId(prayer.name, date),
            content,
            trigger: dateTrigger(date, ATHAN_CHANNEL_ID),
          });
          trace.succeeded += 1;
        } catch (error) {
          trace.failed += 1;
          const message = error instanceof Error ? error.message : String(error);
          trace.errors = [...trace.errors, `${prayer.name} @ ${date.toISOString()}: ${message}`].slice(-8);
          console.error(`Failed to schedule ${prayer.name} on ${date.toISOString()}:`, error);
        }
      }
    }

    // Never let the countdown get in the way of the athan
    await scheduleLiveCountdowns(upcoming).catch((error) => console.warn('Failed to schedule countdowns:', error));

    // 9am on the last scheduled day, to ask for the app to be opened again
    const reminderDate = dateKeyToLocalDate(days[days.length - 1].dateKey, 9, 0);
    if (reminderDate <= now) reminderDate.setDate(reminderDate.getDate() + 1);

    // iPhone only queues about a day of countdowns, so ask sooner: 9am three days from now.
    // Every time the app opens this is replaced, so it only arrives if the app was left alone.
    if (Platform.OS === 'ios') {
      const earlyDate = new Date(now);
      earlyDate.setDate(earlyDate.getDate() + EARLY_REMINDER_DAYS);
      earlyDate.setHours(9, 0, 0, 0);
      await Notifications.scheduleNotificationAsync({
        identifier: ATHAN_EARLY_REMINDER_ID,
        content: {
          title: 'Keep your athan and countdowns going',
          body: "Open Quran Pulse once to refresh this week's athan and prayer countdowns.",
          data: { source: 'athan-refresh-reminder', targetScreen: 'PrayerTimes' },
        },
        trigger: dateTrigger(earlyDate, ATHAN_REMINDER_CHANNEL_ID),
      });
    }

    await Notifications.scheduleNotificationAsync({
      identifier: ATHAN_REFRESH_REMINDER_ID,
      content: {
        title: 'Refresh Athan Schedule',
        body: 'Open Quran Pulse to schedule the next 7 days of athan notifications.',
        priority: Notifications.AndroidNotificationPriority.DEFAULT,
        data: { source: 'athan-refresh-reminder', targetScreen: 'PrayerTimes' },
      },
      trigger: dateTrigger(reminderDate, ATHAN_REMINDER_CHANNEL_ID),
    });
  } catch (error) {
    trace.outerError = error instanceof Error ? error.message : String(error);
    console.error('Failed to refresh athan schedules:', error);
  } finally {
    if (!isStale()) await saveAthanDebugTrace(trace);
  }
}
