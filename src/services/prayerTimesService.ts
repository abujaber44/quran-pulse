import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  CalculationMethod,
  Coordinates as AdhanCoordinates,
  PrayerTimes,
  type CalculationParameters,
} from 'adhan';

import {
  cacheCityCoordinates,
  geocodeCity,
  type CityCoordinates,
} from './citySearch';
import { getHijriMonthName, getHijriToday } from './islamicEventsService';

export const PRAYER_NAMES = ['Fajr', 'Dhuhr', 'Asr', 'Maghrib', 'Isha'] as const;
export type PrayerName = (typeof PRAYER_NAMES)[number];

/** The five prayers plus the extra day markers Aladhan provides */
export const EXTENDED_TIME_KEYS = [
  'Fajr', 'Sunrise', 'Dhuhr', 'Asr', 'Maghrib', 'Isha', 'Midnight', 'Lastthird',
] as const;
export type ExtendedTimeKey = (typeof EXTENDED_TIME_KEYS)[number];

export type PrayerTimings = Record<ExtendedTimeKey, string>;

export type PrayerScheduleDay = {
  /** yyyy-mm-dd local key — Dates don't survive JSON caching */
  dateKey: string;
  timings: PrayerTimings;
  /**
   * The moment of each prayer (epoch ms). `timings` is only a clock time on
   * this phone, so for a city in a faraway time zone it cannot say which day
   * a prayer falls on. Missing from schedules cached by older versions.
   */
  at?: Partial<Record<PrayerName, number>>;
  hijriDate?: string; // e.g. "15 Muharram 1448"
  hijriDateAr?: string;
};

export type PrayerScheduleResult = {
  days: PrayerScheduleDay[];
  fromCache: boolean;
  /** The city name could not be resolved to coordinates by any provider */
  unresolvedCity?: boolean;
};

export interface CalculationMethod {
  id: number;
  label: string;
  labelAr: string;
}

// Aladhan calculation method ids
export const CALCULATION_METHODS: CalculationMethod[] = [
  { id: 2, label: 'ISNA (North America)', labelAr: 'الجمعية الإسلامية لأمريكا الشمالية' },
  { id: 3, label: 'Muslim World League', labelAr: 'رابطة العالم الإسلامي' },
  { id: 4, label: 'Umm Al-Qura (Makkah)', labelAr: 'أم القرى (مكة)' },
  { id: 5, label: 'Egyptian Authority', labelAr: 'الهيئة المصرية العامة' },
  { id: 1, label: 'Karachi (South Asia)', labelAr: 'جامعة كراتشي' },
  { id: 13, label: 'Diyanet (Turkey)', labelAr: 'ديانت (تركيا)' },
];

const METHOD_STORAGE_KEY = 'prayer_calc_method';
const SCHEDULE_CACHE_PREFIX = '@qp_prayer_schedule:';
export const DEFAULT_METHOD_ID = 2; // preserves the app's historical behavior

export const isValidMethodId = (value: unknown): value is number =>
  CALCULATION_METHODS.some((m) => m.id === value);

// --- Athan scheduling debug trace ---
// scheduleNotificationAsync failures on a real device are otherwise
// invisible in a preview/production build (no attached debugger), so we
// persist a summary of the last scheduling run for the Athan Diagnostics
// screen to display.
const ATHAN_DEBUG_KEY = '@qp_athan_debug_trace';

export interface AthanDebugTrace {
  ranAt: number;
  attempted: number;
  succeeded: number;
  failed: number;
  /** Most recent failures, newest last, capped to a handful */
  errors: string[];
  outerError: string | null;
}

export async function saveAthanDebugTrace(trace: AthanDebugTrace): Promise<void> {
  await AsyncStorage.setItem(ATHAN_DEBUG_KEY, JSON.stringify(trace)).catch(() => {});
}

