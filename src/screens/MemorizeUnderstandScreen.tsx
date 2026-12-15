import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Keyboard,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  TouchableWithoutFeedback,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import axios from 'axios';
import { fetchSurahs } from '../services/quranApi';
import { searchVerses, type SearchResult } from '../services/aiService';
import { hydrateSearchResults } from '../services/aiVerses';
import ReportAiButton from '../components/ReportAiButton';
import { NumberStar } from '../components/ui';
import { AiConsentRequiredError, requestAiConsent } from '../services/aiConsent';
import { getPageBookmark, getLastViewedPage, type PageBookmark } from './MushafReaderScreen';
import { Ionicons } from '@expo/vector-icons';
import { getSearchHistory, addSearchHistory, clearSearchHistory, type SearchHistoryItem } from '../services/searchHistoryService';
import { getBookmarks, type Bookmark } from '../services/bookmarkService';
import { getReviewSchedule, getDueVerseKeys } from '../services/memorizationService';
import MemorizationQuizModal from '../components/MemorizationQuizModal';
import RevealPracticeModal from '../components/RevealPracticeModal';
import type { BookmarkForQuiz } from '../services/aiService';
import { Surah } from '../types';
import { useSettings } from '../context/SettingsContext';
import { useThemedAlert } from '../context/ThemedAlertContext';
import { resolveArabicFontFamily } from '../theme/fonts';
import { UI_COLORS, UI_RADII, UI_SHADOWS } from '../theme/ui';
import { UI_GLASS } from '../theme/ui';
import LinkRows from '../components/LinkRows';
import { ASK_ENABLED } from '../config/features';
import GlassBackground from '../components/GlassBackground';
import debounce from 'lodash.debounce';
import { useLanguage } from '../i18n';
import { normalizeArabicForSearch } from '../utils/arabicSearch';
import Chevron from '../components/Chevron';

