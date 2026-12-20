import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  FlatList,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { fetchSurahs } from '../services/quranApi';
import { getBookmarks, removeBookmark, updateBookmarkNote, Bookmark, BookmarkTag } from '../services/bookmarkService';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp as StackNavigationProp } from '@react-navigation/native-stack';
import { useSettings } from '../context/SettingsContext';
import { useThemedAlert } from '../context/ThemedAlertContext';
import { resolveArabicFontFamily } from '../theme/fonts';
import { UI_COLORS, UI_RADII, UI_SHADOWS } from '../theme/ui';
import { UI_GLASS } from '../theme/ui';
import GlassBackground from '../components/GlassBackground';
import RevealPracticeModal from '../components/RevealPracticeModal';
import { useLanguage } from '../i18n';
import useSurahName from '../hooks/useSurahName';
import { getPageBookmark, savePageBookmark, getPageBookmarkHistory, type PageBookmark } from './MushafReaderScreen';
import { Ionicons } from '@expo/vector-icons';

type RootStackParamList = {
  Surah: {
    surah: any;
    surahs: any[];
    initialAyah: number;
    scrollNonce?: number;
  };
  // Add other routes here if needed
};

export default function BookmarksScreen({ route }: any) {
  const insets = useSafeAreaInsets();
  const [bookmarks, setBookmarks] = useState<Bookmark[]>([]);
  const [surahs, setSurahs] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedTag, setSelectedTag] = useState<'all' | BookmarkTag>('all');
  const [pageBookmark, setPageBookmarkState] = useState<PageBookmark | null>(null);
  const [bookmarkHistory, setBookmarkHistory] = useState<PageBookmark[]>([]);
  const [practiceModalVisible, setPracticeModalVisible] = useState(false);
  const navigation = useNavigation<StackNavigationProp<RootStackParamList>>();
  const { settings } = useSettings();
  const { showAlert, showToast } = useThemedAlert();
  const { t } = useLanguage();
  const surahName = useSurahName();
  const isDark = settings.isDarkMode;
  const ayahFontSize = Math.max(24, settings.arabicFontSize - 6);
  const arabicFontFamily = resolveArabicFontFamily(settings.arabicFontFamily);

  const getTagLabel = (tag: BookmarkTag) => (tag === 'memorize' ? t.memorize : t.readRecite);
  const visibleBookmarks =
    selectedTag === 'all' ? bookmarks : bookmarks.filter((bookmark) => bookmark.tag === selectedTag);

  useEffect(() => {
    loadData();
    const unsubscribe = navigation.addListener('focus', loadData);
    return unsubscribe;
  }, [navigation]);

  // Deep link (e.g. the home review chip): land on a specific tag
  // (nonce re-applies on repeated navigations while the screen stays mounted).
  useEffect(() => {
    const tag = route?.params?.initialTag;
    if (tag === 'memorize' || tag === 'read') {
      setSelectedTag(tag);
    }
  }, [route?.params?.initialTag, route?.params?.nonce]);

  const loadData = async () => {
    try {
      const [bookmarkData, surahData, pageBm, history] = await Promise.all([
        getBookmarks(),
        fetchSurahs(),
        getPageBookmark(),
        getPageBookmarkHistory(),
      ]);

      bookmarkData.sort((a, b) => b.timestamp - a.timestamp);
      setBookmarks(bookmarkData);
      setSurahs(surahData);
      setPageBookmarkState(pageBm);
      setBookmarkHistory(history.filter((h) => h.page !== pageBm?.page));
    } catch (error) {
      console.error('Failed to load bookmarks or surahs', error);
      showAlert({
        title: t.error,
        message: t.bookmarksFailed,
        variant: 'danger',
      });
    } finally {
      setLoading(false);
    }
  };

  const handleRemove = async (surahId: number, ayahNum: number) => {
    await removeBookmark(surahId, ayahNum);
    loadData(); // Refresh list
    showToast({
      message: t.ayahRemovedFromBookmarks,
      variant: 'info',
      icon: 'bookmark-outline',
    });
  };

  const handlePress = (item: Bookmark) => {
    const fullSurah = surahs.find(s => s.id === item.surahId);
    if (!fullSurah) {
      showAlert({
        title: t.error,
        message: t.couldNotFindSurah,
        variant: 'danger',
      });
      return;
    }

    navigation.navigate('Surah', {
      surah: fullSurah,
      surahs: surahs,
      // Optional: scroll to specific ayah on load
      initialAyah: item.ayahNum,
      scrollNonce: Date.now()
    });
  };

  const renderItem = ({ item }: { item: Bookmark }) => (
    <TouchableOpacity style={styles.card} onPress={() => handlePress(item)}>
      <View style={styles.header}>
        <View style={styles.headerText}>
          <Text style={styles.surahName}>{surahName(item.surahId, item.surahName)}</Text>
          <Text style={styles.ayahNumber}>{t.ayah} {item.ayahNum}</Text>
        </View>
        <View style={[styles.tagPill, item.tag === 'memorize' ? styles.tagMemorize : styles.tagRead]}>
          <Text style={styles.tagPillText}>{getTagLabel(item.tag)}</Text>
        </View>
        <TouchableOpacity
          style={styles.removeButton}
          onPress={() => handleRemove(item.surahId, item.ayahNum)}
          accessibilityRole="button"
          accessibilityLabel={t.remove}
          hitSlop={8}
        >
          <Ionicons name="trash-outline" size={17} color={UI_COLORS.textMuted} />
        </TouchableOpacity>
      </View>

      <Text
        style={[
          styles.ayahText,
          { fontSize: ayahFontSize, lineHeight: Math.round(ayahFontSize * 1.6) },
          arabicFontFamily ? { fontFamily: arabicFontFamily } : null,
        ]}
      >
        {item.ayahText}
      </Text>
      <TextInput
        style={styles.noteInput}
        placeholder={t.addNote}
        placeholderTextColor={UI_COLORS.textLight}
        defaultValue={item.note ?? ''}
        onEndEditing={(e) => {
          const text = e.nativeEvent.text.trim();
          void updateBookmarkNote(item.surahId, item.ayahNum, text);
        }}
        multiline
        maxLength={200}
      />
    </TouchableOpacity>
  );

  if (loading) {
    return (
      <GlassBackground isDark={isDark}>
        <View style={styles.container}>
          <ActivityIndicator size="large" color="#27ae60" />
          <Text style={styles.loadingText}>{t.loadingBookmarks}</Text>
        </View>
      </GlassBackground>
    );
  }

  if (bookmarks.length === 0 && !pageBookmark && bookmarkHistory.length === 0) {
    return (
      <GlassBackground isDark={isDark}>
        <View style={styles.container}>
          <Text style={styles.emptyText}>
            {t.noBookmarks}
          </Text>
        </View>
      </GlassBackground>
    );
  }

  return (
    <GlassBackground isDark={isDark}>
    <View style={styles.container}>
      <View style={styles.filtersRow}>
        <TouchableOpacity
          style={[styles.filterChip, selectedTag === 'all' && styles.filterChipActive]}
          onPress={() => setSelectedTag('all')}
        >
          <Text style={[styles.filterChipText, selectedTag === 'all' && styles.filterChipTextActive]}>
            {t.all}
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.filterChip, selectedTag === 'memorize' && styles.filterChipActive]}
          onPress={() => setSelectedTag('memorize')}
        >
          <Text style={[styles.filterChipText, selectedTag === 'memorize' && styles.filterChipTextActive]}>
            {t.memorize}
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.filterChip, selectedTag === 'read_recite' && styles.filterChipActive]}
          onPress={() => setSelectedTag('read_recite')}
        >
          <Text style={[styles.filterChipText, selectedTag === 'read_recite' && styles.filterChipTextActive]}>
            {t.readRecite}
          </Text>
        </TouchableOpacity>
      </View>

      {selectedTag === 'memorize' && visibleBookmarks.length >= 1 && (
        <View style={styles.memorizeActionsRow}>
          <TouchableOpacity
            style={[styles.practiceButton, styles.memorizeActionButton]}
            onPress={() => setPracticeModalVisible(true)}
          >
            <Text style={styles.coachButtonText}>{t.practice}</Text>
          </TouchableOpacity>
        </View>
      )}

      {(selectedTag === 'all' || selectedTag === 'read_recite') &&
        (pageBookmark || bookmarkHistory.length > 0) && (
        <View style={styles.pageBookmarkCard}>
          {pageBookmark && (
            <>
              <View style={styles.pageBookmarkHeader}>
                <Ionicons name="bookmark" size={18} color="#f5a623" />
                <Text style={styles.pageBookmarkTitle}>
                  {t.readRecite} — {t.page} {pageBookmark.page}
                  {pageBookmark.ayahNumber ? ` · ${t.ayah} ${pageBookmark.ayahNumber}` : ''}
                </Text>
              </View>
              <View style={styles.pageBookmarkActions}>
                <TouchableOpacity
                  style={styles.pageBookmarkOpen}
                  onPress={() => navigation.navigate('MushafReader' as any, { juzNumber: 1, initialPage: pageBookmark.page })}
                >
                  <Text style={styles.pageBookmarkOpenText}>{t.continueFrom}</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={async () => {
                    // Removing archives the bookmark into history inside savePageBookmark
                    await savePageBookmark(null);
                    setPageBookmarkState(null);
                    setBookmarkHistory(await getPageBookmarkHistory());
                  }}
                >
                  <Text style={styles.pageBookmarkRemove}>{t.remove}</Text>
                </TouchableOpacity>
              </View>
            </>
          )}
          {bookmarkHistory.length > 0 && (
            <View style={[styles.historyRow, !pageBookmark && styles.historyRowStandalone]}>
              <Text style={styles.historyLabel}>{t.previousBookmarks}:</Text>
              {bookmarkHistory.map((h) => (
                <TouchableOpacity
                  key={`hist-${h.page}`}
                  style={styles.historyChipSmall}
                  onPress={() => navigation.navigate('MushafReader' as any, { juzNumber: 1, initialPage: h.page })}
                >
                  <Text style={styles.historyChipSmallText}>{t.page} {h.page}</Text>
                </TouchableOpacity>
              ))}
            </View>
          )}
        </View>
      )}

      {visibleBookmarks.length === 0 && !pageBookmark ? (
        <Text style={styles.filteredEmptyText}>
          {t.noBookmarksForTag}
        </Text>
      ) : null}
      <FlatList
        data={visibleBookmarks}
        keyExtractor={(item) => `${item.surahId}-${item.ayahNum}`}
        renderItem={renderItem}
        contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + 24 }]}
      />

      <RevealPracticeModal
        visible={practiceModalVisible}
        onClose={() => setPracticeModalVisible(false)}
        bookmarks={bookmarks.filter((b) => b.tag === 'memorize')}
      />
      </View>
    </GlassBackground>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  filtersRow: {
    flexDirection: 'row',
    paddingHorizontal: 16,
    marginBottom: 12,
    gap: 8,
  },
  filterChip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.15)',
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  filterChipActive: {
    backgroundColor: UI_COLORS.primary,
    borderColor: UI_COLORS.primary,
  },
  filterChipText: {
    fontSize: 13,
    fontWeight: '600',
    color: UI_COLORS.textMuted,
  },
  filterChipTextActive: {
    color: UI_COLORS.white,
  },
  filteredEmptyText: {
    fontSize: 14,
    color: UI_COLORS.textMuted,
    textAlign: 'center',
    marginBottom: 12,
  },
  list: { paddingHorizontal: 16, paddingBottom: 24 },
  card: {
    backgroundColor: UI_COLORS.card,
    borderRadius: UI_RADII.lg,
    borderWidth: 1,
    borderColor: UI_COLORS.cardBorder,
    padding: 14,
    marginBottom: 10,
  },
  darkCard: {
    backgroundColor: 'rgba(26, 38, 52, 0.75)',
    borderColor: 'rgba(255, 255, 255, 0.08)',
  },
  header: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 },
  headerText: { flex: 1 },
  tagPill: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
  },
  tagMemorize: {
    backgroundColor: 'rgba(31,157,85,0.2)',
  },
  tagRead: {
    backgroundColor: 'rgba(93,219,146,0.2)',
  },
  tagPillText: {
    fontSize: 11,
    fontWeight: '700',
    color: 'rgba(255,255,255,0.8)',
  },
  surahName: {
    fontSize: 18,
    fontWeight: '600',
    color: UI_COLORS.text,
  },
  ayahNumber: { fontSize: 13, color: UI_COLORS.mint, marginTop: 2 },
  removeButton: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.2)' },
  ayahText: {
    fontSize: 26,
    textAlign: 'right',
    direction: 'ltr', // keeps this side fixed when the app is right-to-left
    color: UI_COLORS.text,
    lineHeight: 42,
  },
  translation: {
    fontSize: 16,
    color: UI_COLORS.text,
    marginTop: 12,
    lineHeight: 24,
  },
  noteInput: {
    marginTop: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.15)',
    backgroundColor: 'rgba(255,255,255,0.1)',
    fontSize: 13,
    color: UI_COLORS.text,
    fontStyle: 'italic',
  },
  darkNoteInput: {
    backgroundColor: 'rgba(26,38,52,0.5)',
    borderColor: 'rgba(255,255,255,0.08)',
    color: '#e0e0e0',
  },
  emptyText: {
    fontSize: 18,
    textAlign: 'center',
    color: UI_COLORS.textMuted,
    marginTop: 100,
    paddingHorizontal: 40,
  },
  loadingText: {
    marginTop: 16,
    fontSize: 16,
    color: UI_COLORS.text,
    textAlign: 'center',
  },
  memorizeActionsRow: {
    flexDirection: 'row',
    marginHorizontal: 16,
    marginBottom: 12,
    gap: 10,
  },
  memorizeActionButton: {
    flex: 1,
    marginHorizontal: 0,
    marginBottom: 0,
  },
  practiceButton: {
    backgroundColor: UI_COLORS.primary,
    paddingVertical: 14,
    borderRadius: UI_RADII.sm,
    alignItems: 'center',
    ...UI_SHADOWS.card,
  },
  coachButtonText: {
    color: UI_COLORS.white,
    fontSize: 15,
    fontWeight: '700',
  },
  darkText: { color: UI_COLORS.white },
  darkMutedText: { color: '#a8b3bd' },
  pageBookmarkCard: {
    marginHorizontal: 16,
    marginBottom: 12,
    padding: 14,
    backgroundColor: 'rgba(245,166,35,0.08)',
    borderWidth: 1,
    borderColor: 'rgba(245,166,35,0.25)',
    borderRadius: UI_RADII.lg,
  },
  pageBookmarkHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 10,
  },
  pageBookmarkTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: UI_COLORS.white,
  },
  pageBookmarkActions: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  pageBookmarkOpen: {
    backgroundColor: 'rgba(93,219,146,0.2)',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: UI_RADII.sm,
  },
  pageBookmarkOpenText: {
    fontSize: 13,
    fontWeight: '600',
    color: UI_COLORS.mint,
  },
  pageBookmarkRemove: {
    fontSize: 13,
    color: UI_COLORS.danger,
    fontWeight: '600',
  },
  historyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(255,255,255,0.15)',
  },
  historyRowStandalone: {
    marginTop: 0,
    paddingTop: 0,
    borderTopWidth: 0,
  },
  historyLabel: {
    fontSize: 12,
    color: UI_COLORS.textMuted,
  },
  historyChipSmall: {
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderWidth: 1,
    borderColor: 'rgba(245,166,35,0.3)',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  historyChipSmallText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#f5c778',
  },
});
