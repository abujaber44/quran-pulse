// Countdown to a prayer on the Lock Screen: an iPhone Live Activity (iOS 26+) or an
// Android Live Update (Android 16+). Older versions don't get one. Off on iPhone until
// the user turns it on in Settings; on for Android, which replaced its fixed reminder.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';
import { logRefresh } from './refreshLog';

export const LIVE_COUNTDOWN_KEY = 'prayer_live_countdown';
export const LIVE_COUNTDOWN_MINUTES = 30;

interface PrayerCountdownModule {
  isSupported(): boolean;
  isAllowed(): boolean;
  schedule(prayerName: string, startMs: number, prayerMs: number, alertTitle: string, alertBody: string): Promise<void>;
  clear(all: boolean): Promise<void>;
  prayerTimes(): number[];
}

// Native on iOS and Android; null elsewhere
const nativeModule = requireOptionalNativeModule<PrayerCountdownModule>('PrayerCountdown');

export const isLiveCountdownSupported = (): boolean => nativeModule?.isSupported() ?? false;

export const isLiveCountdownAllowed = (): boolean => nativeModule?.isAllowed() ?? false;

export async function isLiveCountdownEnabled(): Promise<boolean> {
  const saved = await AsyncStorage.getItem(LIVE_COUNTDOWN_KEY);
  return saved === null ? Platform.OS === 'android' : saved === 'true';
}

export async function setLiveCountdownEnabled(enabled: boolean): Promise<void> {
  await AsyncStorage.setItem(LIVE_COUNTDOWN_KEY, String(enabled));
}

export async function startLiveCountdown(prayerName: string, start: Date, prayer: Date): Promise<void> {
  if (!nativeModule) throw new Error('Countdowns are not available');
  await nativeModule.schedule(
    prayerName,
    start.getTime(),
    prayer.getTime(),
    `${prayerName} soon`,
    `${Math.round((prayer.getTime() - start.getTime()) / 60000)} minutes until ${prayerName}`,
  );
}

export const clearLiveCountdowns = async (all: boolean): Promise<void> => {
  if (isLiveCountdownSupported()) await nativeModule?.clear(all);
};

export const countLiveCountdowns = (): number => nativeModule?.prayerTimes().length ?? 0;

/**
 * Replace the waiting countdowns with ones for the coming prayers, soonest first,
 * until iOS refuses any more. Returns how many are waiting or showing.
 */
export async function scheduleLiveCountdowns(prayers: { name: string; date: Date }[]): Promise<number> {
  if (!nativeModule || !isLiveCountdownSupported()) return 0;

  const enabled = await isLiveCountdownEnabled();
  // Only the waiting and finished ones; switching the setting off removes the rest
  await nativeModule.clear(false);
  if (!enabled || !nativeModule.isAllowed()) {
    await logRefresh(`Countdowns: not queued, ${enabled ? 'iOS has Live Activities off for this app' : 'turned off in Settings'}`);
    return 0;
  }

  const showing = new Set(nativeModule.prayerTimes().map(Math.round));
  const now = Date.now();
  const upcoming = prayers
    .filter(({ date }) => date.getTime() > now && !showing.has(date.getTime()))
    .sort((a, b) => a.date.getTime() - b.date.getTime());

  let queued = 0;
  let refusal = '';
  for (const { name, date } of upcoming) {
    try {
      await startLiveCountdown(name, new Date(date.getTime() - LIVE_COUNTDOWN_MINUTES * 60000), date);
      queued += 1;
    } catch (error) {
      console.warn('No more prayer countdowns:', error);
      refusal = `${name} ${date.toLocaleString()}: ${error instanceof Error ? error.message : String(error)}`.slice(0, 160);
      break;
    }
  }
  const waiting = countLiveCountdowns();
  await logRefresh(
    `Countdowns: queued ${queued} of ${upcoming.length} coming prayers, ${waiting} waiting or showing` +
      (refusal ? `. iOS refused: ${refusal}` : ''),
  );
  return waiting;
}
