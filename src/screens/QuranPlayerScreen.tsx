import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  FlatList,
  Modal,
  TextInput,
  TouchableWithoutFeedback,
} from 'react-native';
import { useSurahPlaylist } from '../hooks/useSurahPlaylist';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSettings } from '../context/SettingsContext';
import { useThemedAlert } from '../context/ThemedAlertContext';
import { resolveArabicFontFamily } from '../theme/fonts';
import { fetchSurahs } from '../services/quranApi';
import { getSurahAudioUrl } from '../services/quranApi';
import { UI_COLORS, UI_RADII, UI_SHADOWS } from '../theme/ui';
import { UI_GLASS } from '../theme/ui';
import GlassBackground from '../components/GlassBackground';
import { normalizeArabicForSearch } from '../utils/arabicSearch';
import { NumberStar } from '../components/ui';
import CompactPlayerCard from '../components/CompactPlayerCard';
import { useLanguage } from '../i18n';
import { Ionicons } from '@expo/vector-icons';
import {
  getDownloadedSurahIds,
  downloadSurahAudio,
  deleteSurahAudio,
} from '../services/audioDownloadService';
import { logAudioEvent } from '../services/audioDebugService';
import DirectionRoot from '../components/DirectionRoot';

interface Surah {
  id: number;
  name_simple: string;
  name_arabic: string;
}

interface Reciter {
  id: string;
  name: string;
}

const RECITERS: Reciter[] = [
  { id: 'abdul_baset/mujawwad', name: 'Abdul Basit Mujawwad' },
  { id: 'abdul_baset/murattal', name: 'Abdul Basit Murattal' },
  { id: 'abdurrahmaan_as_sudais/murattal', name: 'Abdurrahmaan As-Sudais' },
  { id: 'abu_bakr_shatri/murattal', name: 'Abu Bakr Ash-Shatri' },
  { id: 'khalil_al_husary/murattal', name: 'Khalil Al-Husary' },
  { id: 'mishari_al_afasy/murattal', name: 'Mishari Al-Afasy' },
  { id: 'siddiq_minshawi/murattal', name: 'Siddiq Al-Minshawi' },
  { id: 'saud_ash-shuraym/murattal', name: 'Saud Ash-Shuraym' },
  { id: 'ahmed_ibn_3ali_al-3ajamy', name: 'Ahmed Ibn 3ali Al-3ajamy' },
  { id: 'maher_almu3aiqly/year1422-1423', name: 'Maher Almu3aiqly' },
  { id: 'yasser_ad-dussary', name: 'Yasser Ad-Dussary' },
];

const SELECTED_RECITER_KEY = 'quran_pulse_selected_reciter';

