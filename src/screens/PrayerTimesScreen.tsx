import React, { useEffect, useState, useCallback, useMemo, useRef } from 'react';
import { useIsFocused } from '@react-navigation/native';
import {
  View,
  Text,
  StyleSheet,
  ActivityIndicator,
  TouchableOpacity,
  TextInput,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  Modal,
  Pressable,
  AppState,
} from 'react-native';
import * as Location from 'expo-location';
import * as Notifications from 'expo-notifications';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons } from '@expo/vector-icons';
import { useSettings } from '../context/SettingsContext';
import { useThemedAlert } from '../context/ThemedAlertContext';
import debounce from 'lodash.debounce';
import { UI_COLORS, UI_RADII, UI_SHADOWS } from '../theme/ui';
import NextPrayerCard, { PRAYER_ICONS } from '../components/NextPrayerCard';
import GlassBackground from '../components/GlassBackground';
import { canScheduleExactAlarms, openExactAlarmSettings } from '../services/exactAlarmService';
import { ATHAN_SCHEDULE_WINDOW_DAYS } from '../utils/athanNotifications';
import {
  CITY_STORAGE_KEY,
  PRAYER_PREFS_KEY,
  scheduleAthan,
  setupAthanNotificationChannels,
} from '../services/athanScheduler';
import { calculateDistanceToKaabaKm, calculateQiblaBearing, Coordinates } from '../utils/qiblaUtils';
import { useLanguage } from '../i18n';
import { SectionHeader } from '../components/ui';
import { ltr } from '../utils/ltr';
import { schedulePrePrayerReminders } from '../services/prayerCountdownService';
import {
  cacheCityCoordinates,
  fetchNominatimSuggestions,
  fetchOpenMeteoSuggestions,
  geocodeCity,
} from '../services/citySearch';
import {
  PRAYER_NAMES,
  CALCULATION_METHODS,
  DEFAULT_METHOD_ID,
  fetchPrayerScheduleWindow,
  getCalculationMethod,
  saveCalculationMethod,
  parsePrayerTime,
  toLocalDateKey,
  dateKeyToLocalDate,
  findPrayersAround,
  prayerInstant,
  type PrayerName,
  type PrayerScheduleDay,
} from '../services/prayerTimesService';
import Chevron from '../components/Chevron';
import DirectionRoot from '../components/DirectionRoot';

interface Prayer {
  name: string;
  time: string;
  at?: number;
  enabled: boolean;
}

type NextPrayerInfo = {
  name: string;
  time: string;
  remainingMs: number;
  isTomorrow: boolean;
};

const DEFAULT_CITY = 'Makkah';

const formatTimeFromRaw = (raw: string): string => {
  const parsed = parsePrayerTime(raw);
  if (!parsed) return raw;
  return `${String(parsed.hour).padStart(2, '0')}:${String(parsed.minute).padStart(2, '0')}`;
};

const getNextPrayerInfo = (days: PrayerScheduleDay[], now: Date): NextPrayerInfo | null => {
  const { next } = findPrayersAround(days, now);
  if (!next) return null;
  const day = days.find((entry) => entry.dateKey === next.dateKey);
  return {
    name: next.name,
    time: day ? formatTimeFromRaw(day.timings[next.name]) : '',
    remainingMs: next.at.getTime() - now.getTime(),
    isTomorrow: next.dateKey > toLocalDateKey(now),
  };
};

/**
 * Fraction of the interval between the previous prayer and the next one
 * that has elapsed — drives the hero progress bar.
 */
const getIntervalProgress = (days: PrayerScheduleDay[], now: Date): number => {
  const { next, previous } = findPrayersAround(days, now);
  if (!next || !previous) return 0;
  const total = next.at.getTime() - previous.at.getTime();
  if (total <= 0) return 0;
  return Math.min(1, Math.max(0, (now.getTime() - previous.at.getTime()) / total));
};

