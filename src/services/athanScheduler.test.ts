import * as Notifications from 'expo-notifications';
import AsyncStorage from '@react-native-async-storage/async-storage';

import { refreshAthanSchedule, scheduleAthan } from './athanScheduler';

jest.mock('react-native', () => ({ Platform: { OS: 'ios' } }), { virtual: true });
jest.mock('./athanAlarmService', () => {
  const alarms: Date[] = [];
  const state = { ring: false, limit: Infinity };
  return {
    alarms,
    state,
    shouldRingAthanAsAlarm: jest.fn(async () => state.ring),
    cancelAthanAlarms: jest.fn(async () => void (alarms.length = 0)),
    scheduleAthanAlarm: jest.fn(async (date: Date) => {
      if (alarms.length >= state.limit) throw new Error('maximumLimitReached');
      alarms.push(date);
    }),
  };
});
jest.mock('./liveCountdownService', () => ({ scheduleLiveCountdowns: jest.fn(async () => 0) }));
jest.mock('./legacyReminders', () => ({ removeLegacyPrePrayerReminders: jest.fn(async () => undefined) }));
jest.mock('./islamicEventsService', () => ({ getHijriToday: jest.fn(), getHijriMonthName: jest.fn() }));
jest.mock('@react-native-async-storage/async-storage', () => {
  const store = new Map<string, string>();
  return {
    getItem: jest.fn(async (key: string) => store.get(key) ?? null),
    setItem: jest.fn(async (key: string, value: string) => void store.set(key, value)),
    removeItem: jest.fn(async (key: string) => void store.delete(key)),
  };
});
jest.mock('expo-notifications', () => {
  const scheduled = new Map<string, unknown>();
  return {
    scheduled,
    SchedulableTriggerInputTypes: { DATE: 'date' },
    AndroidNotificationPriority: {},
    getPermissionsAsync: jest.fn(async () => ({ status: 'granted' })),
    getAllScheduledNotificationsAsync: jest.fn(async () =>
      [...scheduled.entries()].map(([identifier, content]) => ({ identifier, content })),
    ),
    cancelScheduledNotificationAsync: jest.fn(async (id: string) => void scheduled.delete(id)),
    scheduleNotificationAsync: jest.fn(async ({ identifier, content }) => void scheduled.set(identifier, content)),
  };
});

const scheduled = (Notifications as unknown as { scheduled: Map<string, any> }).scheduled;
const alarmMock = jest.requireMock('./athanAlarmService') as {
  alarms: Date[];
  state: { ring: boolean; limit: number };
};
const athanIds = () => [...scheduled.keys()].filter((id) => id.startsWith('athan-prayer-'));

beforeEach(async () => {
  jest.useFakeTimers({ now: new Date(2026, 11, 14, 0, 30), doNotFake: ['nextTick', 'setImmediate'] });
  scheduled.clear();
  alarmMock.alarms.length = 0;
  alarmMock.state.ring = false;
  alarmMock.state.limit = Infinity;
  await AsyncStorage.removeItem('prayer_city');
  await AsyncStorage.removeItem('prayer_athan_prefs');
});
afterEach(() => jest.useRealTimers());

const chooseCity = async () => {
  await AsyncStorage.setItem('prayer_city', 'Testville');
  await AsyncStorage.setItem('@qp_city_coords:testville', JSON.stringify({ latitude: 40.7, longitude: -74 }));
};

describe('athan scheduler', () => {
  it('schedules nothing before a city is chosen', async () => {
    await refreshAthanSchedule();
    expect(scheduled.size).toBe(0);
  });

  it('schedules a week from the saved city and prayer choices', async () => {
    await chooseCity();
    await AsyncStorage.setItem('prayer_athan_prefs', JSON.stringify({ Fajr: false }));
    await refreshAthanSchedule();
    expect(athanIds()).toHaveLength(4 * 7);
    expect(athanIds().some((id) => id.includes('fajr'))).toBe(false);
    expect(scheduled.get(athanIds()[0]).sound).toBe('athan_ios.caf');
  });

  it('leaves other reminders alone and does not duplicate on repeat runs', async () => {
    scheduled.set('friday-kahf', { data: { source: 'kahf' } });
    await chooseCity();
    await Promise.all([refreshAthanSchedule(), refreshAthanSchedule()]);
    await refreshAthanSchedule();
    expect(athanIds()).toHaveLength(5 * 7);
    expect(scheduled.has('friday-kahf')).toBe(true);
  });

  it('asks the iPhone user to reopen the app after three days, without duplicates', async () => {
    await chooseCity();
    await Promise.all([refreshAthanSchedule(), refreshAthanSchedule()]);
    await refreshAthanSchedule();
    const reminders = [...scheduled.keys()].filter((id) => id.startsWith('athan-refresh-reminder'));
    expect(reminders.sort()).toEqual(['athan-refresh-reminder', 'athan-refresh-reminder-early']);
  });

  it('cancels athan for prayers switched off', async () => {
    await chooseCity();
    await refreshAthanSchedule();
    await scheduleAthan([{ name: 'Fajr', enabled: false }], []);
    expect(athanIds()).toHaveLength(0);
  });

  it('uses notifications and no alarms unless the user asks for alarms', async () => {
    await chooseCity();
    await refreshAthanSchedule();
    expect(alarmMock.alarms).toHaveLength(0);
    expect(athanIds()).toHaveLength(5 * 7);
  });

  it('rings alarms instead of notifications, and goes back when switched off', async () => {
    await chooseCity();
    await refreshAthanSchedule();
    alarmMock.state.ring = true;
    await refreshAthanSchedule();
    expect(alarmMock.alarms).toHaveLength(5 * 7);
    expect(athanIds()).toHaveLength(0);

    alarmMock.state.ring = false;
    await refreshAthanSchedule();
    expect(alarmMock.alarms).toHaveLength(0);
    expect(athanIds()).toHaveLength(5 * 7);
  });

  it('sends a notification for any athan that gets no alarm', async () => {
    await chooseCity();
    alarmMock.state.ring = true;
    alarmMock.state.limit = 10;
    await refreshAthanSchedule();
    expect(alarmMock.alarms).toHaveLength(10);
    expect(athanIds()).toHaveLength(5 * 7 - 10);
  });
});
