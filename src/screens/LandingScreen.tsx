import React, { useCallback, useEffect, useRef, useState, useMemo } from 'react';
import { getPageBookmark, getLastViewedPage } from './MushafReaderScreen';
import { View, Text, StyleSheet, TouchableOpacity, ScrollView, Modal, Pressable, TextInput, AppState, ActivityIndicator } from 'react-native';
import { useNavigation, useFocusEffect } from '@react-navigation/native';
import type { NativeStackNavigationProp as StackNavigationProp } from '@react-navigation/native-stack';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { UI_COLORS, UI_RADII, UI_GRADIENTS } from '../theme/ui';
import { Card, SectionHeader, Tile, TileGrid } from '../components/ui';
import { useSettings } from '../context/SettingsContext';
import { useThemedAlert } from '../context/ThemedAlertContext';
import { resolveArabicFontFamily } from '../theme/fonts';
import { getVerseOfDay, getVerseTranslation } from '../services/verseOfDay';
import { fetchRandomDailyHadith, type DailyHadith } from '../services/hadithService';
import { ASK_ENABLED } from '../config/features';
import { ltr } from '../utils/ltr';
import { useLanguage } from '../i18n';
import useSurahName from '../hooks/useSurahName';
import {
  getReadingProgress,
  getReadingStreak,
  getCompletedSurahCount,
  getLastRead,
  type LastReadPosition,
  type ReadingProgress,
  type ReadingStreak,
} from '../services/readingProgressService';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { fetchSurahs } from '../services/quranApi';
import { getBookmarks } from '../services/bookmarkService';
import { fetchDailyPersonalizedAyah, type DailyAyah } from '../services/aiService';
import { hydrateDailyAyah } from '../services/aiVerses';
import ReportAiButton from '../components/ReportAiButton';
import { hasAiConsent, subscribeAiConsent } from '../services/aiConsent';
import {
  getKhatmah,
  startKhatmah,
  endKhatmah,
  getKhatmahStatus,
  type KhatmahPlan,
} from '../services/khatmahService';
import { getReviewSchedule, getDueVerseKeys } from '../services/memorizationService';
import { refreshDailyReminder, scheduleStreakProtection } from '../services/dailyReminderService';
import { refreshFridayKahfReminder } from '../services/fridayKahfService';
import { refreshAthanSchedule } from '../services/athanScheduler';
import { getRamadanStatus, countdownTo, type RamadanStatus } from '../services/ramadanService';
import { getHijriToday, getHijriMonthName } from '../services/islamicEventsService';
import NextPrayerHero from '../components/NextPrayerHero';
import Chevron from '../components/Chevron';
import DirectionRoot from '../components/DirectionRoot';
import { toLocalDateKey } from '../services/prayerTimesService';

type RootStackParamList = {
  QuranTab: undefined;
  AskTab: undefined;
  Athkar: { period?: 'morning' | 'evening'; nonce?: number } | undefined;
  Bookmarks: { initialTag?: 'memorize' | 'read'; nonce?: number } | undefined;
  Calendar: undefined;
  QuranPlayer: undefined;
  Settings: undefined;
  Stats: undefined;
  PrayerTab: undefined;
};