export async function getAthanDebugTrace(): Promise<AthanDebugTrace | null> {
  try {
    const raw = await AsyncStorage.getItem(ATHAN_DEBUG_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as AthanDebugTrace;
  } catch {
    return null;
  }
}

export async function getCalculationMethod(): Promise<number> {
  try {
    const raw = await AsyncStorage.getItem(METHOD_STORAGE_KEY);
    const parsed = raw !== null ? Number(raw) : NaN;
    return isValidMethodId(parsed) ? parsed : DEFAULT_METHOD_ID;
  } catch {
    return DEFAULT_METHOD_ID;
  }
}

export async function saveCalculationMethod(methodId: number): Promise<void> {
  if (!isValidMethodId(methodId)) return;
  await AsyncStorage.setItem(METHOD_STORAGE_KEY, String(methodId)).catch(() => {});
}

export const toLocalDateKey = (date: Date): string => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

/**
 * Builds a local-time Date from a "yyyy-mm-dd" key using numeric components,
 * not string parsing. `new Date(dateKey + 'THH:MM:SS')` is unreliable on
 * Hermes (RN's JS engine) — it can silently produce an Invalid Date or treat
 * the string as UTC, which shifts triggers by hours or fails scheduling
 * outright depending on device timezone.
 */
export const dateKeyToLocalDate = (dateKey: string, hour: number = 0, minute: number = 0): Date => {
  const [year, month, day] = dateKey.split('-').map(Number);
  return new Date(year, (month || 1) - 1, day || 1, hour, minute, 0, 0);
};

export const parsePrayerTime = (raw: string): { hour: number; minute: number } | null => {
  const match = raw.match(/(\d{1,2}):(\d{2})/);
  if (!match) return null;

  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (Number.isNaN(hour) || Number.isNaN(minute)) return null;
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;

  return { hour, minute };
};

/** When a prayer in the schedule happens, or null if the day has no such time. */
export const prayerInstant = (day: PrayerScheduleDay, name: PrayerName): Date | null => {
  const saved = day.at?.[name];
  if (saved !== undefined) return new Date(saved);
  const parsed = parsePrayerTime(day.timings[name]);
  return parsed ? dateKeyToLocalDate(day.dateKey, parsed.hour, parsed.minute) : null;
};

export interface PrayerMoment {
  name: PrayerName;
  at: Date;
  dateKey: string;
}

/** The first prayer after `now` and the last one at or before it. */
export const findPrayersAround = (
  days: PrayerScheduleDay[],
  now: Date
): { next: PrayerMoment | null; previous: PrayerMoment | null } => {
  let next: PrayerMoment | null = null;
  let previous: PrayerMoment | null = null;

  for (const day of days) {
    for (const name of PRAYER_NAMES) {
      const at = prayerInstant(day, name);
      if (!at) continue;
      if (at <= now) {
        if (!previous || at > previous.at) previous = { name, at, dateKey: day.dateKey };
      } else if (!next || at < next.at) {
        next = { name, at, dateKey: day.dateKey };
      }
    }
  }

  return { next, previous };
};

/** Today onward, plus an earlier day that still has a prayer to come. */
const isStillNeeded = (day: PrayerScheduleDay, now: Date): boolean =>
  day.dateKey >= toLocalDateKey(now) ||
  Object.values(day.at ?? {}).some((instant) => instant > now.getTime());

const extractTimings = (rawTimings: any): PrayerTimings | null => {
  if (!rawTimings || typeof rawTimings !== 'object') return null;

  const extracted: Partial<PrayerTimings> = {};
  for (const key of EXTENDED_TIME_KEYS) {
    const rawValue = rawTimings[key];
    // Only the five prayers are mandatory; extra markers may be absent
    if (typeof rawValue === 'string' && parsePrayerTime(rawValue)) {
      extracted[key] = rawValue;
    } else if ((PRAYER_NAMES as readonly string[]).includes(key)) {
      return null;
    } else {
      extracted[key] = '';
    }
  }

  return extracted as PrayerTimings;
};

const cacheKeyFor = (city: string, methodId: number): string =>
  `${SCHEDULE_CACHE_PREFIX}${city.trim().toLowerCase()}|${methodId}`;

type CachedSchedule = {
  fetchedAt: number;
  days: PrayerScheduleDay[];
};

const readScheduleCache = async (city: string, methodId: number): Promise<PrayerScheduleDay[]> => {
  try {
    const raw = await AsyncStorage.getItem(cacheKeyFor(city, methodId));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as CachedSchedule;
    if (!Array.isArray(parsed.days)) return [];

    const now = new Date();
    return parsed.days.filter((day) => isStillNeeded(day, now));
  } catch {
    return [];
  }
};

const writeScheduleCache = (city: string, methodId: number, days: PrayerScheduleDay[]): void => {
  const payload: CachedSchedule = { fetchedAt: Date.now(), days };
  AsyncStorage.setItem(cacheKeyFor(city, methodId), JSON.stringify(payload)).catch(() => {});
};

// Same key the Prayer Times screen writes the chosen city to
const CITY_STORAGE_KEY = 'prayer_city';

export interface NextPrayerFromCache {
  name: PrayerName;
  at: Date;
  /** The most recent prayer before now, for interval progress. Null before Fajr with no cached yesterday. */
  previousAt: Date | null;
  previousName: PrayerName | null;
  city: string;
  /** Today's row of the schedule, for showing all five times at a glance. */
  today: PrayerScheduleDay | null;
}

/**
 * Next upcoming prayer from the locally cached 7-day schedule — no network.
 * Returns null when no city has been chosen yet or the cache is empty
 * (e.g. Prayer Times was never opened).
 */
export async function getNextPrayerFromCache(now: Date = new Date()): Promise<NextPrayerFromCache | null> {
  try {
    const city = await AsyncStorage.getItem(CITY_STORAGE_KEY);
    if (!city) return null;
    const methodId = await getCalculationMethod();
    const days = await readScheduleCache(city, methodId);
    if (days.length === 0) return null;

    const { next, previous } = findPrayersAround(days, now);
    if (!next) return null;
    return {
      name: next.name,
      at: next.at,
      previousAt: previous?.at ?? null,
      previousName: previous?.name ?? null,
      city,
      today: days.find((day) => day.dateKey === toLocalDateKey(now)) ?? null,
    };
  } catch {
    return null;
  }
}

/** adhan's parameter set for each calculation method we expose. */
const buildCalculationParameters = (methodId: number): CalculationParameters => {
  switch (methodId) {
    case 1:
      return CalculationMethod.Karachi();
    case 3:
      return CalculationMethod.MuslimWorldLeague();
    case 4:
      return CalculationMethod.UmmAlQura();
    case 5:
      return CalculationMethod.Egyptian();
    case 13:
      return CalculationMethod.Turkey();
    case 2:
    default:
      return CalculationMethod.NorthAmerica();
  }
};

/** "HH:MM" in the device's local timezone, matching the old API string format. */
const formatLocalTime = (date: Date): string =>
  `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;

const isValidDate = (date: Date): boolean => !Number.isNaN(date.getTime());

/**
 * One day of prayer times, computed locally from coordinates.
 *
 * Night markers follow the same convention the app has always displayed
 * (Aladhan's default "midnight mode"): the night runs from sunset to the
 * NEXT sunrise, so both need tomorrow's times as well. adhan's own
 * SunnahTimes measures maghrib→fajr instead, which would silently shift
 * the Night Worship card by ~40 minutes.
 */
const computeDay = (
  coords: AdhanCoordinates,
  methodId: number,
  targetDate: Date
): PrayerScheduleDay | null => {
  const today = new PrayerTimes(coords, targetDate, buildCalculationParameters(methodId));

  const tomorrowDate = new Date(targetDate);
  tomorrowDate.setDate(targetDate.getDate() + 1);
  const tomorrow = new PrayerTimes(coords, tomorrowDate, buildCalculationParameters(methodId));

  const core = [today.fajr, today.sunrise, today.dhuhr, today.asr, today.maghrib, today.isha];
  if (core.some((value) => !(value instanceof Date) || !isValidDate(value))) {
    // Polar latitudes can leave a prayer undefined for part of the year.
    return null;
  }

  const raw: Record<ExtendedTimeKey, string> = {
    Fajr: formatLocalTime(today.fajr),
    Sunrise: formatLocalTime(today.sunrise),
    Dhuhr: formatLocalTime(today.dhuhr),
    Asr: formatLocalTime(today.asr),
    Maghrib: formatLocalTime(today.maghrib),
    Isha: formatLocalTime(today.isha),
    Midnight: '',
    Lastthird: '',
  };

  if (tomorrow.sunrise instanceof Date && isValidDate(tomorrow.sunrise)) {
    const nightMs = tomorrow.sunrise.getTime() - today.maghrib.getTime();
    if (nightMs > 0) {
      raw.Midnight = formatLocalTime(new Date(today.maghrib.getTime() + nightMs / 2));
      raw.Lastthird = formatLocalTime(new Date(today.maghrib.getTime() + (nightMs * 2) / 3));
    }
  }

  const timings = extractTimings(raw);
  if (!timings) return null;

  const at = {
    Fajr: today.fajr.getTime(),
    Dhuhr: today.dhuhr.getTime(),
    Asr: today.asr.getTime(),
    Maghrib: today.maghrib.getTime(),
    Isha: today.isha.getTime(),
  };

  return { dateKey: toLocalDateKey(targetDate), timings, at };
};

/**
 * Prayer times for a coordinate, computed on-device. Pure astronomy — no
 * network, so this cannot fail because a geocoder does not recognise a town.
 */
export function computePrayerScheduleWindow(
  coordinates: CityCoordinates,
  methodId: number,
  startDate: Date,
  days: number
): PrayerScheduleDay[] {
  const coords = new AdhanCoordinates(coordinates.latitude, coordinates.longitude);
  const schedule: PrayerScheduleDay[] = [];

  for (let dayOffset = 0; dayOffset < days; dayOffset += 1) {
    const targetDate = new Date(startDate);
    targetDate.setDate(startDate.getDate() + dayOffset);
    const day = computeDay(coords, methodId, targetDate);
    if (day) schedule.push(day);
  }

  return schedule;
}

/** Today's hijri date, attached best-effort — never blocks the schedule. */
const attachHijriToToday = async (days: PrayerScheduleDay[]): Promise<void> => {
  const todayKey = toLocalDateKey(new Date());
  const todayEntry = days.find((day) => day.dateKey === todayKey);
  if (!todayEntry) return;

  try {
    const hijri = await getHijriToday();
    if (!hijri) return;
    todayEntry.hijriDate = `${hijri.day} ${getHijriMonthName(hijri.month, 'en')} ${hijri.year}`;
    todayEntry.hijriDateAr = `${hijri.day} ${getHijriMonthName(hijri.month, 'ar')} ${hijri.year}`;
  } catch {
    // The schedule is still complete without it
  }
};

/**
 * The schedule window for a city.
 *
 * Coordinates are the only thing that needs looking up, and they are cached
 * per city, so a city chosen once keeps producing times forever with no
 * network. This replaced Aladhan's timingsByCity endpoint, whose geocoder
 * fails on much of the world (Chicago and Toronto included) and took athan
 * scheduling down with it.
 */
export async function fetchPrayerScheduleWindow(
  cityName: string,
  methodId: number,
  startDate: Date,
  days: number,
  knownCoordinates?: CityCoordinates | null
): Promise<PrayerScheduleResult> {
  let coordinates = knownCoordinates ?? null;
  if (coordinates) {
    cacheCityCoordinates(cityName, coordinates);
  } else {
    coordinates = await geocodeCity(cityName);
  }

  if (!coordinates) {
    // Nothing to compute from; a previously cached schedule is better than
    // an empty screen.
    const cached = await readScheduleCache(cityName, methodId);
    return { days: cached, fromCache: true, unresolvedCity: cached.length === 0 };
  }

  // Yesterday too: west of the phone, some of its prayers may still be ahead
  const yesterday = new Date(startDate);
  yesterday.setDate(startDate.getDate() - 1);
  const computed = computePrayerScheduleWindow(coordinates, methodId, yesterday, days + 1)
    .filter((day) => isStillNeeded(day, startDate));
  if (computed.length === 0) {
    const cached = await readScheduleCache(cityName, methodId);
    return { days: cached, fromCache: true, unresolvedCity: false };
  }

  await attachHijriToToday(computed);
  writeScheduleCache(cityName, methodId, computed);
  return { days: computed, fromCache: false, unresolvedCity: false };
}