export default function QuranPlayerScreen() {
  const insets = useSafeAreaInsets();
  const [allSurahs, setAllSurahs] = useState<Surah[]>([]);
  const [surahs, setSurahs] = useState<Surah[]>([]);
  const [selectedReciter, setSelectedReciter] = useState<Reciter>(RECITERS[0]);
  const [reciterModalVisible, setReciterModalVisible] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  const [downloadedIds, setDownloadedIds] = useState<Set<number>>(new Set());
  const [downloadingId, setDownloadingId] = useState<number | null>(null);
  const [downloadPct, setDownloadPct] = useState(0);
  const flatListRef = useRef<FlatList>(null);
  const { settings } = useSettings();
  const { showAlert } = useThemedAlert();
  const { t, lang } = useLanguage();
  const isDark = settings.isDarkMode;
  const arabicNameFontSize = Math.max(18, settings.arabicFontSize - 10);
  const arabicFontFamily = resolveArabicFontFamily(settings.arabicFontFamily);

  const showLoadError = () =>
    showAlert({ title: t.error, message: t.audioLoadFailed, variant: 'danger' });
  const player = useSurahPlaylist(showLoadError);
  const { surahId, status, play, showOnLockScreen } = player;
  const selectedSurah = useMemo(
    () => allSurahs.find((s) => s.id === surahId) ?? null,
    [allSurahs, surahId],
  );

  // Load surahs
  useEffect(() => {
    fetchSurahs().then((data) => {
      setAllSurahs(data);
      setSurahs(data);
    });
  }, []);

  // Load saved reciter preference
  useEffect(() => {
    const loadSavedReciter = async () => {
      try {
        const savedId = await AsyncStorage.getItem(SELECTED_RECITER_KEY);
        if (savedId) {
          const savedReciter = RECITERS.find(r => r.id === savedId);
          if (savedReciter) {
            setSelectedReciter(savedReciter);
          }
        }
      } catch (error) {
        console.error('Failed to load saved reciter:', error);
      }
    };
    loadSavedReciter();
  }, []);

  // Save reciter when changed
  useEffect(() => {
    const saveReciter = async () => {
      try {
        await AsyncStorage.setItem(SELECTED_RECITER_KEY, selectedReciter.id);
      } catch (error) {
        console.error('Failed to save reciter:', error);
      }
    };
    saveReciter();
  }, [selectedReciter]);

  // Search filter
  useEffect(() => {
    if (!searchQuery.trim()) {
      setSurahs(allSurahs);
      return;
    }

    const query = normalizeArabicForSearch(searchQuery);
    const filtered = allSurahs.filter((surah) =>
      normalizeArabicForSearch(surah.name_simple).includes(query) ||
      normalizeArabicForSearch(surah.name_arabic).includes(query)
    );
    setSurahs(filtered);
  }, [searchQuery, allSurahs]);

  // Auto-scroll to selected surah when it changes
  useEffect(() => {
    if (!selectedSurah || !flatListRef.current) {
      return;
    }

    if (surahs.length === 0) {
      return;
    }

    const timer = setTimeout(() => {
      const index = surahs.findIndex(s => s.id === selectedSurah.id);
      if (index < 0 || index >= surahs.length) {
        return;
      }

      try {
        flatListRef.current?.scrollToIndex({
          index,
          animated: true,
          viewPosition: 0.5, // Center the item
        });
      } catch {
        // Ignore stale/race scroll requests when list size changes during search.
      }
    }, 300);

    return () => clearTimeout(timer);
  }, [selectedSurah, surahs]);

  const playSurah = useCallback(
    async (id: number, reciterId = selectedReciter.id) => {
      try {
        await play(reciterId, id);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        logAudioEvent('surah', 'load_error', message);
        console.error('Audio error:', error);
        showAlert({ title: t.error, message: t.audioLoadFailed, variant: 'danger' });
      }
    },
    [play, selectedReciter.id, showAlert],
  );

  // Refresh downloaded-surah set when the reciter changes
  useEffect(() => {
    getDownloadedSurahIds(selectedReciter.id).then(setDownloadedIds);
  }, [selectedReciter.id]);

  // Keep the lock screen title in step with the surah that is playing
  useEffect(() => {
    if (selectedSurah) {
      showOnLockScreen({
        title: `${selectedSurah.id}. ${lang === 'ar' ? selectedSurah.name_arabic : selectedSurah.name_simple}`,
        artist: selectedReciter.name,
      });
    }
  }, [selectedSurah, selectedReciter.name, showOnLockScreen, status?.isLoaded, lang]);

  const selectSurah = (surah: Surah) => {
    if (surah.id !== surahId) {
      void playSurah(surah.id);
    }
  };

  const togglePlayPause = () => {
    if (!selectedSurah) return;
    if (player.hasFailed()) {
      void playSurah(selectedSurah.id);
    } else if (status?.playing) {
      player.pause();
    } else {
      player.resume();
    }
  };

  const handlePrevious = () => {
    if (surahId && surahId > 1) {
      void playSurah(surahId - 1);
    }
  };

  const handleNext = () => {
    if (surahId && surahId < allSurahs.length) {
      void playSurah(surahId + 1);
    }
  };

  // Track playing/paused transitions to help diagnose silent background stops
  const lastLoggedSurahPlayingRef = useRef<boolean | null>(null);
  useEffect(() => {
    if (!surahId || !status) {
      lastLoggedSurahPlayingRef.current = null;
      return;
    }
    if (status.playing !== lastLoggedSurahPlayingRef.current) {
      lastLoggedSurahPlayingRef.current = status.playing;
      logAudioEvent(
        'surah',
        status.playing ? 'playing' : 'paused',
        `surah=${surahId} loaded=${status.isLoaded}`,
      );
    }
  }, [status, surahId]);

  const seekTo = async (value: number) => {
    if (status?.isLoaded) {
      await player.seekTo(value / 1000);
    }
  };

  const clearSearch = () => {
    setSearchQuery('');
  };

  const renderReciter = ({ item }: { item: Reciter }) => (
    <TouchableOpacity
      style={styles.reciterModalItem}
      onPress={() => {
        setSelectedReciter(item);
        setReciterModalVisible(false);
        if (surahId && item.id !== selectedReciter.id) {
          void playSurah(surahId, item.id);
        }
      }}
    >
      <Text style={styles.reciterModalText}>{item.name}</Text>
    </TouchableOpacity>
  );

  const handleDownloadPress = async (item: Surah) => {
    if (downloadingId !== null) return;

    if (downloadedIds.has(item.id)) {
      showAlert({
        title: t.removeDownload,
        message: `${item.id}. ${lang === 'ar' ? item.name_arabic : item.name_simple}`,
        variant: 'danger',
        buttons: [
          { text: t.cancel, role: 'cancel' },
          {
            text: t.remove,
            role: 'destructive',
            onPress: async () => {
              await deleteSurahAudio(selectedReciter.id, item.id);
              setDownloadedIds(await getDownloadedSurahIds(selectedReciter.id));
            },
          },
        ],
      });
      return;
    }

    setDownloadingId(item.id);
    setDownloadPct(0);
    const url = getSurahAudioUrl(selectedReciter.id, item.id);
    const uri = await downloadSurahAudio(selectedReciter.id, item.id, url, setDownloadPct);
    setDownloadingId(null);
    if (uri) {
      setDownloadedIds(await getDownloadedSurahIds(selectedReciter.id));
    } else {
      showAlert({ title: t.error, message: t.downloadFailed, variant: 'danger' });
    }
  };

  const renderSurah = ({ item }: { item: Surah }) => (
    <TouchableOpacity
      style={[
        styles.surahItem,
        selectedSurah?.id === item.id && styles.selectedSurahItem,
      ]}
      onPress={() => selectSurah(item)}
    >
      <NumberStar value={item.id} />
      <View style={styles.surahNameWrap}>
        {lang !== 'ar' && <Text style={styles.surahEnglish}>{item.name_simple}</Text>}
        <Text
          style={[
            styles.surahArabic,
            { fontSize: arabicNameFontSize },
            arabicFontFamily ? { fontFamily: arabicFontFamily } : null,
          ]}
        >
          {item.name_arabic}
        </Text>
      </View>
      <TouchableOpacity
        onPress={() => void handleDownloadPress(item)}
        accessibilityRole="button"
        accessibilityLabel={downloadedIds.has(item.id) ? t.a11yRemoveDownload : t.a11yDownload}
        hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
        style={styles.downloadButton}
      >
        {downloadingId === item.id ? (
          <Text style={styles.downloadPct}>{Math.round(downloadPct * 100)}%</Text>
        ) : (
          <Ionicons
            name={downloadedIds.has(item.id) ? 'checkmark-circle' : 'download-outline'}
            size={22}
            color={downloadedIds.has(item.id) ? UI_COLORS.primary : 'rgba(255,255,255,0.4)'}
          />
        )}
      </TouchableOpacity>
    </TouchableOpacity>
  );

  return (
    <GlassBackground isDark={isDark}>
    <View style={styles.container}>

      <TouchableOpacity
        style={styles.reciterSelector}
        onPress={() => setReciterModalVisible(true)}
        accessibilityRole="button"
        accessibilityLabel={`${t.reciter}: ${selectedReciter.name}`}
      >
        <Ionicons name="mic" size={20} color={UI_COLORS.gold} />
        <View style={styles.reciterText}>
          <Text style={styles.reciterLabel}>{t.reciter}</Text>
          <Text style={styles.selectedReciterText} numberOfLines={1}>{selectedReciter.name}</Text>
        </View>
        <Ionicons name="chevron-down" size={18} color={UI_COLORS.textMuted} />
      </TouchableOpacity>

      {/* Search Bar */}
      <View style={styles.searchContainer}>
        <View style={styles.searchWrapper}>
          <TextInput
            style={styles.searchInput}
            placeholder={t.searchSurahs}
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

      {/* In-content Player */}
      {selectedSurah && (
        <CompactPlayerCard
          isDark={isDark}
          badgeLabel={String(selectedSurah.id)}
          title={t.nowPlaying}
          subtitle={lang === 'ar' ? selectedSurah.name_arabic : selectedSurah.name_simple}
          currentMs={(status?.currentTime || 0) * 1000}
          durationMs={(status?.duration || 0) * 1000}
          isPlaying={!!status?.playing}
          isBusy={player.isStarting}
          disablePrev={selectedSurah.id === 1}
          disableNext={selectedSurah.id === 114}
          onPrev={handlePrevious}
          onNext={handleNext}
          onTogglePlay={togglePlayPause}
          onSeek={(value) => {
            void seekTo(value);
          }}
          onClose={player.stop}
          layout="inline"
        />
      )}

      {/* Surah List with auto-scroll */}
      <FlatList
        ref={flatListRef}
        data={surahs}
        renderItem={renderSurah}
        keyExtractor={(item) => item.id.toString()}
        contentContainerStyle={[styles.surahList, { paddingBottom: insets.bottom + 12 }]}
        showsVerticalScrollIndicator={false}
        onScrollToIndexFailed={() => {}}
      />

      {/* Reciter Modal */}
      <Modal visible={reciterModalVisible} animationType="slide" transparent>
        <DirectionRoot>
          <View style={styles.modalOverlay}>
            <View style={styles.reciterModal}>
              <Text style={styles.modalTitle}>{t.selectReciter}</Text>
              <FlatList
                data={RECITERS}
                renderItem={renderReciter}
                keyExtractor={(item) => item.id}
              />
              <TouchableOpacity onPress={() => setReciterModalVisible(false)}>
                <Text style={styles.modalClose}>{t.close}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </DirectionRoot>
      </Modal>
    </View>
    </GlassBackground>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  reciterSelector: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
    marginHorizontal: 16,
    borderRadius: UI_RADII.lg,
    borderWidth: 1,
    borderColor: UI_COLORS.goldBorder,
    backgroundColor: UI_COLORS.goldSoft,
  },
  reciterText: { flex: 1 },
  darkReciterSelector: {
    backgroundColor: 'rgba(26, 38, 52, 0.75)',
    borderColor: 'rgba(255, 255, 255, 0.08)',
  },
  reciterLabel: { fontSize: 12, color: UI_COLORS.textMuted },
  selectedReciterText: { fontSize: 16, fontWeight: '700', color: UI_COLORS.white },
  searchContainer: { paddingHorizontal: 16, paddingVertical: 10 },
  searchWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderRadius: UI_RADII.md,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.15)',
    ...UI_SHADOWS.input,
  },
  darkSearchWrapper: {
    backgroundColor: 'rgba(26, 38, 52, 0.75)',
    borderColor: 'rgba(255, 255, 255, 0.08)',
  },
  searchInput: { flex: 1, paddingHorizontal: 16, paddingVertical: 11, fontSize: 15, color: UI_COLORS.text },
  clearButton: { paddingHorizontal: 16 },
  clearIcon: { fontSize: 20, color: UI_COLORS.textMuted },
  surahList: { paddingHorizontal: 16, paddingBottom: 12 },
  surahItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    marginBottom: 8,
    borderRadius: UI_RADII.md,
    borderWidth: 1,
    borderColor: UI_COLORS.cardBorder,
    backgroundColor: UI_COLORS.card,
  },
  darkSurahItem: {
    backgroundColor: 'rgba(26, 38, 52, 0.75)',
    borderColor: 'rgba(255, 255, 255, 0.08)',
  },
  selectedSurahItem: { backgroundColor: UI_COLORS.mintSoft, borderColor: UI_COLORS.mintBorder },
  surahNameWrap: { flex: 1 },
  downloadButton: {
    paddingHorizontal: 6,
    minWidth: 40,
    alignItems: 'center',
  },
  downloadPct: {
    fontSize: 11,
    fontWeight: '700',
    color: UI_COLORS.primary,
  },
  surahEnglish: { fontSize: 16, color: UI_COLORS.white, fontWeight: '700' },
  surahArabic: { fontSize: 20, color: UI_COLORS.gold },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.7)', justifyContent: 'center', alignItems: 'center' },
  modal: { backgroundColor: 'rgba(23,56,77,0.95)', padding: 20, borderRadius: UI_RADII.md, width: '90%', maxHeight: '80%' },
  reciterModal: { backgroundColor: 'rgba(23,56,77,0.95)', padding: 20, borderRadius: UI_RADII.md, width: '90%', maxHeight: '80%' },
  modalTitle: { fontSize: 20, fontWeight: 'bold', textAlign: 'center', marginBottom: 16, color: UI_COLORS.text },
  reciterModalItem: { padding: 14, borderBottomWidth: 1, borderColor: UI_COLORS.border },
  reciterModalText: { fontSize: 16, color: UI_COLORS.text },
  modalClose: { textAlign: 'center', padding: 14, color: UI_COLORS.danger, fontWeight: 'bold' },
  darkText: { color: UI_COLORS.white },
});
