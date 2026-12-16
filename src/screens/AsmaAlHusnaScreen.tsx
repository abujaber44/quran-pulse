import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  View,
  Text,
  FlatList,
  StyleSheet,
  ActivityIndicator,
  TextInput,
  TouchableOpacity,
  TouchableWithoutFeedback,
  ScrollView,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { configurePlaybackAudio } from '../services/audioMode';
import { Ionicons } from '@expo/vector-icons';
import { useSettings } from '../context/SettingsContext';
import { resolveArabicFontFamily } from '../theme/fonts';
import { UI_COLORS, UI_GLASS, UI_RADII, UI_SHADOWS } from '../theme/ui';
import { fetchAthkarContentOnline, AthkarItem, ATHKAR_AUDIO_URLS } from '../services/athkarService';
import {
  getLocalTrackAudioUri,
  downloadTrackAudio,
  deleteTrackAudio,
} from '../services/audioDownloadService';
import GlassBackground from '../components/GlassBackground';
import CompactPlayerCard from '../components/CompactPlayerCard';
import { getAiInsight } from '../services/aiService';
import ReportAiButton from '../components/ReportAiButton';
import { aiErrorMessage } from '../services/aiConsent';
import { onFullAthanStart } from '../services/fullAthanService';
import { useLanguage } from '../i18n';
import { MORNING_ATHKAR, EVENING_ATHKAR } from '../data/athkar';
import { ltr } from '../utils/ltr';
import { claimLockScreen } from '../services/lockScreenOwner';

interface AllahName {
  number: number;
  name: string;
  transliteration: string;
  en: { meaning: string };
}

type FeatureTab = 'athkar' | 'tasbeeh' | 'asma';
type AthkarPeriod = 'morning' | 'evening';

const TASBEEH_TARGET = 33;
const RING_RADIUS = 134;
const TASBEEH_STORAGE_KEY = '@quran_pulse_tasbeeh_daily_state';
const TASBEEH_WORDS = [
  'سُبْحَانَ اللَّهِ',
  'الْحَمْدُ لِلَّهِ',
  'لَا إِلَهَ إِلَّا اللَّهُ',
  'اللَّهُ أَكْبَرُ',
];

type TasbeehDailyState = {
  dateKey: string;
  count: number;
  roundIndex: number;
  cycles: number;
};

