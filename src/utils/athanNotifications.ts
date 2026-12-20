// v8: Android locks a channel's sound at creation time, so any channel
// created by a build where R8 resource shrinking had gutted athan_v2.mp3
// stays silent forever — the only fix is a fresh channel ID. v7 is skipped
// deliberately: it may already exist (broken) on devices from an
// uncommitted production build.
export const ATHAN_CHANNEL_ID = 'athan-alerts-v8';
export const STALE_ATHAN_CHANNEL_IDS = [
  'athan-alerts-v7',
  'athan-alerts-v6',
  'athan-alerts-v5',
  'athan-alerts-v4',
  'athan-alerts-v3',
];
export const ATHAN_REMINDER_CHANNEL_ID = 'athan-refresh-reminders-v1';
// iOS caps custom notification sounds at 30 seconds and requires the file in
// the app bundle (registered in the Xcode project — the expo-notifications
// plugin "sounds" array is not applied because ios/ is committed, so prebuild
// never runs). athan_ios.caf is the first 29s of athan_v2.mp3 with a fade-out;
// referencing the full 196s file would silently fall back to the default tone.
export const ATHAN_IOS_SOUND = 'athan_ios.caf';
export const ATHAN_NOTIFICATION_ID_PREFIX = 'athan-prayer-';
// The du'a said after the athan: the notification body, and shown when the full athan ends
export const ATHAN_DUA = 'اللَّهُمَّ رَبَّ هَذِهِ الدَّعْوَةِ التَّامَّةِ، وَالصَّلَاةِ الْقَائِمَةِ، آتِ مُحَمَّداً الْوَسِيلَةَ وَالْفَضِيلَةَ، وَابْعَثْهُ مَقَاماً مَحْمُوداً الَّذِي وَعَدْتَهُ، إَنَّكَ لَا تُخْلِفُ الْمِيعَادَ';
export const ATHAN_NOTIFICATION_TITLE_PREFIX = 'حان الآن موعد صلاة';
export const ATHAN_REFRESH_REMINDER_ID = 'athan-refresh-reminder';
export const ATHAN_EARLY_REMINDER_ID = 'athan-refresh-reminder-early';
export const EARLY_REMINDER_DAYS = 3;
export const ATHAN_SCHEDULE_WINDOW_DAYS = 7;

const formatLocalDateKey = (date: Date): string => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}${month}${day}`;
};

export const buildAthanNotificationId = (prayerName: string, date: Date): string =>
  `${ATHAN_NOTIFICATION_ID_PREFIX}${prayerName.toLowerCase()}-${formatLocalDateKey(date)}`;

// Tapping an athan notification plays the full athan (about 3 minutes), but only around
// the time of the athan: later than this, a tap just opens the app
const FULL_ATHAN_TAP_WINDOW_MS = 5 * 60 * 1000;

export const isWithinFullAthanWindow = (deliveredAt: number, now: number): boolean =>
  now - deliveredAt <= FULL_ATHAN_TAP_WINDOW_MS;
