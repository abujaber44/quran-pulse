// "Ring the athan as an alarm": the user's choice, and the iOS alarms behind it.
// Off unless the user turns it on in Settings, and iOS 26.1+ only.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { requireOptionalNativeModule } from 'expo';

export const ATHAN_ALARM_KEY = 'athan_as_alarm';

export type AlarmPermission = 'authorized' | 'denied' | 'notDetermined' | 'unsupported';

interface AthanAlarmModule {
  isSupported(): boolean;
  permission(): AlarmPermission;
  requestPermission(): Promise<AlarmPermission>;
  schedule(epochMs: number, title: string, sound: string): Promise<void>;
  cancelPending(): Promise<void>;
  pendingCount(): number;
}

// iOS only; null everywhere else
const nativeModule = requireOptionalNativeModule<AthanAlarmModule>('AthanAlarm');

export const isAthanAlarmSupported = (): boolean => nativeModule?.isSupported() ?? false;

export const getAthanAlarmPermission = (): AlarmPermission => nativeModule?.permission() ?? 'unsupported';

export async function requestAthanAlarmPermission(): Promise<AlarmPermission> {
  return nativeModule ? nativeModule.requestPermission() : 'unsupported';
}

export async function isAthanAlarmEnabled(): Promise<boolean> {
  return (await AsyncStorage.getItem(ATHAN_ALARM_KEY)) === 'true';
}

export async function setAthanAlarmEnabled(enabled: boolean): Promise<void> {
  await AsyncStorage.setItem(ATHAN_ALARM_KEY, String(enabled));
}

/** True only if the user asked for alarms and iOS will actually ring them. */
export async function shouldRingAthanAsAlarm(): Promise<boolean> {
  return isAthanAlarmSupported() && getAthanAlarmPermission() === 'authorized' && (await isAthanAlarmEnabled());
}

export async function scheduleAthanAlarm(date: Date, title: string, sound: string): Promise<void> {
  if (!nativeModule) throw new Error('Alarms are not available');
  await nativeModule.schedule(date.getTime(), title, sound);
}

export async function cancelAthanAlarms(): Promise<void> {
  if (isAthanAlarmSupported()) await nativeModule?.cancelPending();
}

export const countAthanAlarms = (): number => nativeModule?.pendingCount() ?? 0;