export default function PrayerTimesScreen({ navigation }: any) {
  const [prayers, setPrayers] = useState<Prayer[]>([]);
  const [prayerScheduleWindow, setPrayerScheduleWindow] = useState<PrayerScheduleDay[]>([]);
  const [scheduleFromCache, setScheduleFromCache] = useState(false);
  const [countdownNow, setCountdownNow] = useState(() => Date.now());
  const [city, setCity] = useState<string>(DEFAULT_CITY);
  const [methodId, setMethodId] = useState<number>(DEFAULT_METHOD_ID);
  const [showLocationSheet, setShowLocationSheet] = useState(false);
  const [showWeekly, setShowWeekly] = useState(false);
  const [loading, setLoading] = useState(true);
  const [fetchingLocation, setFetchingLocation] = useState(false);
  const [searchInput, setSearchInput] = useState('');
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [suggestionsLoading, setSuggestionsLoading] = useState(false);
  const [currentCoordinates, setCurrentCoordinates] = useState<Coordinates | null>(null);
  const [exactAlarmEnabled, setExactAlarmEnabled] = useState<boolean>(Platform.OS !== 'android');
  const exactAlarmPromptShownRef = useRef(false);
  const methodIdRef = useRef(DEFAULT_METHOD_ID);

  const { settings } = useSettings();
  const { showAlert } = useThemedAlert();
  const { t, lang } = useLanguage();
  const isDark = settings.isDarkMode;

  // Debounced city search for autocomplete using Nominatim
  const debouncedSearch = useCallback(
    debounce(async (query: string) => {
      const trimmedQuery = query.trim();
      if (trimmedQuery.length < 3) {
        setSuggestions([]);
        setSuggestionsLoading(false);
        return;
      }

      setSuggestionsLoading(true);
      try {
        let cityNames = await fetchNominatimSuggestions(trimmedQuery);
        if (cityNames.length === 0) {
          cityNames = await fetchOpenMeteoSuggestions(trimmedQuery);
        }
        setSuggestions(cityNames);
      } catch (err) {
        setSuggestions([]);
      } finally {
        setSuggestionsLoading(false);
      }
    }, 500),
    []
  );

  useEffect(() => {
    debouncedSearch(searchInput);
    return () => {
      debouncedSearch.cancel();
    };
  }, [searchInput, debouncedSearch]);

  useEffect(() => {
    const bootstrap = async () => {
      await requestPermissions();
      await loadSavedData();
    };
    bootstrap();
  }, []);

  // This screen stays open as a tab: today's list must follow the date
  const loadedDayRef = useRef<string | null>(null);
  const isFocused = useIsFocused();
  useEffect(() => {
    if (!isFocused || loadedDayRef.current === null) return;
    if (loadedDayRef.current !== toLocalDateKey(new Date(countdownNow))) {
      loadedDayRef.current = null;
      void loadSavedData();
    }
  }, [isFocused, countdownNow]);

  // Past/next markers and the progress bar change slowly; the countdowns tick by themselves
  useEffect(() => {
    const refresh = () => setCountdownNow(Date.now());
    const timer = setInterval(refresh, 30_000);
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') refresh();
    });

    return () => {
      clearInterval(timer);
      subscription.remove();
    };
  }, []);

  const resolveCoordinatesForCity = async (cityName: string): Promise<Coordinates | null> => {
    try {
      const geocoded = await Location.geocodeAsync(cityName);
      if (Array.isArray(geocoded) && geocoded.length > 0) {
        const coords = {
          latitude: geocoded[0].latitude,
          longitude: geocoded[0].longitude,
        };
        cacheCityCoordinates(cityName, coords);
        return coords;
      }
    } catch {
      // The device geocoder needs location services; fall back to the
      // same providers the city suggestions come from.
    }
    return geocodeCity(cityName);
  };

  const checkExactAlarmAccess = useCallback(async (): Promise<boolean> => {
    if (Platform.OS !== 'android') return true;
    const granted = await canScheduleExactAlarms();
    setExactAlarmEnabled(granted);
    if (granted) {
      exactAlarmPromptShownRef.current = false;
    }
    return granted;
  }, []);

  const promptExactAlarmAccess = useCallback(() => {
    if (Platform.OS !== 'android') return;
    if (exactAlarmPromptShownRef.current) return;
    exactAlarmPromptShownRef.current = true;

    showAlert({
      title: t.exactTimingTitle,
      message: t.exactTimingMessage,
      variant: 'info',
      buttons: [
        { text: t.notNow, role: 'cancel' },
        {
          text: t.openSettings,
          onPress: () => {
            void openExactAlarmSettings().finally(() => {
              setTimeout(() => {
                void checkExactAlarmAccess();
              }, 1200);
            });
          },
        },
      ],
    });
  }, [checkExactAlarmAccess, showAlert]);

  const loadSavedData = async () => {
    try {
      const savedCity = await AsyncStorage.getItem(CITY_STORAGE_KEY);
      const savedPrefs = await AsyncStorage.getItem(PRAYER_PREFS_KEY);
      const savedMethod = await getCalculationMethod();
      setMethodId(savedMethod);
      methodIdRef.current = savedMethod;

      const cityToUse = savedCity || DEFAULT_CITY;
      setCity(cityToUse);
      setSearchInput(''); // Keep search box empty on load

      let initialPrefs = { Fajr: true, Dhuhr: true, Asr: true, Maghrib: true, Isha: true };
      if (savedPrefs) {
        initialPrefs = JSON.parse(savedPrefs);
      }

      await loadPrayerTimes(cityToUse, initialPrefs);
    } catch (err) {
      await loadPrayerTimes(DEFAULT_CITY);
    }
  };

  const saveCity = async (newCity: string) => {
    try {
      await AsyncStorage.setItem(CITY_STORAGE_KEY, newCity);
    } catch (err) {
      console.error('Failed to save city', err);
    }
  };

  const savePrayerPrefs = async (prefs: Record<string, boolean>) => {
    try {
      await AsyncStorage.setItem(PRAYER_PREFS_KEY, JSON.stringify(prefs));
    } catch (err) {
      console.error('Failed to save prayer preferences', err);
    }
  };

  const requestPermissions = async () => {
    await setupAthanNotificationChannels();
    const { status } = await Notifications.requestPermissionsAsync({
      ios: {
        allowAlert: true,
        allowBadge: true,
        allowSound: true,
      },
    });
    if (status !== 'granted') {
      showAlert({
        title: t.permissionRequired,
        message: t.enableAthanNotifications,
        variant: 'info',
      });
    }

    const exactAlarmAllowed = await checkExactAlarmAccess();
    if (!exactAlarmAllowed) {
      promptExactAlarmAccess();
    }
  };

  const getLocationAndCity = async () => {
    setFetchingLocation(true);
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        showAlert({
          title: t.permissionDenied,
          message: t.locationPermissionNeeded,
          variant: 'info',
        });
        setFetchingLocation(false);
        return;
      }

      const location = await Location.getCurrentPositionAsync({});
      const detectedCoordinates: Coordinates = {
        latitude: location.coords.latitude,
        longitude: location.coords.longitude,
      };

      setCurrentCoordinates(detectedCoordinates);
      const reverse = await Location.reverseGeocodeAsync({
        latitude: location.coords.latitude,
        longitude: location.coords.longitude,
      });

      if (reverse.length > 0) {
        const place = reverse[0];
        const cityName = place.city || place.region || place.country || DEFAULT_CITY;
        setCity(cityName);
        setSearchInput(''); // Clear search box
        saveCity(cityName);
        loadPrayerTimes(cityName, undefined, detectedCoordinates);
      }
    } catch (err) {
      showAlert({
        title: t.locationError,
        message: t.locationFailed,
        variant: 'danger',
      });
    } finally {
      setFetchingLocation(false);
    }
  };

  const loadPrayerTimes = async (
    cityName: string,
    initialPrefs?: Record<string, boolean>,
    preferredCoordinates?: Coordinates,
    methodOverride?: number
  ) => {
    setLoading(true);
    try {
      const method = methodOverride ?? methodIdRef.current;
      const today = new Date();
      const result = await fetchPrayerScheduleWindow(
        cityName,
        method,
        today,
        ATHAN_SCHEDULE_WINDOW_DAYS,
        preferredCoordinates ?? null
      );
      const scheduleWindow = result.days;

      if (scheduleWindow.length > 0) {
        const todayKey = toLocalDateKey(today);
        const todaySchedule =
          scheduleWindow.find((entry) => entry.dateKey === todayKey) || scheduleWindow[0];
        const timings = todaySchedule.timings;
        const prayerList: Prayer[] = PRAYER_NAMES.map((name) => ({
          name,
          time: timings[name],
          at: todaySchedule.at?.[name],
          enabled: initialPrefs?.[name] ?? prayers.find((p) => p.name === name)?.enabled ?? true,
        }));

        loadedDayRef.current = todayKey;
        setPrayerScheduleWindow(scheduleWindow);
        setScheduleFromCache(result.fromCache);
        setPrayers(prayerList);
        setCity(cityName);
        // Saved first: a refresh on return to the app schedules from it
        await saveCity(cityName);
        await rescheduleAthan(prayerList, scheduleWindow);
        void schedulePrePrayerReminders(prayerList);

        if (preferredCoordinates) {
          setCurrentCoordinates(preferredCoordinates);
        } else {
          const resolvedCoordinates = await resolveCoordinatesForCity(cityName);
          setCurrentCoordinates(resolvedCoordinates);
        }
      } else {
        setPrayerScheduleWindow([]);
        setScheduleFromCache(false);
        showAlert({
          title: result.unresolvedCity ? t.cityNotFoundTitle : t.prayerUnavailableTitle,
          message: result.unresolvedCity
            ? t.cityNotFoundMessage.replace('{city}', cityName)
            : t.prayerCalcFailed.replace('{city}', cityName),
          variant: 'danger',
        });
        setSearchInput('');
      }
    } catch (err) {
      setPrayerScheduleWindow([]);
      setScheduleFromCache(false);
      showAlert({
        title: t.networkError,
        message: t.prayerTimesFailed,
        variant: 'danger',
      });
    } finally {
      setLoading(false);
    }
  };

  const handleSelectMethod = (newMethodId: number) => {
    setShowLocationSheet(false);
    if (newMethodId === methodId) return;
    setMethodId(newMethodId);
    methodIdRef.current = newMethodId;
    void saveCalculationMethod(newMethodId);
    void loadPrayerTimes(city, undefined, currentCoordinates ?? undefined, newMethodId);
  };

  const rescheduleAthan = async (prayerList: Prayer[], days: PrayerScheduleDay[]) => {
    if (!(await checkExactAlarmAccess())) {
      promptExactAlarmAccess();
    }
    await scheduleAthan(prayerList, days);
  };

  const togglePrayer = (index: number) => {
    const updated = [...prayers];
    updated[index].enabled = !updated[index].enabled;
    setPrayers(updated);

    const prefs = updated.reduce((acc, p) => {
      acc[p.name] = p.enabled;
      return acc;
    }, {} as Record<string, boolean>);
    savePrayerPrefs(prefs);

    void rescheduleAthan(updated, prayerScheduleWindow);
    void schedulePrePrayerReminders(updated);
  };

  const handleSelectSuggestion = (suggestedCity: string) => {
    setSearchInput(''); // Clear input after selection
    setSuggestions([]);
    setShowLocationSheet(false);
    loadPrayerTimes(suggestedCity);
  };

  const handleManualUpdate = () => {
    const trimmed = searchInput.trim();
    if (trimmed.length < 3) {
      showAlert({
        title: t.invalidInput,
        message: t.cityTooShort,
        variant: 'danger',
      });
      return;
    }

    setSearchInput('');
    setSuggestions([]);
    setShowLocationSheet(false);
    loadPrayerTimes(trimmed);
  };

  const handleLocate = () => {
    setShowLocationSheet(false);
    void getLocationAndCity();
  };

  const qiblaBearing = currentCoordinates ? calculateQiblaBearing(currentCoordinates) : null;
  const distanceToKaabaKm = currentCoordinates ? calculateDistanceToKaabaKm(currentCoordinates) : null;
  const nextPrayer = useMemo(
    () => getNextPrayerInfo(prayerScheduleWindow, new Date(countdownNow)),
    [prayerScheduleWindow, countdownNow]
  );
  const intervalProgress = useMemo(
    () => getIntervalProgress(prayerScheduleWindow, new Date(countdownNow)),
    [prayerScheduleWindow, countdownNow]
  );

  const nextPrayerAt = nextPrayer ? countdownNow + nextPrayer.remainingMs : null;

  // Move on to the following prayer the moment this one arrives
  useEffect(() => {
    if (nextPrayerAt === null) return;
    const timer = setTimeout(() => setCountdownNow(Date.now()), Math.max(0, nextPrayerAt - Date.now()) + 500);
    return () => clearTimeout(timer);
  }, [nextPrayerAt]);

  const todaySchedule = useMemo(() => {
    const todayKey = toLocalDateKey(new Date());
    return prayerScheduleWindow.find((entry) => entry.dateKey === todayKey) ?? prayerScheduleWindow[0];
  }, [prayerScheduleWindow]);

  const hijriToday = lang === 'ar' ? todaySchedule?.hijriDateAr : todaySchedule?.hijriDate;
  const gregorianToday = new Date(countdownNow).toLocaleDateString(lang === 'ar' ? 'ar' : 'en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });

  const PRAYER_LABELS: Record<string, string> = { Fajr: t.fajr, Dhuhr: t.dhuhr, Asr: t.asr, Maghrib: t.maghrib, Isha: t.isha };

  const isPrayerPast = (name: string): boolean => {
    const todayKey = toLocalDateKey(new Date());
    const today = prayerScheduleWindow.find((entry) => entry.dateKey === todayKey);
    const at = today ? prayerInstant(today, name as PrayerName) : null;
    return at !== null && at <= new Date();
  };

  if (loading) {
    return (
      <GlassBackground isDark={isDark}>
        <View style={styles.center}>
          <ActivityIndicator size="large" color="#27ae60" />
          <Text style={styles.loadingText}>
            {t.loadingPrayerTimesFor} {city}...
          </Text>
        </View>
      </GlassBackground>
    );
  }

  return (
    <GlassBackground isDark={isDark}>
      <ScrollView
        style={styles.container}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        <NextPrayerCard
          city={city}
          hijri={hijriToday}
          gregorian={gregorianToday}
          next={nextPrayer ? { name: nextPrayer.name, time: nextPrayer.time, at: countdownNow + nextPrayer.remainingMs } : null}
          progress={intervalProgress}
          offline={scheduleFromCache}
        />

        <View style={styles.actions}>
          <TouchableOpacity style={styles.action} activeOpacity={0.75} onPress={() => setShowLocationSheet(true)} accessibilityRole="button">
            {fetchingLocation ? (
              <ActivityIndicator size="small" color={UI_COLORS.mint} />
            ) : (
              <Ionicons name="location" size={20} color={UI_COLORS.mint} />
            )}
            <Text style={styles.actionLabel} numberOfLines={1}>{t.changeCity}</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.action}
            activeOpacity={0.75}
            onPress={() => navigation.navigate('QiblaCompass', { city, coordinates: currentCoordinates })}
            accessibilityRole="button"
          >
            <Ionicons name="compass" size={20} color={UI_COLORS.mint} />
            <Text style={styles.actionLabel} numberOfLines={1}>
              {t.qiblaShort}{qiblaBearing !== null ? ` ${ltr(`${Math.round(qiblaBearing)}°`)}` : ''}
            </Text>
            {distanceToKaabaKm !== null ? (
              <Text style={styles.actionDetail} numberOfLines={1}>{ltr(`${distanceToKaabaKm.toFixed(0)} km`)}</Text>
            ) : null}
          </TouchableOpacity>
          <TouchableOpacity style={styles.action} activeOpacity={0.75} onPress={() => navigation.navigate('Calendar')} accessibilityRole="button">
            <Ionicons name="calendar" size={20} color={UI_COLORS.mint} />
            <Text style={styles.actionLabel} numberOfLines={1}>{t.islamicCalendar}</Text>
          </TouchableOpacity>
        </View>

        {prayers.length > 0 ? (
          <>
            <SectionHeader title={t.todaysPrayerSchedule} />
            <View style={styles.schedule}>
              {prayers.map((prayer, i) => {
                const isNext = nextPrayer?.name === prayer.name && !nextPrayer?.isTomorrow;
                const past = isPrayerPast(prayer.name);
                const name = PRAYER_LABELS[prayer.name] ?? prayer.name;
                return (
                  <React.Fragment key={prayer.name}>
                    <View style={[styles.row, i > 0 && styles.rowDivider, isNext && styles.rowNext]}>
                      <Ionicons
                        name={PRAYER_ICONS[prayer.name] ?? 'time-outline'}
                        size={20}
                        color={isNext ? UI_COLORS.mint : past ? UI_COLORS.textLight : UI_COLORS.gold}
                      />
                      <Text style={[styles.rowName, past && styles.rowPast, isNext && styles.rowActive]}>{name}</Text>
                      <Text style={[styles.rowTime, past && styles.rowPast, isNext && styles.rowActive]}>
                        {formatTimeFromRaw(prayer.time)}
                      </Text>
                      <TouchableOpacity
                        style={[styles.bell, prayer.enabled && styles.bellOn]}
                        onPress={() => togglePrayer(i)}
                        accessibilityRole="switch"
                        accessibilityState={{ checked: prayer.enabled }}
                        accessibilityLabel={`${t.athanAlert} ${name}`}
                        hitSlop={6}
                      >
                        <Ionicons
                          name={prayer.enabled ? 'notifications' : 'notifications-off-outline'}
                          size={17}
                          color={prayer.enabled ? UI_COLORS.mint : UI_COLORS.textLight}
                        />
                      </TouchableOpacity>
                    </View>

                    {/* Sunrise marker between Fajr and Dhuhr */}
                    {prayer.name === 'Fajr' && todaySchedule?.timings.Sunrise ? (
                      <View style={styles.sunriseRow}>
                        <Ionicons name="sunny-outline" size={14} color={UI_COLORS.textMuted} />
                        <Text style={styles.sunriseText}>{t.sunriseLabel}</Text>
                        <Text style={styles.sunriseText}>{formatTimeFromRaw(todaySchedule.timings.Sunrise)}</Text>
                      </View>
                    ) : null}
                  </React.Fragment>
                );
              })}
            </View>
          </>
        ) : null}

        {/* Night worship times */}
        {todaySchedule && (todaySchedule.timings.Midnight || todaySchedule.timings.Lastthird) ? (
          <>
            <SectionHeader title={t.nightTimes} />
            <Text style={styles.nightSubtitle}>{t.nightTimesSubtitle}</Text>
            <View style={styles.nightRow}>
              {todaySchedule.timings.Midnight ? (
                <View style={styles.nightPill}>
                  <Ionicons name="moon-outline" size={18} color={UI_COLORS.gold} />
                  <Text style={styles.nightPillLabel}>{t.midnightLabel}</Text>
                  <Text style={styles.nightPillValue}>{formatTimeFromRaw(todaySchedule.timings.Midnight)}</Text>
                </View>
              ) : null}
              {todaySchedule.timings.Lastthird ? (
                <View style={styles.nightPill}>
                  <Ionicons name="moon" size={18} color={UI_COLORS.gold} />
                  <Text style={styles.nightPillLabel}>{t.lastThirdLabel}</Text>
                  <Text style={styles.nightPillValue}>{formatTimeFromRaw(todaySchedule.timings.Lastthird)}</Text>
                </View>
              ) : null}
            </View>
          </>
        ) : null}

        {/* Weekly timetable */}
        {prayerScheduleWindow.length > 1 && (
          <View style={styles.weeklyCard}>
            <TouchableOpacity style={styles.weeklyHeader} onPress={() => setShowWeekly((v) => !v)}>
              <Text style={styles.weeklyTitle}>{t.weeklyTimetable}</Text>
              <Ionicons name={showWeekly ? 'chevron-up' : 'chevron-down'} size={16} color={UI_COLORS.textMuted} />
            </TouchableOpacity>

            {showWeekly && (
              <View style={styles.weeklyTable}>
                <View style={styles.weeklyRow}>
                  <Text style={[styles.weeklyCell, styles.weeklyHeadCell, styles.weeklyDayCell]}></Text>
                  {PRAYER_NAMES.map((name) => (
                    <Text key={name} style={[styles.weeklyCell, styles.weeklyHeadCell]}>
                      {(PRAYER_LABELS[name] ?? name).slice(0, 6)}
                    </Text>
                  ))}
                </View>
                {prayerScheduleWindow.map((day) => {
                  const date = dateKeyToLocalDate(day.dateKey);
                  const isToday = day.dateKey === toLocalDateKey(new Date());
                  const weekday = date.toLocaleDateString(lang === 'ar' ? 'ar' : 'en', { weekday: 'short' });
                  return (
                    <View key={day.dateKey} style={[styles.weeklyRow, isToday && styles.weeklyRowToday]}>
                      <Text style={[styles.weeklyCell, styles.weeklyDayCell, isToday && styles.weeklyCellToday]}>
                        {weekday} {date.getDate()}
                      </Text>
                      {PRAYER_NAMES.map((name) => (
                        <Text key={name} style={[styles.weeklyCell, isToday && styles.weeklyCellToday]}>
                          {formatTimeFromRaw(day.timings[name])}
                        </Text>
                      ))}
                    </View>
                  );
                })}
              </View>
            )}
          </View>
        )}

        {/* Note */}
        <Text style={styles.note}>{t.athanScheduleNote}</Text>
        {Platform.OS === 'android' && !exactAlarmEnabled ? (
          <TouchableOpacity style={styles.exactAlarmWarningCard} onPress={promptExactAlarmAccess}>
            <Text style={styles.exactAlarmWarningTitle}>{t.exactAlarmWarningTitle}</Text>
            <Text style={styles.exactAlarmWarningText}>{t.exactAlarmWarningBody}</Text>
          </TouchableOpacity>
        ) : null}
      </ScrollView>

    {/* City and calculation method */}
    <Modal
      visible={showLocationSheet}
      transparent
      animationType="slide"
      onRequestClose={() => setShowLocationSheet(false)}
    >
      <DirectionRoot>
        <KeyboardAvoidingView style={styles.sheetRoot} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
          <Pressable style={styles.sheetBackdrop} onPress={() => setShowLocationSheet(false)} />
          <View style={styles.sheet}>
            <View style={styles.sheetHandle} />
            <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
              <View style={styles.sheetHeader}>
                <View style={styles.sheetHeaderText}>
                  <Text style={styles.sheetCaption}>{t.athanTimesFor}</Text>
                  <Text style={styles.sheetCity}>{city}</Text>
                </View>
                <TouchableOpacity style={styles.locationButton} onPress={handleLocate} disabled={fetchingLocation}>
                  <Ionicons name="navigate" size={15} color={UI_COLORS.mint} />
                  <Text style={styles.locationButtonText}>{t.locate}</Text>
                </TouchableOpacity>
              </View>

              <View style={styles.searchRow}>
                <Ionicons name="search" size={16} color={UI_COLORS.textMuted} />
                <TextInput
                  style={styles.cityInput}
                  placeholder={t.searchCity}
                  placeholderTextColor="rgba(255,255,255,0.35)"
                  value={searchInput}
                  onChangeText={setSearchInput}
                  autoCapitalize="words"
                  autoCorrect={false}
                  underlineColorAndroid="transparent"
                />
                {searchInput.length > 0 && (
                  <TouchableOpacity onPress={() => { setSearchInput(''); setSuggestions([]); }} hitSlop={8}>
                    <Ionicons name="close" size={16} color={UI_COLORS.textMuted} />
                  </TouchableOpacity>
                )}
              </View>

              {suggestionsLoading ? (
                <View style={styles.suggestionsLoadingRow}>
                  <ActivityIndicator size="small" color={UI_COLORS.mint} />
                  <Text style={styles.sheetCaption}>{t.searchingText}</Text>
                </View>
              ) : (
                suggestions.map((item) => (
                  <TouchableOpacity key={item} style={styles.suggestionItem} onPress={() => handleSelectSuggestion(item)}>
                    <Ionicons name="location-outline" size={15} color={UI_COLORS.mint} />
                    <Text style={styles.suggestionText}>{item}</Text>
                  </TouchableOpacity>
                ))
              )}

              {searchInput.trim().length >= 3 && suggestions.length === 0 && !suggestionsLoading && (
                <TouchableOpacity style={styles.updateButton} onPress={handleManualUpdate}>
                  <Text style={styles.updateButtonText}>{t.useThisCity} "{searchInput.trim()}"</Text>
                </TouchableOpacity>
              )}

              <Text style={styles.sheetSection}>{t.calcMethod}</Text>
              {CALCULATION_METHODS.map((method) => {
                const isActive = method.id === methodId;
                return (
                  <TouchableOpacity
                    key={method.id}
                    style={[styles.methodOption, isActive && styles.methodOptionActive]}
                    onPress={() => handleSelectMethod(method.id)}
                  >
                    <Text style={[styles.methodOptionText, isActive && styles.methodOptionTextActive]}>
                      {lang === 'ar' ? method.labelAr : method.label}
                    </Text>
                    {isActive && <Ionicons name="checkmark" size={16} color={UI_COLORS.mint} />}
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </DirectionRoot>
    </Modal>
    </GlassBackground>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  loadingText: { marginTop: 16, fontSize: 16, color: UI_COLORS.text },
  scrollContent: { padding: 16, paddingBottom: 40 },

  actions: { flexDirection: 'row', gap: 10, marginBottom: 6 },
  action: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: 76,
    paddingHorizontal: 6,
    backgroundColor: UI_COLORS.card,
    borderRadius: UI_RADII.lg,
    borderWidth: 1,
    borderColor: UI_COLORS.cardBorder,
  },
  actionLabel: { fontSize: 12, fontWeight: '700', color: UI_COLORS.white, textAlign: 'center' },
  actionDetail: { fontSize: 11, color: UI_COLORS.textMuted, marginTop: -4 },

  schedule: {
    backgroundColor: UI_COLORS.card,
    borderRadius: UI_RADII.lg,
    borderWidth: 1,
    borderColor: UI_COLORS.cardBorder,
    overflow: 'hidden',
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 58, paddingHorizontal: 14 },
  rowDivider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: UI_COLORS.divider },
  rowNext: { backgroundColor: UI_COLORS.mintSoft },
  rowName: { flex: 1, fontSize: 17, fontWeight: '700', color: UI_COLORS.white },
  rowTime: { fontSize: 17, fontWeight: '600', color: UI_COLORS.white, fontVariant: ['tabular-nums'] },
  rowPast: { color: UI_COLORS.textLight },
  rowActive: { color: UI_COLORS.mint },
  bell: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  bellOn: { backgroundColor: UI_COLORS.mintSoft },
  sunriseRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: UI_COLORS.divider,
    backgroundColor: 'rgba(0,0,0,0.12)',
  },
  sunriseText: { fontSize: 12, color: UI_COLORS.textMuted },

  nightSubtitle: { fontSize: 12, color: UI_COLORS.textMuted, marginTop: -6, marginBottom: 10 },
  nightRow: { flexDirection: 'row', gap: 10 },
  nightPill: {
    flex: 1,
    alignItems: 'center',
    backgroundColor: UI_COLORS.card,
    borderRadius: UI_RADII.lg,
    borderWidth: 1,
    borderColor: UI_COLORS.cardBorder,
    paddingVertical: 14,
    paddingHorizontal: 8,
  },
  nightPillLabel: { fontSize: 12, color: UI_COLORS.textSoft, marginTop: 6, textAlign: 'center' },
  nightPillValue: { fontSize: 20, fontWeight: '800', color: UI_COLORS.white, marginTop: 2 },

  weeklyCard: {
    marginTop: 14,
    backgroundColor: UI_COLORS.card,
    borderRadius: UI_RADII.lg,
    borderWidth: 1,
    borderColor: UI_COLORS.cardBorder,
    paddingHorizontal: 14,
  },
  weeklyHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', minHeight: 50 },
  weeklyTitle: { fontSize: 15, fontWeight: '700', color: UI_COLORS.white },
  weeklyTable: {
    marginTop: 12,
  },
  weeklyRow: {
    flexDirection: 'row',
    paddingVertical: 6,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(255,255,255,0.1)',
  },
  weeklyRowToday: {
    backgroundColor: 'rgba(31,157,85,0.14)',
    borderRadius: UI_RADII.sm,
  },
  weeklyCell: {
    flex: 1,
    fontSize: 11,
    color: UI_COLORS.textMuted,
    textAlign: 'center',
    fontVariant: ['tabular-nums'],
  },
  weeklyHeadCell: {
    fontWeight: '700',
    color: 'rgba(255,255,255,0.55)',
  },
  weeklyDayCell: {
    flex: 1.2,
    textAlign: 'left',
    paddingStart: 4,
    fontWeight: '700',
  },
  weeklyCellToday: {
    color: '#5ddb92',
  },

  note: { fontSize: 13, color: UI_COLORS.textMuted, textAlign: 'center', marginTop: 20, fontStyle: 'italic', lineHeight: 19 },
  exactAlarmWarningCard: {
    marginTop: 12,
    backgroundColor: 'rgba(224,185,0,0.15)',
    borderColor: 'rgba(224,185,0,0.3)',
    borderWidth: 1,
    borderRadius: UI_RADII.md,
    paddingVertical: 10,
    paddingHorizontal: 12,
  },
  exactAlarmWarningTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#e0b900',
    marginBottom: 2,
    textAlign: 'center',
  },
  exactAlarmWarningText: {
    fontSize: 12,
    color: 'rgba(255,255,255,0.6)',
    textAlign: 'center',
    lineHeight: 18,
  },

  // Autocomplete

  sheetRoot: { flex: 1, justifyContent: 'flex-end' },
  sheetBackdrop: { flex: 1, backgroundColor: 'rgba(5,18,31,0.55)' },
  sheet: {
    maxHeight: '82%',
    backgroundColor: '#123440',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 18,
    paddingBottom: 30,
  },
  sheetHandle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: UI_COLORS.border, marginVertical: 10 },
  sheetHeader: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 14 },
  sheetHeaderText: { flex: 1 },
  sheetCaption: { fontSize: 12, color: UI_COLORS.textMuted },
  sheetCity: { fontSize: 22, fontWeight: '800', color: UI_COLORS.white },
  sheetSection: { fontSize: 15, fontWeight: '700', color: UI_COLORS.white, marginTop: 18, marginBottom: 6 },
  locationButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: UI_COLORS.mintSoft,
    borderRadius: 18,
    paddingHorizontal: 14,
    minHeight: 36,
  },
  locationButtonText: { fontSize: 13, fontWeight: '700', color: UI_COLORS.mint },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: UI_COLORS.card,
    borderRadius: UI_RADII.sm,
    borderWidth: 1,
    borderColor: UI_COLORS.cardBorder,
    paddingHorizontal: 12,
  },
  cityInput: { flex: 1, fontSize: 15, color: UI_COLORS.white, paddingVertical: 11 },
  suggestionsLoadingRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 12 },
  suggestionItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 44,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: UI_COLORS.divider,
  },
  suggestionText: { flex: 1, fontSize: 15, color: UI_COLORS.white },
  updateButton: { backgroundColor: UI_COLORS.primary, borderRadius: UI_RADII.sm, paddingVertical: 12, alignItems: 'center', marginTop: 10 },
  updateButtonText: { color: UI_COLORS.white, fontWeight: '700', fontSize: 14 },
  methodOption: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 10,
    minHeight: 44,
    paddingHorizontal: 12,
    borderRadius: UI_RADII.sm,
  },
  methodOptionActive: { backgroundColor: UI_COLORS.mintSoft },
  methodOptionText: { flex: 1, fontSize: 14, color: UI_COLORS.textSoft },
  methodOptionTextActive: { color: UI_COLORS.mint, fontWeight: '700' },
});