const getLocalDateKey = () => {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

export default function AthkarScreen({ route }: any) {
  const insets = useSafeAreaInsets();
  const [activeFeature, setActiveFeature] = useState<FeatureTab>('athkar');
  const [athkarPeriod, setAthkarPeriod] = useState<AthkarPeriod>('morning');

  // Deep link from home smart chips: open directly on the requested
  // morning/evening tab (nonce lets repeated taps re-apply the same period).
  useEffect(() => {
    const period = route?.params?.period;
    if (period === 'morning' || period === 'evening') {
      setActiveFeature('athkar');
      setAthkarPeriod(period);
    } else if (route?.params?.feature) {
      setActiveFeature(route.params.feature);
    }
  }, [route?.params?.period, route?.params?.feature, route?.params?.nonce]);
  const [morningAthkar, setMorningAthkar] = useState<AthkarItem[]>(MORNING_ATHKAR);
  const [eveningAthkar, setEveningAthkar] = useState<AthkarItem[]>(EVENING_ATHKAR);
  const [athkarLoading, setAthkarLoading] = useState(true);
  const [expandedFadlId, setExpandedFadlId] = useState<string | null>(null);
  const [aiExplainId, setAiExplainId] = useState<string | null>(null);
  const [aiExplainText, setAiExplainText] = useState('');
  const [aiExplainLoading, setAiExplainLoading] = useState(false);
  const aiCacheRef = useRef<Map<string, string>>(new Map());

  const [names, setNames] = useState<AllahName[]>([]);
  const [filteredNames, setFilteredNames] = useState<AllahName[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [namesLoading, setNamesLoading] = useState(true);
  const [namesError, setNamesError] = useState<string | null>(null);

  const [tasbeehCount, setTasbeehCount] = useState(0);
  const [tasbeehRoundIndex, setTasbeehRoundIndex] = useState(0);
  const [tasbeehCycles, setTasbeehCycles] = useState(0);
  const [tasbeehStateReady, setTasbeehStateReady] = useState(false);

  const { settings } = useSettings();
  const { t, lang } = useLanguage();
  const isDark = settings.isDarkMode;
  const arabicFontFamily = resolveArabicFontFamily(settings.arabicFontFamily);
  const athkarArabicFontSize = Math.max(24, settings.arabicFontSize - 2);
  const activeAthkarList = useMemo(
    () => (athkarPeriod === 'morning' ? morningAthkar : eveningAthkar),
    [athkarPeriod, morningAthkar, eveningAthkar]
  );

  const athkarPlayer = useAudioPlayer(null, { updateInterval: 250 });
  const athkarPlayerStatus = useAudioPlayerStatus(athkarPlayer);
  const [loadedAudioPeriod, setLoadedAudioPeriod] = useState<AthkarPeriod | null>(null);
  // True from tapping play until audio actually starts — streaming from the
  // network can take a few seconds and the button should show it's working.
  const [audioStarting, setAudioStarting] = useState(false);
  const currentAudioUrl = ATHKAR_AUDIO_URLS[athkarPeriod];
  const athkarTrackId = `athkar-${athkarPeriod}`;
  const [downloadedPeriods, setDownloadedPeriods] = useState<Set<AthkarPeriod>>(new Set());
  const [downloadingPeriod, setDownloadingPeriod] = useState<AthkarPeriod | null>(null);
  const [downloadPct, setDownloadPct] = useState(0);

  // Check which periods already have a local copy on mount / period change
  useEffect(() => {
    let cancelled = false;
    (['morning', 'evening'] as AthkarPeriod[]).forEach((period) => {
      getLocalTrackAudioUri(`athkar-${period}`).then((uri) => {
        if (cancelled) return;
        setDownloadedPeriods((prev) => {
          const next = new Set(prev);
          if (uri) next.add(period);
          else next.delete(period);
          return next;
        });
      });
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleAthkarDownloadPress = async () => {
    if (!currentAudioUrl || downloadingPeriod) return;

    if (downloadedPeriods.has(athkarPeriod)) {
      await deleteTrackAudio(athkarTrackId);
      setDownloadedPeriods((prev) => {
        const next = new Set(prev);
        next.delete(athkarPeriod);
        return next;
      });
      return;
    }

    setDownloadingPeriod(athkarPeriod);
    setDownloadPct(0);
    const uri = await downloadTrackAudio(athkarTrackId, currentAudioUrl, setDownloadPct);
    setDownloadingPeriod(null);
    if (uri) {
      setDownloadedPeriods((prev) => new Set(prev).add(athkarPeriod));
    }
  };

  // Allow athkar audio to keep playing when the app is backgrounded or the
  // screen is locked, same as the Quran player.
  useEffect(() => {
    void configurePlaybackAudio();
  }, []);

  const applyAthkarLockScreenControls = useCallback((period: AthkarPeriod | null) => {
    if (!period) {
      try {
        athkarPlayer.setActiveForLockScreen(false);
      } catch {
        // Player may already be disposed during teardown.
      }
      return;
    }

    try {
      claimLockScreen(athkarPlayer);
      athkarPlayer.setActiveForLockScreen(
        true,
        {
          title: period === 'morning' ? t.morningAthkar : t.eveningAthkar,
          artist: 'Mishary Rashid Alafasy',
          albumTitle: 'Quran Pulse',
        },
        {
          showSeekBackward: true,
          showSeekForward: true,
        }
      );
    } catch (error) {
      console.warn('Lock screen controls unavailable:', error);
    }
  }, [athkarPlayer, t.morningAthkar, t.eveningAthkar]);

  useEffect(() => onFullAthanStart(() => athkarPlayer.pause()), [athkarPlayer]);

  // Stop playback when switching morning/evening (different track)
  useEffect(() => {
    if (loadedAudioPeriod && loadedAudioPeriod !== athkarPeriod) {
      athkarPlayer.pause();
      applyAthkarLockScreenControls(null);
      setLoadedAudioPeriod(null);
      setAudioStarting(false);
    }
  }, [athkarPeriod, loadedAudioPeriod, athkarPlayer, applyAthkarLockScreenControls]);

  // Clear the "starting" spinner the moment audio actually plays
  useEffect(() => {
    if (athkarPlayerStatus.playing) {
      setAudioStarting(false);
    }
  }, [athkarPlayerStatus.playing]);

  useEffect(() => {
    return () => {
      try {
        athkarPlayer.pause();
        athkarPlayer.setActiveForLockScreen(false);
      } catch {
        // Player may already be disposed during teardown
      }
    };
  }, [athkarPlayer]);

  const toggleAthkarAudio = async () => {
    if (!currentAudioUrl) return;
    if (loadedAudioPeriod !== athkarPeriod) {
      setAudioStarting(true);
      const localUri = await getLocalTrackAudioUri(athkarTrackId);
      await configurePlaybackAudio();
      athkarPlayer.replace({ uri: localUri ?? currentAudioUrl });
      athkarPlayer.play();
      setLoadedAudioPeriod(athkarPeriod);
      applyAthkarLockScreenControls(athkarPeriod);
      return;
    }
    if (athkarPlayerStatus.playing) {
      athkarPlayer.pause();
    } else {
      setAudioStarting(true);
      athkarPlayer.play();
    }
  };

  const seekAthkarAudio = async (value: number) => {
    if (athkarPlayerStatus.isLoaded) {
      await athkarPlayer.seekTo(value / 1000);
    }
  };

  useEffect(() => {
    const fetchNames = async () => {
      try {
        const response = await fetch('https://api.aladhan.com/v1/asmaAlHusna');
        const json = await response.json();
        if (json.code === 200) {
          setNames(json.data);
          setFilteredNames(json.data);
          setNamesError(null);
        } else {
          setNamesError(t.namesLoadFailed);
        }
      } catch {
        setNamesError(t.namesNetworkError);
      } finally {
        setNamesLoading(false);
      }
    };

    void fetchNames();
  }, []);

  useEffect(() => {
    const loadTasbeehState = async () => {
      try {
        const savedRaw = await AsyncStorage.getItem(TASBEEH_STORAGE_KEY);
        if (!savedRaw) {
          return;
        }

        const saved = JSON.parse(savedRaw) as TasbeehDailyState;
        const today = getLocalDateKey();
        if (!saved || saved.dateKey !== today) {
          return;
        }

        const safeCount = Math.max(0, Math.min(TASBEEH_TARGET, Number(saved.count) || 0));
        const safeRound = Math.max(0, Math.min(TASBEEH_WORDS.length - 1, Number(saved.roundIndex) || 0));
        const safeCycles = Math.max(0, Number(saved.cycles) || 0);

        setTasbeehCount(safeCount);
        setTasbeehRoundIndex(safeRound);
        setTasbeehCycles(safeCycles);
      } catch (loadError) {
        console.warn('Failed to load tasbeeh daily state:', loadError);
      } finally {
        setTasbeehStateReady(true);
      }
    };

    void loadTasbeehState();
  }, []);

  useEffect(() => {
    if (!tasbeehStateReady) {
      return;
    }

    const persistTasbeehState = async () => {
      const payload: TasbeehDailyState = {
        dateKey: getLocalDateKey(),
        count: tasbeehCount,
        roundIndex: tasbeehRoundIndex,
        cycles: tasbeehCycles,
      };

      try {
        await AsyncStorage.setItem(TASBEEH_STORAGE_KEY, JSON.stringify(payload));
      } catch (saveError) {
        console.warn('Failed to save tasbeeh daily state:', saveError);
      }
    };

    void persistTasbeehState();
  }, [tasbeehCount, tasbeehRoundIndex, tasbeehCycles, tasbeehStateReady]);

  useEffect(() => {
    const loadAthkarOnline = async () => {
      setAthkarLoading(true);
      try {
        const online = await fetchAthkarContentOnline();
        if (online) {
          setMorningAthkar(online.morning.length > 0 ? online.morning : MORNING_ATHKAR);
          setEveningAthkar(online.evening.length > 0 ? online.evening : EVENING_ATHKAR);
          return;
        }
      } catch {
        // fallback remains
      } finally {
        setAthkarLoading(false);
      }

      setMorningAthkar(MORNING_ATHKAR);
      setEveningAthkar(EVENING_ATHKAR);
    };

    void loadAthkarOnline();
  }, []);

  useEffect(() => {
    if (!searchQuery.trim()) {
      setFilteredNames(names);
      return;
    }

    const query = searchQuery.toLowerCase().trim();
    const filtered = names.filter((item) => {
      return (
        item.name.includes(searchQuery) ||
        item.transliteration.toLowerCase().includes(query) ||
        item.en.meaning.toLowerCase().includes(query)
      );
    });

    setFilteredNames(filtered);
  }, [searchQuery, names]);

  const clearSearch = () => {
    setSearchQuery('');
  };

  const handleTasbeehPress = () => {
    setTasbeehCount((prevCount) => {
      if (prevCount < TASBEEH_TARGET) {
        return prevCount + 1;
      }

      setTasbeehRoundIndex((prevRound) => {
        const nextRound = (prevRound + 1) % TASBEEH_WORDS.length;
        if (nextRound === 0) {
          setTasbeehCycles((prevCycles) => prevCycles + 1);
        }
        return nextRound;
      });

      return 1;
    });
  };

  const resetTasbeeh = () => {
    setTasbeehCount(0);
    setTasbeehRoundIndex(0);
    setTasbeehCycles(0);
  };

  const getSmartFadlFallback = (item: AthkarItem) => {
    const periodLabel = athkarPeriod === 'morning' ? 'morning' : 'evening';
    const repeatPart = item.repetitions > 1 ? ` Repeat it ${item.repetitions} times.` : ' Repeat it once.';
    return `This ${periodLabel} dhikr is part of your daily protection and remembrance routine.${repeatPart} Keep consistency for spiritual benefit, calm, and connection with Allah.`;
  };

  const renderAsmaItem = ({ item }: { item: AllahName }) => (
    <View style={styles.nameCard}>
      <Text style={styles.nameNumber}>{item.number}</Text>
      <Text style={[styles.arabicName, arabicFontFamily ? { fontFamily: arabicFontFamily } : null]}>{item.name}</Text>
      {lang !== 'ar' ? (
        <>
          <Text style={styles.transliteration}>{item.transliteration}</Text>
          <Text style={styles.meaning}>{item.en.meaning}</Text>
        </>
      ) : null}
    </View>
  );

  const renderAthkarItem = ({ item }: { item: AthkarItem }) => (
    <View style={[styles.athkarCard]}>
      <View style={styles.athkarHeader}>
        <Text style={styles.athkarTitle}>{item.title}</Text>
        <View style={styles.repeatBadge}>
          <Text style={styles.repeatBadgeText}>{ltr(`×${item.repetitions}`)}</Text>
        </View>
      </View>
      <Text
        style={[
          styles.athkarText,
          { fontSize: athkarArabicFontSize, lineHeight: Math.round(athkarArabicFontSize * 1.45) },
          arabicFontFamily ? { fontFamily: arabicFontFamily } : null,
        ]}
      >
        {item.text}
      </Text>
      <View style={styles.athkarActions}>
          <TouchableOpacity
            style={styles.fadlButton}
            onPress={() => setExpandedFadlId((prev) => (prev === item.id ? null : item.id))}
          >
            <Text style={styles.fadlButtonText}>{expandedFadlId === item.id ? t.hideFadl : t.showFadl}</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.aiExplainButton}
            onPress={async () => {
              if (aiExplainId === item.id) {
                setAiExplainId(null);
                return;
              }
              const cached = aiCacheRef.current.get(item.id);
              if (cached) {
                setAiExplainText(cached);
                setAiExplainId(item.id);
                return;
              }
              setAiExplainId(item.id);
              setAiExplainLoading(true);
              try {
                const insight = await getAiInsight('athkar', {
                  title: item.title,
                  text: item.text,
                  repetitions: item.repetitions,
                  fadl: item.fadl,
                }, undefined, lang);
                aiCacheRef.current.set(item.id, insight);
                setAiExplainText(insight);
              } catch (error) {
                setAiExplainText(aiErrorMessage(error, 'Could not load explanation. Please try again.'));
              } finally {
                setAiExplainLoading(false);
              }
            }}
          >
            <Text style={styles.aiExplainButtonText}>
              {aiExplainId === item.id ? t.hideAi : t.aiExplain}
            </Text>
          </TouchableOpacity>
      </View>
      {expandedFadlId === item.id ? (
        <View style={styles.fadlBox}>
          <Text style={styles.fadlTitle}>{t.fadl}</Text>
          <Text style={[styles.fadlText]}>
            {item.fadl && item.fadl.trim().length > 0
              ? item.fadl
              : item.hadithText && item.hadithText.trim().length > 0
                ? item.hadithText
                : getSmartFadlFallback(item)}
          </Text>
          {item.source && item.source.trim().length > 0 ? (
            <Text style={styles.fadlSourceText}>{t.fadlSource}: {item.source}</Text>
          ) : null}
        </View>
      ) : null}

      {aiExplainId === item.id ? (
        <View style={styles.aiExplainBox}>
          <Text style={styles.aiExplainLabel}>{t.aiExplanation}</Text>
          {aiExplainLoading ? (
            <ActivityIndicator size="small" color={UI_COLORS.mint} style={{ marginTop: 8 }} />
          ) : (
            <>
              <Text style={[styles.aiExplainContent]}>{aiExplainText}</Text>
              <ReportAiButton feature="athkar" content={aiExplainText} light />
            </>
          )}
        </View>
      ) : null}
    </View>
  );

  const renderAthkarSection = () => (
    <>
      <View style={styles.periodTabs}>
        {(['morning', 'evening'] as const).map((period) => {
          const active = athkarPeriod === period;
          return (
            <TouchableOpacity
              key={period}
              style={[styles.periodTab, active && styles.periodTabActive]}
              onPress={() => setAthkarPeriod(period)}
            >
              <Ionicons
                name={period === 'morning' ? 'sunny' : 'moon'}
                size={16}
                color={active ? UI_COLORS.gold : UI_COLORS.textMuted}
              />
              <Text style={[styles.periodTabText, active && styles.periodTabTextActive]}>
                {period === 'morning' ? t.morningAthkar : t.eveningAthkar}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {currentAudioUrl && (
        <>
          <CompactPlayerCard
            isDark={isDark}
            badgeLabel={<Ionicons name="volume-high-outline" size={16} />}
            title={athkarPeriod === 'morning' ? t.morningAthkar : t.eveningAthkar}
            currentMs={loadedAudioPeriod === athkarPeriod ? (athkarPlayerStatus.currentTime || 0) * 1000 : 0}
            durationMs={loadedAudioPeriod === athkarPeriod ? (athkarPlayerStatus.duration || 0) * 1000 : 0}
            isPlaying={loadedAudioPeriod === athkarPeriod && !!athkarPlayerStatus.playing}
            isBusy={audioStarting && !athkarPlayerStatus.playing}
            disablePrev
            disableNext
            onPrev={() => {}}
            onNext={() => {}}
            onTogglePlay={toggleAthkarAudio}
            onSeek={(value) => void seekAthkarAudio(value)}
            layout="inline"
            variant="mini"
          />
          <TouchableOpacity
            style={styles.athkarDownloadRow}
            onPress={() => void handleAthkarDownloadPress()}
            disabled={downloadingPeriod === athkarPeriod}
          >
            {downloadingPeriod === athkarPeriod ? (
              <>
                <ActivityIndicator size="small" color={UI_COLORS.primary} />
                <Text style={styles.athkarDownloadText}>{Math.round(downloadPct * 100)}%</Text>
              </>
            ) : (
              <>
                <Ionicons
                  name={downloadedPeriods.has(athkarPeriod) ? 'checkmark-circle' : 'download-outline'}
                  size={16}
                  color={downloadedPeriods.has(athkarPeriod) ? UI_COLORS.primary : 'rgba(255,255,255,0.5)'}
                />
                <Text style={styles.athkarDownloadText}>
                  {downloadedPeriods.has(athkarPeriod) ? t.downloadedForOffline : t.downloadForOffline}
                </Text>
              </>
            )}
          </TouchableOpacity>
        </>
      )}

      <FlatList
        data={activeAthkarList}
        keyExtractor={(item) => item.id}
        renderItem={renderAthkarItem}
        ListHeaderComponent={
          athkarLoading ? (
            <View style={styles.athkarLoadingBox}>
              <ActivityIndicator size="small" color={UI_COLORS.primary} />
              <Text style={styles.athkarLoadingText}>{t.loadingAthkar}</Text>
            </View>
          ) : undefined
        }
        contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + 24 }]}
        showsVerticalScrollIndicator={false}
      />
    </>
  );

  const renderTasbeehSection = () => (
    <ScrollView contentContainerStyle={[styles.tasbeehScroll, { paddingBottom: insets.bottom + 32 }]} showsVerticalScrollIndicator={false}>
      <Text style={[styles.wordText, arabicFontFamily ? { fontFamily: arabicFontFamily } : null]}>
        {TASBEEH_WORDS[tasbeehRoundIndex]}
      </Text>

      <View style={styles.ring}>
        {Array.from({ length: TASBEEH_TARGET }).map((_, index) => {
          const angle = (index / TASBEEH_TARGET) * 2 * Math.PI - Math.PI / 2;
          return (
            <View
              key={index}
              style={[
                styles.ringDot,
                index < tasbeehCount && styles.ringDotActive,
                {
                  left: RING_RADIUS + Math.cos(angle) * RING_RADIUS,
                  top: RING_RADIUS + Math.sin(angle) * RING_RADIUS,
                },
              ]}
            />
          );
        })}
        <TouchableOpacity
          style={styles.tapCircle}
          onPress={handleTasbeehPress}
          activeOpacity={0.75}
          accessibilityRole="button"
          accessibilityLabel={`${t.count} ${tasbeehCount}`}
        >
          <Text style={styles.tapCount}>{tasbeehCount}</Text>
          <Text style={styles.tapHint}>{ltr(`/ ${TASBEEH_TARGET}`)}</Text>
        </TouchableOpacity>
      </View>

      <Text style={styles.helperText}>{t.tasbeehHelp}</Text>

      <View style={styles.counterRow}>
        <View style={styles.counterBlock}>
          <Text style={styles.counterValue}>{tasbeehRoundIndex + 1}</Text>
          <Text style={styles.counterLabel}>{t.round}</Text>
        </View>
        <View style={styles.counterBlock}>
          <Text style={styles.counterValue}>{tasbeehCycles}</Text>
          <Text style={styles.counterLabel}>{t.tasbeehFullCycles}</Text>
        </View>
      </View>

      <TouchableOpacity style={styles.resetButton} onPress={resetTasbeeh}>
        <Ionicons name="refresh" size={15} color={UI_COLORS.textSoft} />
        <Text style={styles.resetButtonText}>{t.reset} {t.tasbeeh}</Text>
      </TouchableOpacity>
    </ScrollView>
  );

  const renderAsmaSection = () => (
    <>
      <View style={styles.searchContainer}>
        <View style={[styles.searchWrapper]}>
          <TextInput
            style={[styles.searchInput]}
            placeholder={t.searchNames}
            placeholderTextColor="rgba(255,255,255,0.35)"
            value={searchQuery}
            onChangeText={setSearchQuery}
            autoCapitalize="none"
            autoCorrect={false}
          />

          {searchQuery.length > 0 && (
            <TouchableWithoutFeedback onPress={clearSearch}>
              <View style={styles.clearButton}>
                <Text style={styles.clearIcon}>×</Text>
              </View>
            </TouchableWithoutFeedback>
          )}
        </View>
      </View>

      {namesLoading ? (
        <View style={styles.stateBox}>
          <ActivityIndicator size="large" color={UI_COLORS.primary} />
          <Text style={styles.loadingText}>{t.namesLoading}</Text>
        </View>
      ) : namesError ? (
        <View style={styles.stateBox}>
          <Text style={styles.errorText}>{namesError}</Text>
        </View>
      ) : (
        <FlatList
          data={filteredNames}
          numColumns={2}
          columnWrapperStyle={styles.nameRow}
          keyExtractor={(item) => item.number.toString()}
          renderItem={renderAsmaItem}
          contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + 24 }]}
          showsVerticalScrollIndicator={false}
        />
      )}
    </>
  );

  return (
    <GlassBackground isDark={isDark}>
    <View style={[styles.container]}>

      <View style={styles.featureTabs}>
        <TouchableOpacity
          style={[styles.featureTab, activeFeature === 'athkar' && styles.featureTabActive]}
          onPress={() => setActiveFeature('athkar')}
        >
          <Text style={[styles.featureTabText, activeFeature === 'athkar' && styles.featureTabTextActive]}>
            {t.athkar}
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.featureTab, activeFeature === 'tasbeeh' && styles.featureTabActive]}
          onPress={() => setActiveFeature('tasbeeh')}
        >
          <Text style={[styles.featureTabText, activeFeature === 'tasbeeh' && styles.featureTabTextActive]}>
            {t.tasbeeh}
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.featureTab, activeFeature === 'asma' && styles.featureTabActive]}
          onPress={() => setActiveFeature('asma')}
        >
          <Text style={[styles.featureTabText, activeFeature === 'asma' && styles.featureTabTextActive]}>
            {t.asmaAlHusna}
          </Text>
        </TouchableOpacity>
      </View>

      {activeFeature === 'athkar' && renderAthkarSection()}
      {activeFeature === 'tasbeeh' && renderTasbeehSection()}
      {activeFeature === 'asma' && renderAsmaSection()}
    </View>
    </GlassBackground>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  darkContainer: {
  },
  featureTabs: {
    flexDirection: 'row',
    marginHorizontal: 16,
    marginBottom: 10,
    padding: 4,
    borderRadius: 14,
    backgroundColor: 'rgba(0,0,0,0.22)',
  },
  featureTab: {
    flex: 1,
    minHeight: 34,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  featureTabActive: {
    backgroundColor: UI_COLORS.primary,
  },
  featureTabText: {
    fontSize: 13,
    fontWeight: '700',
    color: 'rgba(255,255,255,0.6)',
  },
  featureTabTextActive: {
    color: UI_COLORS.white,
  },
  periodTabs: {
    flexDirection: 'row',
    gap: 10,
    marginHorizontal: 16,
    marginBottom: 10,
  },
  athkarDownloadRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginHorizontal: 16,
    marginTop: -2,
    marginBottom: 10,
    paddingVertical: 6,
  },
  athkarDownloadText: {
    fontSize: 12,
    fontWeight: '600',
    color: 'rgba(255,255,255,0.6)',
  },
  athkarLoadingBox: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
    gap: 6,
  },
  athkarLoadingText: {
    fontSize: 12,
    color: UI_COLORS.textMuted,
  },
  periodTab: {
    flex: 1,
    flexDirection: 'row',
    gap: 6,
    minHeight: 40,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: UI_RADII.sm,
    borderWidth: 1,
    borderColor: UI_COLORS.cardBorder,
    backgroundColor: UI_COLORS.card,
  },
  periodTabActive: {
    backgroundColor: UI_COLORS.goldSoft,
    borderColor: UI_COLORS.goldBorder,
  },
  periodTabText: {
    fontSize: 13,
    fontWeight: '700',
    color: UI_COLORS.textMuted,
  },
  periodTabTextActive: {
    color: UI_COLORS.gold,
  },
  list: {
    paddingHorizontal: 16,
    paddingBottom: 24,
  },
  athkarCard: {
    backgroundColor: UI_COLORS.card,
    borderRadius: UI_RADII.lg,
    borderWidth: 1,
    borderColor: UI_COLORS.cardBorder,
    padding: 16,
    marginBottom: 12,
  },
  athkarHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  athkarActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 8,
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: UI_COLORS.divider,
  },
  athkarTitle: {
    fontSize: 14,
    color: '#5ddb92',
    fontWeight: '700',
    flex: 1,
    marginEnd: 10,
  },
  repeatBadge: {
    backgroundColor: 'rgba(31,157,85,0.2)',
    borderWidth: 1,
    borderColor: 'rgba(31,157,85,0.3)',
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  repeatBadgeText: {
    fontSize: 12,
    color: '#5ddb92',
    fontWeight: '700',
  },
  fadlButton: {
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.15)',
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  fadlButtonText: {
    fontSize: 11,
    color: UI_COLORS.textMuted,
    fontWeight: '600',
  },
  aiExplainButton: {
    borderWidth: 1,
    borderColor: UI_COLORS.mint,
    backgroundColor: 'rgba(93,219,146,0.15)',
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  aiExplainButtonText: {
    fontSize: 11,
    color: UI_COLORS.mint,
    fontWeight: '700',
  },
  aiExplainBox: {
    marginTop: 10,
    backgroundColor: 'rgba(93,219,146,0.15)',
    borderWidth: 1,
    borderColor: UI_COLORS.mint,
    borderRadius: UI_RADII.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  aiExplainLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: UI_COLORS.mint,
    marginBottom: 6,
  },
  aiExplainContent: {
    fontSize: 14,
    lineHeight: 21,
    color: UI_COLORS.text,
  },
  fadlBox: {
    marginTop: 10,
    backgroundColor: 'rgba(31,157,85,0.15)',
    borderWidth: 1,
    borderColor: 'rgba(31,157,85,0.3)',
    borderRadius: UI_RADII.md,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  fadlTitle: {
    fontSize: 12,
    color: '#5ddb92',
    fontWeight: '700',
    marginBottom: 6,
  },
  fadlText: {
    fontSize: 13,
    lineHeight: 20,
    color: UI_COLORS.text,
  },
  fadlSourceText: {
    marginTop: 6,
    fontSize: 11,
    lineHeight: 16,
    color: UI_COLORS.textMuted,
    fontStyle: 'italic',
  },
  athkarText: {
    color: UI_COLORS.text,
    textAlign: 'center',
    writingDirection: 'rtl',
  },
  searchContainer: {
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  darkSearchWrapper: {
    backgroundColor: 'rgba(26, 38, 52, 0.75)',
    borderColor: 'rgba(255, 255, 255, 0.08)',
  },
  searchWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderRadius: UI_RADII.md,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.15)',
    ...UI_SHADOWS.input,
  },
  searchInput: {
    flex: 1,
    paddingHorizontal: 16,
    paddingVertical: 13,
    fontSize: 16,
    color: UI_COLORS.text,
  },
  clearButton: {
    paddingHorizontal: 16,
  },
  clearIcon: {
    fontSize: 20,
    color: UI_COLORS.textMuted,
  },
  stateBox: {
    marginHorizontal: 16,
    marginTop: 8,
    paddingVertical: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderRadius: UI_RADII.lg,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.15)',
  },
  loadingText: {
    marginTop: 12,
    fontSize: 16,
    color: UI_COLORS.text,
    textAlign: 'center',
  },
  errorText: {
    fontSize: 15,
    color: UI_COLORS.danger,
    textAlign: 'center',
    paddingHorizontal: 20,
  },
  darkText: {
    color: UI_COLORS.white,
  },
  tasbeehScroll: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 32, alignItems: 'center' },
  wordText: {
    fontSize: 34,
    lineHeight: 56,
    color: UI_COLORS.white,
    textAlign: 'center',
    writingDirection: 'rtl',
    marginBottom: 16,
  },
  // A circle of 33 dots; positions are physical, so the ring is fixed left-to-right
  ring: { width: RING_RADIUS * 2 + 12, height: RING_RADIUS * 2 + 12, alignItems: 'center', justifyContent: 'center', direction: 'ltr' },
  ringDot: { position: 'absolute', width: 12, height: 12, borderRadius: 6, backgroundColor: 'rgba(255,255,255,0.14)' },
  ringDotActive: { backgroundColor: UI_COLORS.mint },
  tapCircle: {
    width: RING_RADIUS * 2 - 36,
    height: RING_RADIUS * 2 - 36,
    borderRadius: RING_RADIUS - 18,
    backgroundColor: 'rgba(31,157,85,0.22)',
    borderWidth: 1,
    borderColor: UI_COLORS.mintBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tapCount: { fontSize: 76, fontWeight: '800', color: UI_COLORS.white, fontVariant: ['tabular-nums'] },
  tapHint: { fontSize: 15, color: UI_COLORS.textMuted },
  helperText: { fontSize: 12, color: UI_COLORS.textMuted, textAlign: 'center', marginTop: 16 },
  counterRow: { flexDirection: 'row', gap: 10, marginTop: 16, alignSelf: 'stretch' },
  counterBlock: {
    flex: 1,
    alignItems: 'center',
    backgroundColor: UI_COLORS.card,
    borderWidth: 1,
    borderColor: UI_COLORS.cardBorder,
    borderRadius: UI_RADII.md,
    paddingVertical: 10,
  },
  counterValue: { fontSize: 22, fontWeight: '800', color: UI_COLORS.white },
  counterLabel: { fontSize: 12, color: UI_COLORS.textMuted, marginTop: 2, textAlign: 'center' },
  resetButton: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 14, padding: 10 },
  resetButtonText: { fontSize: 13, fontWeight: '700', color: UI_COLORS.textSoft },
  nameRow: { gap: 10 },
  nameCard: {
    flex: 1,
    maxWidth: '48.6%',
    alignItems: 'center',
    backgroundColor: UI_COLORS.card,
    borderRadius: UI_RADII.lg,
    borderWidth: 1,
    borderColor: UI_COLORS.cardBorder,
    padding: 12,
    marginBottom: 10,
  },
  nameNumber: { alignSelf: 'flex-start', fontSize: 11, fontWeight: '800', color: UI_COLORS.mint },
  arabicName: { fontSize: 30, lineHeight: 52, color: UI_COLORS.gold, textAlign: 'center' },
  transliteration: { fontSize: 14, fontWeight: '700', color: UI_COLORS.white, textAlign: 'center' },
  meaning: { fontSize: 12, lineHeight: 17, color: UI_COLORS.textMuted, textAlign: 'center', marginTop: 2 },
});
