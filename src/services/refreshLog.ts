// A short history of what each schedule refresh did, shown in Athan Diagnostics so a
// missing countdown or athan can be explained afterwards.
import AsyncStorage from '@react-native-async-storage/async-storage';

const KEY = 'athan_refresh_log';
const KEEP = 12;

export interface RefreshLogLine {
  at: number;
  text: string;
}

export async function logRefresh(text: string): Promise<void> {
  try {
    const lines = await getRefreshLog();
    lines.unshift({ at: Date.now(), text });
    await AsyncStorage.setItem(KEY, JSON.stringify(lines.slice(0, KEEP)));
  } catch {
    // A log must never get in the way of scheduling
  }
}

export async function getRefreshLog(): Promise<RefreshLogLine[]> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as RefreshLogLine[]) : [];
  } catch {
    return [];
  }
}