export default function MemorizeUnderstandScreen({ navigation }: any) {
  const [surahs, setSurahs] = useState<Surah[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [aiResults, setAiResults] = useState<SearchResult[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [searchNeedsConsent, setSearchNeedsConsent] = useState(false);
  const [searchHistory, setSearchHistory] = useState<SearchHistoryItem[]>([]);
  const [browseMode, setBrowseMode] = useState<'surah' | 'juz'>('surah');
  const [juzData, setJuzData] = useState<any[]>([]);
  const [savedBookmark, setSavedBookmark] = useState<PageBookmark | null>(null);
  const [dueReviewCount, setDueReviewCount] = useState(0);
  const [memorizeBookmarks, setMemorizeBookmarks] = useState<Bookmark[]>([]);
  const [quizVisible, setQuizVisible] = useState(false);
  const [practiceVisible, setPracticeVisible] = useState(false);
  const [lastViewedPage, setLastViewedPage] = useState<number | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const { settings } = useSettings();
  const { showAlert } = useThemedAlert();
  const { t, lang } = useLanguage();
  const isDark = settings.isDarkMode;
  const arabicNameFontSize = Math.max(20, settings.arabicFontSize - 10);
  const arabicFontFamily = resolveArabicFontFamily(settings.arabicFontFamily);

  useEffect(() => {
    const unsub = navigation.addListener('focus', () => {
      getPageBookmark().then(setSavedBookmark);
      getLastViewedPage().then(setLastViewedPage);
      Promise.all([getBookmarks(), getReviewSchedule()])
        .then(([bookmarks, schedule]) => {
          const memorizeList = bookmarks.filter((b) => b.tag === 'memorize');
          setMemorizeBookmarks(memorizeList);
          setDueReviewCount(
            getDueVerseKeys(memorizeList.map((b) => `${b.surahId}:${b.ayahNum}`), schedule).length
          );
        })
        .catch(() => {});
    });
    return unsub;
  }, [navigation]);

  useEffect(() => {
    fetchSurahs().then((data) => {
      setSurahs(data);
    });
    getSearchHistory().then(setSearchHistory);
    axios.get('https://api.quran.com/api/v4/juzs').then(({ data }) => {
      const seen = new Set<number>();
      const unique = (data.juzs as any[]).filter((j) => {
        if (seen.has(j.juz_number)) return false;
        seen.add(j.juz_number);
        return true;
      });
      setJuzData(unique);
    }).catch(() => {});
  }, []);

  const surahLookupById = useMemo(
    () => new Map(surahs.map((surah) => [Number(surah.id), surah])),
    [surahs]
  );

  const performSearch = useMemo(
    () =>
      debounce(async (query: string) => {
        if (query.trim().length < 2) {
          return;
        }

        abortRef.current?.abort();
        const controller = new AbortController();
        abortRef.current = controller;

        try {
          const rawResults = await searchVerses(query.trim(), controller.signal, lang);
          // Drop any result whose ayah number falls outside the surah's real
          // verse count — the AI recalls verses from training knowledge
          // rather than an indexed text search, so an occasional
          // out-of-range/hallucinated reference is possible. This is a plain
          // in-memory lookup against the already-loaded surah list, so it
          // adds no network or storage cost.
          const inRange = rawResults.filter((r) => {
            const surah = surahLookupById.get(r.surahId);
            return !!surah && r.ayahNumber >= 1 && r.ayahNumber <= surah.verses_count;
          });
          // Verse text and surah names come from the app, never from the model
          const results = (await hydrateSearchResults(inRange, lang, settings.translationId)).map((r) => {
            const surah = surahLookupById.get(r.surahId)!;
            return { ...r, surahName: lang === 'ar' ? surah.name_arabic : surah.name_simple };
          });
          if (!controller.signal.aborted) {
            setAiResults(results);
            setIsSearching(false);
            if (results.length > 0) {
              void addSearchHistory(query.trim(), results.length);
              getSearchHistory().then(setSearchHistory);
            }
          }
        } catch (error: unknown) {
          if ((error as Error).name === 'AbortError') return;
          if (!controller.signal.aborted) {
            setSearchNeedsConsent(error instanceof AiConsentRequiredError);
            setSearchError(
              error instanceof AiConsentRequiredError ? error.message : 'Search failed. Please try again.'
            );
            setAiResults([]);
            setIsSearching(false);
          }
        }
      }, 800),
    [lang, surahLookupById, settings.translationId]
  );

  // Set the pending/empty state synchronously the moment the query changes,
  // so the "no verses found" empty-state can never flash during the 800ms
  // debounce wait — before the request (cached or fresh) has even started.
  useEffect(() => {
    // With Ask on, verse search by topic lives there; this box finds surahs
    if (ASK_ENABLED) return;
    const trimmed = searchQuery.trim();
    if (trimmed.length < 2) {
      setIsSearching(false);
      setAiResults([]);
      setSearchError(null);
    } else {
      setIsSearching(true);
      setSearchError(null);
      setSearchNeedsConsent(false);
    }
    performSearch(searchQuery);
    return () => {
      performSearch.cancel();
    };
  }, [searchQuery, performSearch]);

  const enableAiSearch = async () => {
    if (!(await requestAiConsent(lang))) return;
    setSearchNeedsConsent(false);
    setSearchError(null);
    setIsSearching(true);
    performSearch(searchQuery);
  };

  const clearSearch = () => {
    performSearch.cancel();
    abortRef.current?.abort();
    setSearchQuery('');
    setAiResults([]);
    setSearchError(null);
    setIsSearching(false);
  };

  const navigateToSurah = useCallback(
    (surah: Surah, initialAyah?: number) => {
      const params: any = { surah, surahs };
      if (initialAyah) {
        params.initialAyah = initialAyah;
        params.scrollNonce = Date.now();
      }
      navigation.navigate('Surah', params);
    },
    [navigation, surahs]
  );

  const renderBrowseSurah = ({ item }: { item: Surah }) => {
    const place = (item as any).revelation_place as string | undefined;
    const meta = [
      place ? (place === 'makkah' ? t.meccan : t.medinan) : null,
      `${item.verses_count} ${t.verses}`,
    ].filter(Boolean).join(' · ');

    return (
      <TouchableOpacity style={styles.surahRow} onPress={() => navigateToSurah(item)} accessibilityRole="button">
        <NumberStar value={item.id} />
        <View style={styles.surahNames}>
          {lang !== 'ar' && <Text style={styles.surahNameEnglish}>{item.name_simple}</Text>}
          {lang === 'ar' && (
            <Text style={[styles.surahNameArabicLead, arabicFontFamily ? { fontFamily: arabicFontFamily } : null]}>
              {item.name_arabic}
            </Text>
          )}
          <Text style={styles.versesCount}>{meta}</Text>
        </View>
        {lang !== 'ar' ? (
          <Text
            style={[
              styles.surahNameArabic,
              { fontSize: arabicNameFontSize + 2 },
              arabicFontFamily ? { fontFamily: arabicFontFamily } : null,
            ]}
          >
            {item.name_arabic}
          </Text>
        ) : (
          <Chevron size={16} color={UI_COLORS.textLight} />
        )}
      </TouchableOpacity>
    );
  };

  const renderAiResult = ({ item }: { item: SearchResult }) => {
    const targetSurah = surahLookupById.get(item.surahId);
    const handlePress = () => {
      if (!targetSurah) {
        showAlert({
          title: t.error,
          message: t.surahLoadFailed,
          variant: 'danger',
        });
        return;
      }
      navigateToSurah(targetSurah, item.ayahNumber);
    };

    return (
      <TouchableOpacity
        style={styles.searchResultCard}
        onPress={handlePress}
      >
        <View style={styles.resultBadgeRow}>
          <Text style={styles.resultBadge}>{t.aiMatch}</Text>
          <Text style={styles.searchResultMeta}>{item.verseKey}</Text>
        </View>
        <Text style={styles.searchResultTitle}>
          {item.surahName}
        </Text>
        <Text style={styles.translationText} numberOfLines={3}>
          {item.translation}
        </Text>
        <View style={styles.relevanceWrap}>
          <Text style={styles.relevanceLabel}><Ionicons name="sparkles" size={12} /> </Text>
          <Text style={styles.relevanceText}>
            {item.relevance}
          </Text>
        </View>
      </TouchableOpacity>
    );
  };

  const isSearchMode = searchQuery.trim().length > 0;

  // Instant, offline surah-name matches (English, Arabic, or surah number)
  // shown above the AI results — surah navigation shouldn't need the network.
  const surahNameMatches = useMemo(() => {
    const query = searchQuery.trim();
    if (query.length === 0) return [];

    if (/^\d{1,3}$/.test(query)) {
      const byNumber = surahLookupById.get(Number(query));
      return byNumber ? [byNumber] : [];
    }

    if (query.length < 2) return [];
    const queryLower = query.toLowerCase();
    const queryArabic = normalizeArabicForSearch(query);

    return surahs
      .filter((surah) => {
        if (surah.name_simple.toLowerCase().includes(queryLower)) return true;
        if (surah.translated_name?.name?.toLowerCase().includes(queryLower)) return true;
        if (queryArabic && normalizeArabicForSearch(surah.name_arabic).includes(queryArabic)) return true;
        return false;
      })
      .slice(0, 5);
  }, [searchQuery, surahs, surahLookupById]);

  const renderJuz = (juz: any) => {
    const surahIds = Object.keys(juz.verse_mapping).map(Number);
    const firstSurahId = surahIds[0];
    const lastSurahId = surahIds[surahIds.length - 1];
    const firstSurah = surahLookupById.get(firstSurahId);
    const lastSurah = surahLookupById.get(lastSurahId);
    const firstAyah = Number(juz.verse_mapping[String(firstSurahId)]?.split('-')[0] ?? 1);
    const lastAyah = juz.verse_mapping[String(lastSurahId)]?.split('-')[1] ?? '';
    const rangeText = firstSurah && lastSurah
      ? `${lang === 'ar' ? firstSurah.name_arabic : firstSurah.name_simple} ${firstAyah} — ${lang === 'ar' ? lastSurah.name_arabic : lastSurah.name_simple} ${lastAyah}`
      : '';

    return (
      <TouchableOpacity
        style={styles.surahRow}
        onPress={() => navigation.navigate('MushafReader', { juzNumber: juz.juz_number })}
        accessibilityRole="button"
      >
        <NumberStar value={juz.juz_number} />
        <View style={styles.surahNames}>
          <Text style={styles.surahNameEnglish}>{t.juz} {juz.juz_number}</Text>
          <Text style={styles.versesCount} numberOfLines={1}>{rangeText}</Text>
        </View>
        <Chevron size={16} color={UI_COLORS.textLight} />
      </TouchableOpacity>
    );
  };

  const mushafPage = savedBookmark?.page ?? lastViewedPage ?? null;

  const actions: Array<{ key: string; icon: React.ComponentProps<typeof Ionicons>['name']; label: string; badge?: number; onPress: () => void }> = [
    { key: 'listen', icon: 'headset', label: t.listenShort, onPress: () => navigation.navigate('QuranPlayer') },
    { key: 'bookmarks', icon: 'bookmark', label: t.bookmarksShort, onPress: () => navigation.navigate('Bookmarks') },
    { key: 'quiz', icon: 'help-circle', label: t.quizShort, onPress: () => setQuizVisible(true) },
    { key: 'practice', icon: 'mic', label: t.practice, badge: dueReviewCount || undefined, onPress: () => setPracticeVisible(true) },
  ];

  const header = (
    <View>
      <TouchableOpacity
        style={styles.mushafCard}
        activeOpacity={0.85}
        onPress={() => navigation.navigate('MushafReader', { juzNumber: 1, initialPage: mushafPage ?? 1 })}
        accessibilityRole="button"
      >
        <View style={styles.mushafIcon}>
          <Ionicons name="book" size={26} color={UI_COLORS.gold} />
        </View>
        <View style={styles.mushafText}>
          <Text style={styles.mushafLabel}>{mushafPage ? t.continueFrom : t.readLikeMushaf}</Text>
          <Text style={styles.mushafTitle}>
            {mushafPage ? `${t.page} ${mushafPage}` : t.openMushaf}
            {savedBookmark?.ayahNumber ? ` · ${t.ayah} ${savedBookmark.ayahNumber}` : ''}
          </Text>
          <View style={styles.mushafTrack}>
            <View style={[styles.mushafFill, { width: `${Math.round(((mushafPage ?? 0) / 604) * 100)}%` }]} />
          </View>
        </View>
        <Chevron size={18} color={UI_COLORS.textMuted} />
      </TouchableOpacity>

      <View style={styles.actions}>
        {actions.map((action) => (
          <TouchableOpacity key={action.key} style={styles.action} onPress={action.onPress} accessibilityRole="button">
            <View style={styles.actionIcon}>
              <Ionicons name={action.icon} size={22} color={UI_COLORS.mint} />
              {action.badge ? (
                <View style={styles.practiceBadge}>
                  <Text style={styles.practiceBadgeText}>{action.badge}</Text>
                </View>
              ) : null}
            </View>
            <Text style={styles.actionLabel} numberOfLines={1}>{action.label}</Text>
          </TouchableOpacity>
        ))}
      </View>

      <View style={styles.segment}>
        {(['surah', 'juz'] as const).map((mode) => (
          <TouchableOpacity
            key={mode}
            style={[styles.segmentButton, browseMode === mode && styles.segmentButtonActive]}
            onPress={() => {
              if (mode === 'juz') clearSearch();
              setBrowseMode(mode);
            }}
          >
            <Text style={[styles.segmentText, browseMode === mode && styles.segmentTextActive]}>
              {mode === 'surah' ? t.browseBySurah : t.browseByJuz}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      {browseMode === 'surah' ? (
        <View style={styles.searchWrapper}>
          <Ionicons name="search" size={17} color={UI_COLORS.textMuted} />
          <TextInput
            style={styles.searchInput}
            placeholder={ASK_ENABLED ? t.surahSearchPlaceholder : t.searchPlaceholder}
            placeholderTextColor="rgba(255,255,255,0.35)"
            value={searchQuery}
            onChangeText={setSearchQuery}
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="search"
            onSubmitEditing={Keyboard.dismiss}
          />
          {searchQuery.length > 0 && (
            <TouchableOpacity onPress={clearSearch} hitSlop={10}>
              <Ionicons name="close-circle" size={18} color={UI_COLORS.textMuted} />
            </TouchableOpacity>
          )}
        </View>
      ) : null}

      {!ASK_ENABLED && !isSearchMode && browseMode === 'surah' && searchHistory.length > 0 ? (
        <View style={styles.historySection}>
          <View style={styles.historyHeader}>
            <Text style={styles.historyTitle}>{t.recentSearches}</Text>
            <TouchableOpacity onPress={() => clearSearchHistory().then(() => setSearchHistory([]))}>
              <Text style={styles.historyClear}>{t.clearHistory}</Text>
            </TouchableOpacity>
          </View>
          <View style={styles.historyChips}>
            {searchHistory.map((item, idx) => (
              <TouchableOpacity key={`${item.query}-${idx}`} style={styles.historyChip} onPress={() => setSearchQuery(item.query)}>
                <Text style={styles.historyChipText}>{item.query}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>
      ) : null}

      {isSearchMode && !isSearching && aiResults.length > 0 && (
        <View style={styles.searchMetaBlock}>
          <Text style={styles.searchMetaText}>{aiResults.length} {t.versesFound}</Text>
          <Text style={styles.searchMetaHint}>{t.notExhaustiveHint}</Text>
          <ReportAiButton
            feature="search"
            content={[searchQuery, ...aiResults.map((r) => `${r.verseKey}: ${r.relevance}`)].join('\n')}
            light
          />
        </View>
      )}

      {isSearching && (
        <View style={styles.loadingRow}>
          <ActivityIndicator size="small" color={UI_COLORS.mint} />
          <Text style={styles.loadingRowText}>{t.aiSearching}</Text>
        </View>
      )}

      {isSearchMode && searchError && <Text style={styles.errorText}>{searchError}</Text>}
      {isSearchMode && searchError && searchNeedsConsent && (
        <TouchableOpacity onPress={enableAiSearch}>
          <Text style={styles.consentLink}>{t.aiConsentEnable}</Text>
        </TouchableOpacity>
      )}

      {isSearchMode && surahNameMatches.length > 0 ? (
        <View>
          {surahNameMatches.map((surah) => (
            <React.Fragment key={`surah-match-${surah.id}`}>{renderBrowseSurah({ item: surah })}</React.Fragment>
          ))}
        </View>
      ) : null}
    </View>
  );

  // One list for all three views, so typing never remounts the search field
  const listData: any[] = isSearchMode ? aiResults : browseMode === 'juz' ? juzData : surahs;

  return (
    <GlassBackground isDark={isDark}>
      <SafeAreaView style={styles.safeArea} edges={['left', 'right']}>
        <FlatList
          data={listData}
          keyExtractor={(item) =>
            isSearchMode ? item.verseKey : browseMode === 'juz' ? `juz-${item.juz_number}` : `surah-${item.id}`
          }
          renderItem={({ item }) =>
            isSearchMode
              ? renderAiResult({ item })
              : browseMode === 'juz'
                ? renderJuz(item)
                : renderBrowseSurah({ item })
          }
          ListHeaderComponent={header}
          ListFooterComponent={
            isSearchMode && ASK_ENABLED && searchQuery.trim().length >= 2 ? (
              <LinkRows
                rows={[{
                  key: 'find',
                  icon: 'sparkles-outline',
                  label: t.findInAsk,
                  onPress: () => navigation.navigate('Ask', { mode: 'find', query: searchQuery.trim(), nonce: Date.now() }),
                }]}
              />
            ) : undefined
          }
          ListEmptyComponent={
            isSearchMode && !ASK_ENABLED && !isSearching && !searchError && surahNameMatches.length === 0 ? (
              <Text style={styles.emptyText}>
                {searchQuery.trim().length < 2 ? t.minCharsSearch : t.noVersesFound}
              </Text>
            ) : undefined
          }
          contentContainerStyle={styles.list}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        />

        <MemorizationQuizModal
          visible={quizVisible}
          onClose={() => setQuizVisible(false)}
          bookmarks={memorizeBookmarks.map((b): BookmarkForQuiz => ({
            surahId: b.surahId,
            surahName: b.surahName,
            ayahNum: b.ayahNum,
            ayahText: b.ayahText,
            translation: b.translation,
          }))}
        />

        <RevealPracticeModal
          visible={practiceVisible}
          onClose={() => setPracticeVisible(false)}
          bookmarks={memorizeBookmarks}
        />
      </SafeAreaView>
    </GlassBackground>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1 },
  list: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 32 },

  mushafCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    backgroundColor: 'rgba(8,38,34,0.55)',
    borderRadius: UI_RADII.xl,
    borderWidth: 1,
    borderColor: UI_COLORS.goldBorder,
    padding: 16,
    marginBottom: 14,
  },
  mushafIcon: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: UI_COLORS.goldSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  mushafText: { flex: 1 },
  mushafLabel: { fontSize: 12, color: UI_COLORS.textMuted },
  mushafTitle: { fontSize: 19, fontWeight: '800', color: UI_COLORS.white, marginTop: 2 },
  mushafTrack: { height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.12)', overflow: 'hidden', marginTop: 10 },
  mushafFill: { height: '100%', borderRadius: 2, backgroundColor: UI_COLORS.gold },

  actions: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 16 },
  action: { flex: 1, alignItems: 'center', gap: 6 },
  actionIcon: {
    width: 54,
    height: 54,
    borderRadius: 27,
    backgroundColor: UI_COLORS.card,
    borderWidth: 1,
    borderColor: UI_COLORS.cardBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionLabel: { fontSize: 12, fontWeight: '600', color: UI_COLORS.textSoft },
  practiceBadge: {
    position: 'absolute',
    top: -2,
    end: -2,
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: UI_COLORS.gold,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 5,
  },
  practiceBadgeText: { fontSize: 11, fontWeight: '800', color: '#1d2b22' },

  segment: { flexDirection: 'row', backgroundColor: 'rgba(0,0,0,0.22)', borderRadius: 14, padding: 4, marginBottom: 10 },
  segmentButton: { flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 34, borderRadius: 11 },
  segmentButtonActive: { backgroundColor: UI_COLORS.primary },
  segmentText: { fontSize: 13, fontWeight: '700', color: UI_COLORS.textMuted },
  segmentTextActive: { color: UI_COLORS.white },

  searchWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: UI_COLORS.card,
    borderRadius: UI_RADII.sm,
    borderWidth: 1,
    borderColor: UI_COLORS.cardBorder,
    paddingHorizontal: 12,
    marginBottom: 10,
  },
  searchInput: { flex: 1, fontSize: 15, color: UI_COLORS.white, paddingVertical: 11 },

  surahRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    minHeight: 68,
    paddingHorizontal: 14,
    marginBottom: 8,
    borderRadius: UI_RADII.md,
    borderWidth: 1,
    borderColor: UI_COLORS.cardBorder,
    backgroundColor: UI_COLORS.card,
  },
  surahNames: { flex: 1 },
  surahNameEnglish: { fontSize: 16, color: UI_COLORS.white, fontWeight: '700' },
  surahNameArabic: { color: UI_COLORS.gold },
  surahNameArabicLead: { fontSize: 21, color: UI_COLORS.white },
  versesCount: { fontSize: 12, color: UI_COLORS.textMuted, marginTop: 2 },
  historySection: {
    marginBottom: 12,
  },
  historyHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  historyTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: UI_COLORS.text,
  },
  historyClear: {
    fontSize: 13,
    color: UI_COLORS.primary,
    fontWeight: '600',
  },
  historyChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  historyChip: {
    backgroundColor: 'rgba(255,255,255,0.08)',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: UI_RADII.xl,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.15)',
  },
  historyChipText: {
    fontSize: 13,
    color: UI_COLORS.text,
  },
  searchMetaBlock: {
    paddingHorizontal: 16,
    marginBottom: 10,
  },
  searchMetaText: {
    fontSize: 13,
    color: UI_COLORS.textMuted,
    fontWeight: '600',
  },
  searchMetaHint: {
    fontSize: 11.5,
    color: 'rgba(255,255,255,0.4)',
    marginTop: 2,
  },
  loadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
    marginBottom: 8,
    gap: 8,
  },
  loadingRowText: {
    fontSize: 13,
    color: UI_COLORS.textMuted,
  },
  errorText: {
    color: UI_COLORS.danger,
    textAlign: 'center',
    marginBottom: 8,
    fontSize: 13,
    paddingHorizontal: 16,
  },
  consentLink: {
    color: UI_COLORS.mint,
    fontWeight: '700',
    textAlign: 'center',
    paddingVertical: 8,
  },
  emptyText: {
    fontSize: 15,
    color: UI_COLORS.textMuted,
    textAlign: 'center',
    marginTop: 40,
  },
  searchResultCard: {
    backgroundColor: 'rgba(255,255,255,0.08)',
    padding: 16,
    marginVertical: 6,
    borderRadius: UI_RADII.lg,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.15)',
    ...UI_SHADOWS.card,
  },
  resultBadgeRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  resultBadge: {
    fontSize: 11,
    color: UI_COLORS.white,
    backgroundColor: UI_COLORS.primary,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 10,
    overflow: 'hidden',
    fontWeight: '700',
  },
  searchResultMeta: {
    fontSize: 12,
    color: UI_COLORS.textMuted,
    fontWeight: '600',
  },
  searchResultTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: UI_COLORS.text,
  },
  translationText: {
    fontSize: 14,
    lineHeight: 20,
    color: UI_COLORS.textMuted,
    marginTop: 4,
  },
  relevanceWrap: {
    flexDirection: 'row',
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: UI_COLORS.border,
  },
  relevanceLabel: {
    fontSize: 13,
    color: UI_COLORS.mint,
  },
  relevanceText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 18,
    color: UI_COLORS.textMuted,
    fontStyle: 'italic',
  },
});