export default function LandingScreen() {
  const navigation = useNavigation<StackNavigationProp<RootStackParamList>>();
  const { t, lang } = useLanguage();
  const { showAlert } = useThemedAlert();
  const surahName = useSurahName();
  const [progress, setProgress] = useState<ReadingProgress | null>(null);
  const [streak, setStreak] = useState<ReadingStreak | null>(null);
  const [surahs, setSurahs] = useState<any[]>([]);
  const [dailyAyah, setDailyAyah] = useState<DailyAyah | null>(null);
  const [loadingDailyAyah, setLoadingDailyAyah] = useState(false);
  const [lastRead, setLastRead] = useState<LastReadPosition | null>(null);
  const [mushafPage, setMushafPage] = useState<number | null>(null);
  const insets = useSafeAreaInsets();
  const [khatmah, setKhatmah] = useState<KhatmahPlan | null>(null);
  const [showKhatmahModal, setShowKhatmahModal] = useState(false);
  const [customDaysInput, setCustomDaysInput] = useState('');
  const [dueReviewCount, setDueReviewCount] = useState(0);
  const [ramadan, setRamadan] = useState<RamadanStatus | null>(null);
  const [dailyAyahExpanded, setDailyAyahExpanded] = useState(false);
  // Bumped on focus and on returning from background so time-of-day chips
  // recompute — without this, a chip built the previous evening survives
  // an overnight backgrounded app.
  const [lastActiveAt, setLastActiveAt] = useState(() => Date.now());

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') setLastActiveAt(Date.now());
    });
    return () => subscription.remove();
  }, []);

  const { settings } = useSettings();
  const arabicFont = resolveArabicFontFamily(settings.arabicFontFamily);
  const [hadith, setHadith] = useState<DailyHadith | null>(null);
  const [hadithExpanded, setHadithExpanded] = useState(false);
  const [translation, setTranslation] = useState('');

  useFocusEffect(
    useCallback(() => {
      setLastActiveAt(Date.now());
      Promise.all([getReadingProgress(), getReadingStreak()]).then(([p, s]) => {
        setProgress(p);
        setStreak(s);
      });
      getKhatmah().then(setKhatmah);
      getLastRead().then(setLastRead).catch(() => {});
      // Same page the Quran tab offers, so the two screens agree
      Promise.all([getPageBookmark(), getLastViewedPage()])
        .then(([bookmark, viewed]) => setMushafPage(bookmark?.page ?? viewed ?? null))
        .catch(() => {});
      getRamadanStatus().then(setRamadan).catch(() => {});
      Promise.all([getBookmarks(), getReviewSchedule()]).then(([bookmarks, schedule]) => {
        const memorizeList = bookmarks.filter((b) => b.tag === 'memorize');
        setDueReviewCount(
          getDueVerseKeys(memorizeList.map((b) => `${b.surahId}:${b.ayahNum}`), schedule).length
        );
      });
    }, [])
  );

  const khatmahStatus = khatmah ? getKhatmahStatus(khatmah) : null;

  const handleStartKhatmah = useCallback((days: number) => {
    if (!days || days < 1 || days > 365) return;
    startKhatmah(days).then((plan) => {
      setKhatmah(plan);
      setShowKhatmahModal(false);
      setCustomDaysInput('');
    });
  }, []);

  const handleEndKhatmah = useCallback(() => {
    showAlert({
      title: t.endKhatmah,
      message: t.endKhatmahConfirm,
      variant: 'danger',
      buttons: [
        { text: t.cancel, role: 'cancel' },
        {
          text: t.endKhatmah,
          role: 'destructive',
          onPress: () => endKhatmah().then(() => setKhatmah(null)),
        },
      ],
    });
  }, [t, showAlert]);

  const khatmahNextPage = khatmah && khatmah.readPages.length > 0
    ? Math.min(604, Math.max(...khatmah.readPages) + 1)
    : 1;

  const openSurahById = useCallback((surahId: number, initialAyah?: number) => {
    const surah = surahs.find((s: any) => Number(s.id) === surahId);
    if (surah) {
      (navigation as any).navigate('Surah', {
        surah,
        surahs,
        ...(initialAyah ? { initialAyah, scrollNonce: Date.now() } : {}),
      });
    } else {
      navigation.navigate('QuranTab');
    }
  }, [navigation, surahs]);

  useEffect(() => {
    fetchSurahs().then(setSurahs);
  }, []);

  // Rotate the next week of reminder content and arm streak protection
  useEffect(() => {
    refreshDailyReminder(lang).catch(() => {});
    void refreshAthanSchedule();
    refreshFridayKahfReminder(lang).catch(() => {});
    getReadingStreak()
      .then((s) => scheduleStreakProtection(s, lang))
      .catch(() => {});
  }, [lang]);

  const [aiAllowed, setAiAllowed] = useState(false);
  useEffect(() => {
    hasAiConsent().then(setAiAllowed);
    return subscribeAiConsent(setAiAllowed);
  }, []);

  useEffect(() => {
    const loadDailyAyah = async () => {
      const cacheKey = '@quran_pulse_daily_ayah';
      const today = toLocalDateKey(new Date());

      const cached = await AsyncStorage.getItem(cacheKey);
      if (cached) {
        const parsed = JSON.parse(cached) as { date: string; lang?: string; ayah: DailyAyah };
        if (parsed.date === today) {
          // Older versions cached the model's own Arabic, so hydrate this too
          setDailyAyah(await hydrateDailyAyah(parsed.ayah));
          if (parsed.lang === lang) return;
        }
      }

      // No loading card while AI is off; this re-runs once it is allowed
      if (!(await hasAiConsent())) return;

      setLoadingDailyAyah(true);
      try {
        const [progressData, bookmarks] = await Promise.all([getReadingProgress(), getBookmarks()]);
        const recentSurahs = Object.keys(progressData.surahsRead).slice(0, 5);
        const bookmarkTags = [...new Set(bookmarks.map(b => b.surahName))].slice(0, 5);

        const reply = await fetchDailyPersonalizedAyah(recentSurahs, bookmarkTags, lang);
        const ayah = reply ? await hydrateDailyAyah(reply) : null;
        if (ayah) {
          setDailyAyah(ayah);
          await AsyncStorage.setItem(cacheKey, JSON.stringify({ date: today, lang, ayah }));
        }
      } catch {
        // Silent fail — daily ayah is optional
      } finally {
        setLoadingDailyAyah(false);
      }
    };

    void loadDailyAyah();
  }, [lang, aiAllowed]);

  useEffect(() => {
    fetchRandomDailyHadith().then(setHadith).catch(() => {});
  }, [lastActiveAt]);

  const now = new Date(lastActiveAt);
  const offlineVerse = useMemo(() => getVerseOfDay(new Date(lastActiveAt)), [lastActiveAt]);
  const verse = dailyAyah ?? offlineVerse;
  const verseSurah = surahs.find((s: any) => Number(s.id) === verse.surahId);
  const verseSurahName = surahName(verse.surahId, verseSurah?.name_simple ?? '');

  useEffect(() => {
    let active = true;
    setTranslation('');
    if (lang !== 'ar') {
      getVerseTranslation(verse.surahId, verse.ayahNumber, settings.translationId).then((text) => {
        if (active) setTranslation(text);
      });
    }
    return () => {
      active = false;
    };
  }, [verse.surahId, verse.ayahNumber, lang, settings.translationId]);

  const hour = now.getHours();
  const athkarPeriod: 'morning' | 'evening' = hour >= 4 && hour < 15 ? 'morning' : 'evening';
  const suhoor = ramadan?.isRamadan && ramadan.fajr ? countdownTo(ramadan.fajr) : null;
  const iftar = ramadan?.isRamadan && ramadan.maghrib ? countdownTo(ramadan.maghrib) : null;
  const khatmahActive = khatmahStatus && !khatmahStatus.completed;
  const openKhatmah = () =>
    (navigation as any).navigate('MushafReader', { juzNumber: 1, initialPage: khatmahNextPage });

  return (
    <LinearGradient colors={UI_GRADIENTS.heroLight} style={styles.container}>
      <ScrollView
        contentContainerStyle={[styles.scrollContent, { paddingTop: insets.top + 8 }]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.header}>
          <View style={styles.headerText}>
            <Text style={styles.greeting}>{t.greeting}</Text>
            <Text style={styles.tagline}>{t.todaySubtitle}</Text>
          </View>
        </View>

        <NextPrayerHero onPress={() => navigation.navigate('PrayerTab')} />

        {ramadan?.isRamadan ? (
          <Card style={styles.ramadanCard}>
            <Ionicons name="moon" size={22} color={UI_COLORS.gold} />
            <Text style={styles.ramadanText}>
              {suhoor ? `${t.suhoorEndsIn} ${suhoor}` : iftar ? `${t.iftarIn} ${iftar}` : t.ramadanMubarak}
            </Text>
          </Card>
        ) : null}

        <View style={styles.verseCard}>
          <View style={styles.verseHeader}>
            <Text style={styles.verseLabel}>{dailyAyah ? t.dailyAyah : t.verseOfTheDay}</Text>
            {dailyAyah ? <Text style={styles.verseBadge}>{t.selectedForYou}</Text> : null}
          </View>
          <Text style={[styles.verseArabic, arabicFont ? { fontFamily: arabicFont } : null]}>{verse.arabicText}</Text>
          {translation ? <Text style={styles.verseTranslation}>{translation}</Text> : null}
          {dailyAyah && dailyAyahExpanded ? (
            <View style={styles.reasonBox}>
              <Text style={styles.reasonText}>{dailyAyah.reason}</Text>
              <ReportAiButton feature="daily-ayah" content={`${dailyAyah.verseKey}: ${dailyAyah.reason}`} light />
            </View>
          ) : null}
          {loadingDailyAyah && !dailyAyah ? (
            <View style={styles.choosing}>
              <ActivityIndicator size="small" color={UI_COLORS.mint} />
              <Text style={styles.choosingText}>{t.choosingVerse}</Text>
            </View>
          ) : null}
          <View style={styles.verseFooter}>
            <Text style={styles.verseRef}>
              {verseSurahName} · {ltr(`${verse.surahId}:${verse.ayahNumber}`)}
            </Text>
            <View style={styles.verseActions}>
              {dailyAyah ? (
                <TouchableOpacity style={styles.verseButton} onPress={() => setDailyAyahExpanded((v) => !v)}>
                  <Text style={styles.verseButtonText}>{dailyAyahExpanded ? t.dailyAyahLess : t.dailyAyahMore}</Text>
                </TouchableOpacity>
              ) : null}
              <TouchableOpacity
                style={[styles.verseButton, styles.verseButtonPrimary]}
                onPress={() => openSurahById(verse.surahId, verse.ayahNumber)}
              >
                <Ionicons name="book-outline" size={14} color={UI_COLORS.mint} />
                <Text style={styles.verseButtonText}>{t.openVerse}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>

        <SectionHeader title={t.continueSection} />
        {lastRead || !mushafPage ? (
          <TouchableOpacity
            style={styles.continueCard}
            activeOpacity={0.8}
            onPress={() => (lastRead ? openSurahById(lastRead.surahId, lastRead.ayahNum) : navigation.navigate('QuranTab'))}
          >
            <View style={styles.continueIcon}>
              <Ionicons name="book" size={22} color={UI_COLORS.mint} />
            </View>
            <View style={styles.continueText}>
              <Text style={styles.continueLabel}>{lastRead ? t.continueReading : t.startReading}</Text>
              <Text style={styles.continueTitle} numberOfLines={1}>
                {lastRead
                  ? `${surahName(lastRead.surahId, lastRead.surahName)} · ${t.ayah} ${lastRead.ayahNum}`
                  : t.startReadingHint}
              </Text>
            </View>
            <Chevron size={18} color={UI_COLORS.textLight} />
          </TouchableOpacity>
        ) : null}
        {mushafPage ? (
          <TouchableOpacity
            style={styles.continueCard}
            activeOpacity={0.8}
            onPress={() => (navigation as any).navigate('MushafReader', { juzNumber: 1, initialPage: mushafPage })}
          >
            <View style={styles.continueIcon}>
              <Ionicons name="bookmark" size={22} color={UI_COLORS.gold} />
            </View>
            <View style={styles.continueText}>
              <Text style={styles.continueLabel}>{lastRead ? t.readLikeMushaf : t.continueReading}</Text>
              <Text style={styles.continueTitle} numberOfLines={1}>{`${t.page} ${mushafPage}`}</Text>
            </View>
            <Chevron size={18} color={UI_COLORS.textLight} />
          </TouchableOpacity>
        ) : null}

        {khatmahStatus ? (
          <TouchableOpacity style={styles.khatmahCard} activeOpacity={0.8} onPress={openKhatmah} onLongPress={handleEndKhatmah}>
            <View style={styles.khatmahTop}>
              <Text style={styles.khatmahTitle}>{t.khatmah}</Text>
              <Text style={styles.khatmahPercent}>{ltr(`${khatmahStatus.percent}%`)}</Text>
            </View>
            <View style={styles.khatmahTrack}>
              <View style={[styles.khatmahFill, { width: `${khatmahStatus.percent}%` }]} />
            </View>
            <Text style={styles.khatmahHint}>
              {khatmahStatus.completed
                ? t.khatmahDone
                : khatmahActive && khatmahStatus.leftToday > 0
                  ? `${khatmahStatus.leftToday} ${t.pagesLeftToday}`
                  : t.khatmahTodayDone}
            </Text>
          </TouchableOpacity>
        ) : (
          <TouchableOpacity style={styles.khatmahCard} activeOpacity={0.8} onPress={() => setShowKhatmahModal(true)}>
            <View style={styles.khatmahStart}>
              <Ionicons name="add-circle" size={24} color={UI_COLORS.gold} />
              <View style={styles.continueText}>
                <Text style={styles.khatmahTitle}>{t.startKhatmah}</Text>
                <Text style={styles.khatmahHint}>{t.khatmahIntro}</Text>
              </View>
            </View>
          </TouchableOpacity>
        )}

        {now.getDay() === 5 ? (
          <TouchableOpacity style={styles.fridayCard} activeOpacity={0.8} onPress={() => openSurahById(18)}>
            <Ionicons name="star" size={18} color={UI_COLORS.gold} />
            <Text style={styles.fridayText}>{t.fridayKahfChip}</Text>
            <Chevron size={16} color={UI_COLORS.textLight} />
          </TouchableOpacity>
        ) : null}

        <SectionHeader title={t.dailyWorship} />
        <TouchableOpacity
          style={styles.continueCard}
          activeOpacity={0.8}
          onPress={() => navigation.navigate('Athkar', { period: athkarPeriod, nonce: Date.now() })}
        >
          <View style={styles.continueIcon}>
            <Ionicons name={athkarPeriod === 'morning' ? 'sunny' : 'moon'} size={22} color={UI_COLORS.gold} />
          </View>
          <View style={styles.continueText}>
            <Text style={styles.continueTitle} numberOfLines={1}>
              {athkarPeriod === 'morning' ? t.morningAthkar : t.eveningAthkar}
            </Text>
          </View>
          <Chevron size={18} color={UI_COLORS.textLight} />
        </TouchableOpacity>
        {dueReviewCount > 0 ? (
          <TouchableOpacity
            style={styles.continueCard}
            activeOpacity={0.8}
            onPress={() => navigation.navigate('Bookmarks', { initialTag: 'memorize', nonce: Date.now() })}
          >
            <View style={styles.continueIcon}>
              <Ionicons name="repeat" size={22} color={UI_COLORS.mint} />
            </View>
            <View style={styles.continueText}>
              <Text style={styles.continueLabel}>{t.dueForReview}</Text>
              <Text style={styles.continueTitle} numberOfLines={1}>{`${dueReviewCount} ${t.verses}`}</Text>
            </View>
            <Chevron size={18} color={UI_COLORS.textLight} />
          </TouchableOpacity>
        ) : null}

        {hadith ? (
          <>
            <SectionHeader title={t.hadithOfTheDay} />
            <TouchableOpacity activeOpacity={0.85} onPress={() => setHadithExpanded((v) => !v)}>
              <Card style={styles.hadithCard}>
                <Text
                  style={[styles.hadithArabic, arabicFont ? { fontFamily: arabicFont } : null]}
                  numberOfLines={hadithExpanded ? undefined : 4}
                >
                  {hadith.arabic}
                </Text>
                {lang !== 'ar' ? (
                  <Text style={styles.hadithEnglish} numberOfLines={hadithExpanded ? undefined : 4}>
                    {hadith.english}
                  </Text>
                ) : null}
                <View style={styles.hadithFooter}>
                  <Text style={styles.hadithSource}>{hadith.source}</Text>
                  <Text style={styles.verseButtonText}>{hadithExpanded ? t.showLess : t.readMore}</Text>
                </View>
              </Card>
            </TouchableOpacity>
          </>
        ) : null}

        {progress && streak ? (
          <>
            <SectionHeader title={t.yourJourney} action={t.seeAll} onAction={() => navigation.navigate('Stats')} />
            <View style={styles.stats}>
              {[
                { key: 'streak', icon: 'flame' as const, value: streak.currentStreak, label: t.dayStreak },
                { key: 'ayahs', icon: 'reader' as const, value: progress.totalAyahsRead, label: t.ayahsRead },
                { key: 'surahs', icon: 'checkmark-done' as const, value: getCompletedSurahCount(progress), label: t.surahsCompleted },
              ].map((stat) => (
                <TouchableOpacity key={stat.key} style={styles.stat} activeOpacity={0.8} onPress={() => navigation.navigate('Stats')}>
                  <Ionicons name={stat.icon} size={18} color={stat.key === 'streak' ? UI_COLORS.gold : UI_COLORS.mint} />
                  <Text style={styles.statValue}>{stat.value}</Text>
                  <Text style={styles.statLabel} numberOfLines={2}>{stat.label}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </>
        ) : null}
      </ScrollView>
      {/* Keeps scrolled content from running under the clock */}
      <View style={[styles.statusShade, { height: insets.top }]} pointerEvents="none" />

      <Modal
        visible={showKhatmahModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowKhatmahModal(false)}
      >
        <DirectionRoot>
          <Pressable style={styles.khatmahModalBackdrop} onPress={() => setShowKhatmahModal(false)}>
            <Pressable style={styles.khatmahModalCard} onPress={() => undefined}>
              <Text style={styles.khatmahModalTitle}>{t.startKhatmah}</Text>
              <Text style={styles.khatmahModalSubtitle}>{t.khatmahChooseDays}</Text>
              <View style={styles.khatmahDayOptions}>
                {[30, 60, 90].map((d) => (
                  <TouchableOpacity key={d} style={styles.khatmahDayOption} onPress={() => handleStartKhatmah(d)}>
                    <Text style={styles.khatmahDayOptionNum}>{d}</Text>
                    <Text style={styles.khatmahDayOptionLabel}>{t.days}</Text>
                  </TouchableOpacity>
                ))}
              </View>
              <View style={styles.khatmahCustomRow}>
                <TextInput
                  style={styles.khatmahCustomInput}
                  placeholder={t.enterDays}
                  placeholderTextColor="rgba(255,255,255,0.3)"
                  value={customDaysInput}
                  onChangeText={setCustomDaysInput}
                  keyboardType="number-pad"
                />
                <TouchableOpacity
                  style={styles.khatmahCustomGo}
                  onPress={() => handleStartKhatmah(Number(customDaysInput.trim()))}
                >
                  <Text style={styles.khatmahCustomGoText}>{t.go}</Text>
                </TouchableOpacity>
              </View>
            </Pressable>
          </Pressable>
        </DirectionRoot>
      </Modal>
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  statusShade: { position: 'absolute', top: 0, left: 0, right: 0, backgroundColor: UI_COLORS.header },
  scrollContent: { paddingHorizontal: 16, paddingBottom: 32 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 14 },
  headerText: { flex: 1 },
  greeting: { fontSize: 26, fontWeight: '800', color: UI_COLORS.white },
  tagline: { fontSize: 13, color: UI_COLORS.textSoft, marginTop: 2 },
  ramadanCard: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 14 },
  ramadanText: { flex: 1, fontSize: 15, fontWeight: '700', color: UI_COLORS.gold },
  verseCard: {
    backgroundColor: 'rgba(8,38,34,0.55)',
    borderRadius: UI_RADII.xl,
    borderWidth: 1,
    borderColor: UI_COLORS.goldBorder,
    padding: 18,
    marginBottom: 8,
  },
  verseHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  verseLabel: { fontSize: 13, fontWeight: '700', color: UI_COLORS.gold },
  verseBadge: { fontSize: 11, color: UI_COLORS.textMuted },
  verseArabic: {
    fontSize: 26,
    lineHeight: 50,
    textAlign: 'center',
    color: UI_COLORS.white,
    writingDirection: 'rtl',
  },
  verseTranslation: { fontSize: 15, lineHeight: 23, textAlign: 'center', color: UI_COLORS.textSoft, marginTop: 8 },
  reasonBox: { marginTop: 10, paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: UI_COLORS.divider },
  reasonText: { fontSize: 13, lineHeight: 20, color: UI_COLORS.textSoft, textAlign: 'center' },
  choosing: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 8, marginTop: 10 },
  choosingText: { fontSize: 12, color: UI_COLORS.textMuted },
  verseFooter: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 10,
    marginTop: 14,
  },
  verseRef: { fontSize: 13, fontWeight: '600', color: UI_COLORS.textSoft },
  verseActions: { flexDirection: 'row', gap: 8 },
  verseButton: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, minHeight: 34, borderRadius: 17 },
  verseButtonPrimary: { backgroundColor: UI_COLORS.mintSoft },
  verseButtonText: { fontSize: 13, fontWeight: '700', color: UI_COLORS.mint },
  continueCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: UI_COLORS.card,
    borderRadius: UI_RADII.lg,
    borderWidth: 1,
    borderColor: UI_COLORS.cardBorder,
    padding: 14,
    marginBottom: 10,
  },
  continueIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: UI_COLORS.mintSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  continueText: { flex: 1 },
  continueLabel: { fontSize: 12, color: UI_COLORS.textMuted },
  continueTitle: { fontSize: 16, fontWeight: '700', color: UI_COLORS.white, marginTop: 2 },
  khatmahCard: {
    backgroundColor: UI_COLORS.goldSoft,
    borderRadius: UI_RADII.lg,
    borderWidth: 1,
    borderColor: UI_COLORS.goldBorder,
    padding: 14,
    marginBottom: 8,
  },
  khatmahTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  khatmahStart: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  khatmahTitle: { fontSize: 15, fontWeight: '700', color: UI_COLORS.gold },
  khatmahPercent: { fontSize: 15, fontWeight: '800', color: UI_COLORS.gold },
  khatmahTrack: { height: 6, borderRadius: 3, backgroundColor: 'rgba(0,0,0,0.25)', overflow: 'hidden', marginTop: 10 },
  khatmahFill: { height: '100%', borderRadius: 3, backgroundColor: UI_COLORS.gold },
  khatmahHint: { fontSize: 12, color: UI_COLORS.textSoft, marginTop: 6 },
  fridayCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: UI_COLORS.card,
    borderRadius: UI_RADII.lg,
    padding: 14,
    marginBottom: 8,
  },
  fridayText: { flex: 1, fontSize: 15, fontWeight: '600', color: UI_COLORS.white },
  hadithCard: { marginBottom: 6 },
  hadithArabic: { fontSize: 19, lineHeight: 36, color: UI_COLORS.white, textAlign: 'center', writingDirection: 'rtl' },
  hadithEnglish: { fontSize: 14, lineHeight: 22, color: UI_COLORS.textSoft, marginTop: 10, textAlign: 'center' },
  hadithFooter: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 12, gap: 10 },
  hadithSource: { flex: 1, fontSize: 12, color: UI_COLORS.textMuted },
  stats: { flexDirection: 'row', gap: 10 },
  stat: {
    flex: 1,
    alignItems: 'center',
    backgroundColor: UI_COLORS.card,
    borderRadius: UI_RADII.lg,
    borderWidth: 1,
    borderColor: UI_COLORS.cardBorder,
    paddingVertical: 14,
    paddingHorizontal: 6,
  },
  statValue: { fontSize: 22, fontWeight: '800', color: UI_COLORS.white, marginTop: 4 },
  statLabel: { fontSize: 11, color: UI_COLORS.textMuted, textAlign: 'center', marginTop: 2 },
  khatmahModalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(5,18,31,0.6)',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 30,
  },
  khatmahModalCard: {
    width: '100%',
    backgroundColor: 'rgba(18,46,63,0.97)',
    borderRadius: UI_RADII.lg,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.15)',
    padding: 20,
  },
  khatmahModalTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#f5c778',
    textAlign: 'center',
  },
  khatmahModalSubtitle: {
    fontSize: 13,
    color: 'rgba(255,255,255,0.6)',
    textAlign: 'center',
    marginTop: 6,
    marginBottom: 16,
  },
  khatmahDayOptions: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 14,
  },
  khatmahDayOption: {
    flex: 1,
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderWidth: 1,
    borderColor: 'rgba(245,166,35,0.3)',
    borderRadius: UI_RADII.md,
    paddingVertical: 14,
    alignItems: 'center',
  },
  khatmahDayOptionNum: {
    fontSize: 22,
    fontWeight: '800',
    color: '#f5a623',
  },
  khatmahDayOptionLabel: {
    fontSize: 12,
    color: 'rgba(255,255,255,0.6)',
    marginTop: 2,
  },
  khatmahCustomRow: {
    flexDirection: 'row',
    gap: 10,
  },
  khatmahCustomInput: {
    flex: 1,
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.15)',
    borderRadius: UI_RADII.sm,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 16,
    color: UI_COLORS.white,
    textAlign: 'center',
  },
  khatmahCustomGo: {
    backgroundColor: '#f5a623',
    borderRadius: UI_RADII.sm,
    paddingHorizontal: 22,
    justifyContent: 'center',
  },
  khatmahCustomGoText: {
    fontSize: 15,
    fontWeight: '700',
    color: '#000',
  },
});
