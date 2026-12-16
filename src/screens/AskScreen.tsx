import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Keyboard,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useNavigation, useRoute } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';

import GlassBackground from '../components/GlassBackground';
import ReportAiButton from '../components/ReportAiButton';
import { useLanguage } from '../i18n';
import { useSettings } from '../context/SettingsContext';
import { resolveArabicFontFamily } from '../theme/fonts';
import { UI_COLORS, UI_RADII } from '../theme/ui';
import { askWithSources, searchVerses, type AskResult, type AskSource, type SearchResult } from '../services/aiService';
import { AiConsentRequiredError, aiErrorMessage, requestAiConsent } from '../services/aiConsent';
import { hydrateSearchResults } from '../services/aiVerses';
import { addPastQuestion, clearPastQuestions, getPastQuestions, type PastQuestion } from '../services/askHistory';
import { addSearchHistory, clearSearchHistory, getSearchHistory, type SearchHistoryItem } from '../services/searchHistoryService';
import { fetchSurahs } from '../services/quranApi';
import type { Surah } from '../types';

type Mode = 'ask' | 'find';

export default function AskScreen() {
  const navigation = useNavigation<any>();
  const params = (useRoute().params ?? {}) as { verseKey?: string; mode?: Mode; query?: string; nonce?: number };
  const { t, lang } = useLanguage();
  const { settings } = useSettings();
  const arabicFont = resolveArabicFontFamily(settings.arabicFontFamily);

  const [mode, setMode] = useState<Mode>('ask');
  const [question, setQuestion] = useState('');
  const [verseKey, setVerseKey] = useState<string | undefined>();
  const [shown, setShown] = useState<PastQuestion | null>(null);
  const [asking, setAsking] = useState(false);
  const [askError, setAskError] = useState<string | null>(null);
  const [past, setPast] = useState<PastQuestion[]>([]);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchResult[] | null>(null);
  const [finding, setFinding] = useState(false);
  const [findError, setFindError] = useState<string | null>(null);
  const [searches, setSearches] = useState<SearchHistoryItem[]>([]);
  const [surahs, setSurahs] = useState<Surah[]>([]);
  const [needsConsent, setNeedsConsent] = useState(false);
  // One each, so starting a search never cancels a question still being answered
  const request = useRef<AbortController | null>(null);
  const findRequest = useRef<AbortController | null>(null);

  useEffect(() => {
    getPastQuestions().then(setPast);
    getSearchHistory().then(setSearches).catch(() => {});
    fetchSurahs().then((list) => setSurahs(list as Surah[])).catch(() => {});
    return () => {
      request.current?.abort();
      findRequest.current?.abort();
    };
  }, []);

  const surahName = useCallback(
    (id: number) => {
      const surah = surahs.find((s) => Number(s.id) === id);
      return surah ? (lang === 'ar' ? surah.name_arabic : surah.name_simple) : '';
    },
    [surahs, lang],
  );

  const findVerses = useCallback(
    async (text: string) => {
      const wanted = text.trim();
      if (wanted.length < 2) return;
      findRequest.current?.abort();
      const controller = new AbortController();
      findRequest.current = controller;
      setNeedsConsent(false);
      setFinding(true);
      setFindError(null);
      setResults(null);
      try {
        const list = surahs.length ? surahs : ((await fetchSurahs()) as Surah[]);
        const byId = new Map(list.map((s) => [Number(s.id), s]));
        const raw = await searchVerses(wanted, controller.signal, lang);
        // The model recalls references from memory, so drop any that do not exist
        const real = raw.filter((r) => {
          const surah = byId.get(r.surahId);
          return !!surah && r.ayahNumber >= 1 && r.ayahNumber <= surah.verses_count;
        });
        // Verse text and surah names come from the app, never from the model
        const found = (await hydrateSearchResults(real, lang, settings.translationId)).map((r) => {
          const surah = byId.get(r.surahId)!;
          return { ...r, surahName: lang === 'ar' ? surah.name_arabic : surah.name_simple };
        });
        if (controller.signal.aborted) return;
        setResults(found);
        if (found.length) {
          await addSearchHistory(wanted, found.length);
          setSearches(await getSearchHistory());
        }
      } catch (error) {
        if (!controller.signal.aborted) {
          setNeedsConsent(error instanceof AiConsentRequiredError);
          setFindError(aiErrorMessage(error, t.findFailed));
        }
      } finally {
        if (!controller.signal.aborted) setFinding(false);
      }
    },
    [surahs, lang, settings.translationId, t],
  );

  // Opened from a verse, or from the search box on the Quran tab
  useEffect(() => {
    if (params.verseKey) {
      setMode('ask');
      setVerseKey(params.verseKey);
      setShown(null);
    } else if (params.mode === 'find') {
      setMode('find');
      if (params.query) {
        setQuery(params.query);
        void findVerses(params.query);
      }
    }
    // Only a new visit should apply these, not a changed callback
  }, [params.verseKey, params.mode, params.query, params.nonce]);

  const ask = async () => {
    const wanted = question.trim();
    if (!wanted || asking) return;
    Keyboard.dismiss();
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setAsking(true);
    setAskError(null);
    setShown(null);
    setExpanded(null);
    try {
      const result: AskResult = await askWithSources(wanted, lang, verseKey, controller.signal);
      const item = { question: wanted, verseKey, lang, askedAt: Date.now(), result };
      setShown(item);
      setPast(await addPastQuestion(item));
    } catch (error) {
      if (!controller.signal.aborted) setAskError(aiErrorMessage(error, t.askFailed));
    } finally {
      if (!controller.signal.aborted) setAsking(false);
    }
  };

  const openVerse = (surahId: number, ayah: number) => {
    const surah = surahs.find((s) => Number(s.id) === surahId);
    if (surah) navigation.navigate('Surah', { surah, surahs, initialAyah: ayah, scrollNonce: Date.now() });
  };

  const reference = (s: AskSource) => {
    if (s.source === 'quran') return `${t.sourceQuran} · ${surahName(s.sura)} ${s.sura}:${s.aya}`;
    const book = ({
      'Bukhari.Sahih': t.sourceBukhari,
      'Muslim.Sahih': t.sourceMuslim,
      'Suyuti.TafsirJalalayn': t.sourceJalalayn,
      'IbnKathir.TafsirQuran': t.sourceIbnKathir,
      'Tabari.JamicBayan': t.sourceTabari,
      'AbuCabdAllahQurtubi.JamicLiAhkamQuran': t.sourceQurtubi,
      'IbnAhmadWahidiNaysaburi.AsbabNuzul': t.sourceAsbab,
      'IbnAhmadWahidiNaysaburi.WajizFiTafsir': t.sourceWajiz,
    } as Record<string, string>)[s.source] ?? s.source;
    if (s.sura > 0) return `${book} · ${s.sura}:${s.aya}`;
    // Some editions have no page numbers
    if (!s.volume || !s.page) return book;
    return `${book} · ${t.askVolumePage.replace('{volume}', String(s.volume)).replace('{page}', String(s.page))}`;
  };

  const statusLine = (result: AskResult) =>
    result.status === 'not_found' ? t.askNotFound
      : result.status === 'declined' ? t.askDeclined
        : result.status === 'unverified' ? t.askUnverified
          : null;

  return (
    <GlassBackground>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
        <View style={styles.modes}>
          {(['ask', 'find'] as const).map((value) => (
            <TouchableOpacity
              key={value}
              style={[styles.mode, mode === value && styles.modeActive]}
              onPress={() => setMode(value)}
              accessibilityRole="button"
              accessibilityState={{ selected: mode === value }}
            >
              <Text style={[styles.modeText, mode === value && styles.modeTextActive]}>
                {value === 'ask' ? t.askModeAsk : t.askModeFind}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        {mode === 'ask' ? (
          <>
            {verseKey && (
              <TouchableOpacity style={styles.chip} onPress={() => setVerseKey(undefined)} accessibilityRole="button">
                <Text style={styles.chipText}>{t.askAboutVerse} {verseKey}</Text>
                <Ionicons name="close" size={16} color={UI_COLORS.textMuted} />
              </TouchableOpacity>
            )}
            <TextInput
              style={[styles.input, styles.questionInput]}
              placeholder={t.askPlaceholder}
              placeholderTextColor={UI_COLORS.textLight}
              value={question}
              onChangeText={setQuestion}
              maxLength={600}
              multiline
            />
            <TouchableOpacity
              style={[styles.button, (!question.trim() || asking) && styles.buttonDisabled]}
              onPress={ask}
              disabled={!question.trim() || asking}
              accessibilityRole="button"
            >
              <Ionicons name="sparkles" size={18} color={UI_COLORS.white} />
              <Text style={styles.buttonText}>{t.askButton}</Text>
            </TouchableOpacity>

            {!shown && !asking && !question.trim() && (
              <View style={styles.intro}>
                <View style={styles.introIcon}>
                  <Ionicons name="library" size={26} color={UI_COLORS.gold} />
                </View>
                <Text style={styles.introText}>{t.askIntro}</Text>
                <View style={styles.examples}>
                  {[t.askExample1, t.askExample2, t.askExample3].map((example) => (
                    <TouchableOpacity
                      key={example}
                      style={styles.example}
                      onPress={() => setQuestion(example)}
                      accessibilityRole="button"
                    >
                      <Text style={styles.exampleText}>{example}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>
            )}

            {asking && (
              <View style={styles.loading}>
                <ActivityIndicator color={UI_COLORS.tabActive} />
                <Text style={styles.muted}>{t.askSearching}</Text>
              </View>
            )}
            {askError && <Text style={styles.error}>{askError}</Text>}

            {shown && (
              <View style={styles.card}>
                <Text style={styles.asked}>{shown.question}</Text>
                {statusLine(shown.result) && <Text style={styles.status}>{statusLine(shown.result)}</Text>}
                {!!shown.result.answer && <Text style={styles.answer} selectable>{shown.result.answer}</Text>}

                {shown.result.sources.length > 0 && <Text style={styles.heading}>{t.askSources}</Text>}
                {shown.result.sources.map((source) => {
                  const open = expanded === source.id;
                  return (
                    <View key={source.id} style={styles.source}>
                      <Text style={styles.reference}>[{source.n}] {reference(source)}</Text>
                      <Text style={[styles.arabic, arabicFont ? { fontFamily: arabicFont } : null]} selectable>
                        {open ? source.text : source.quote}
                      </Text>
                      <View style={styles.sourceActions}>
                        {source.text !== source.quote && (
                          <TouchableOpacity onPress={() => setExpanded(open ? null : source.id)} hitSlop={8}>
                            <Text style={styles.link}>{open ? t.askShowLess : t.askShowFull}</Text>
                          </TouchableOpacity>
                        )}
                        {source.sura > 0 && (
                          <TouchableOpacity onPress={() => openVerse(source.sura, source.aya)} hitSlop={8}>
                            <Text style={styles.link}>{t.askOpenVerse}</Text>
                          </TouchableOpacity>
                        )}
                      </View>
                    </View>
                  );
                })}

                <Text style={styles.small}>{t.askDisclaimer}</Text>
                {!!shown.result.answer && (
                  <ReportAiButton feature="ask" content={`${shown.question}\n\n${shown.result.answer}`} light />
                )}
              </View>
            )}

            {past.length > 0 && (
              <>
                <View style={styles.headingRow}>
                  <Text style={styles.heading}>{t.askPast}</Text>
                  <TouchableOpacity onPress={() => clearPastQuestions().then(() => setPast([]))} hitSlop={8}>
                    <Text style={styles.link}>{t.clearHistory}</Text>
                  </TouchableOpacity>
                </View>
                <View style={styles.list}>
                  {past.map((item, index) => (
                    <TouchableOpacity
                      key={item.askedAt}
                      style={[styles.row, index > 0 && styles.rowDivider]}
                      onPress={() => {
                        setShown(item);
                        setExpanded(null);
                        setVerseKey(item.verseKey);
                        setQuestion(item.question);
                      }}
                    >
                      <Text style={styles.rowText} numberOfLines={2}>{item.question}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </>
            )}
            <Text style={styles.small}>{t.askCredit}</Text>
          </>
        ) : (
          <>
            <TextInput
              style={styles.input}
              placeholder={t.findPlaceholder}
              placeholderTextColor={UI_COLORS.textLight}
              value={query}
              onChangeText={setQuery}
              returnKeyType="search"
              onSubmitEditing={() => void findVerses(query)}
              autoCorrect={false}
            />
            {!results && !finding && !query.trim() && (
              <View style={styles.examples}>
                {[t.findExample1, t.findExample2, t.findExample3].map((example) => (
                  <TouchableOpacity
                    key={example}
                    style={styles.example}
                    onPress={() => {
                      setQuery(example);
                      void findVerses(example);
                    }}
                    accessibilityRole="button"
                  >
                    <Text style={styles.exampleText}>{example}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            )}
            {finding && (
              <View style={styles.loading}>
                <ActivityIndicator color={UI_COLORS.tabActive} />
                <Text style={styles.muted}>{t.aiSearching}</Text>
              </View>
            )}
            {findError && <Text style={styles.error}>{findError}</Text>}
            {needsConsent && (
              <TouchableOpacity
                style={styles.button}
                onPress={async () => {
                  if (await requestAiConsent(lang)) void findVerses(query);
                }}
                accessibilityRole="button"
              >
                <Text style={styles.buttonText}>{t.aiConsentEnable}</Text>
              </TouchableOpacity>
            )}
            {results && results.length === 0 && <Text style={styles.status}>{t.noResults}</Text>}
            {results && results.length > 0 && (
              <>
                <Text style={styles.small}>{results.length} {t.versesFound}. {t.notExhaustiveHint}</Text>
                {results.map((r) => (
                  <TouchableOpacity key={r.verseKey} style={styles.card} onPress={() => openVerse(r.surahId, r.ayahNumber)}>
                    <Text style={styles.reference}>{r.surahName} · {r.verseKey}</Text>
                    <Text style={styles.answer} numberOfLines={4}>{r.translation}</Text>
                    <Text style={styles.muted}>{r.relevance}</Text>
                  </TouchableOpacity>
                ))}
                <ReportAiButton
                  feature="search"
                  content={[query, ...results.map((r) => `${r.verseKey}: ${r.relevance}`)].join('\n')}
                  light
                />
              </>
            )}
            {!results && !finding && searches.length > 0 && (
              <>
                <View style={styles.headingRow}>
                  <Text style={styles.heading}>{t.recentSearches}</Text>
                  <TouchableOpacity onPress={() => clearSearchHistory().then(() => setSearches([]))} hitSlop={8}>
                    <Text style={styles.link}>{t.clearHistory}</Text>
                  </TouchableOpacity>
                </View>
                <View style={styles.list}>
                  {searches.slice(0, 8).map((item, index) => (
                    <TouchableOpacity
                      key={item.query}
                      style={[styles.row, index > 0 && styles.rowDivider]}
                      onPress={() => {
                        setQuery(item.query);
                        void findVerses(item.query);
                      }}
                    >
                      <Text style={styles.rowText} numberOfLines={1}>{item.query}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </>
            )}
          </>
        )}
      </ScrollView>
    </GlassBackground>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, paddingBottom: 40, gap: 12 },
  modes: { flexDirection: 'row', backgroundColor: 'rgba(0,0,0,0.22)', borderRadius: UI_RADII.sm, padding: 4 },
  mode: { flex: 1, alignItems: 'center', paddingVertical: 9, borderRadius: UI_RADII.sm - 4 },
  modeActive: { backgroundColor: UI_COLORS.primary },
  modeText: { color: UI_COLORS.textMuted, fontWeight: '600', fontSize: 14 },
  modeTextActive: { color: UI_COLORS.white },
  chip: {
    flexDirection: 'row',
    alignSelf: 'flex-start',
    alignItems: 'center',
    gap: 8,
    backgroundColor: UI_COLORS.card,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  chipText: { color: UI_COLORS.white, fontSize: 13 },
  input: {
    backgroundColor: UI_COLORS.card,
    borderRadius: UI_RADII.sm,
    borderWidth: 1,
    borderColor: UI_COLORS.divider,
    color: UI_COLORS.white,
    fontSize: 16,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  intro: {
    alignItems: 'center',
    gap: 10,
    padding: 16,
    borderRadius: UI_RADII.xl,
    borderWidth: 1,
    borderColor: UI_COLORS.goldBorder,
    backgroundColor: 'rgba(8,38,34,0.55)',
  },
  introIcon: { width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center', backgroundColor: UI_COLORS.goldSoft },
  introText: { color: UI_COLORS.textSoft, fontSize: 14, lineHeight: 21, textAlign: 'center' },
  examples: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8 },
  example: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: UI_COLORS.mintBorder,
    backgroundColor: UI_COLORS.mintSoft,
  },
  exampleText: { color: UI_COLORS.mint, fontSize: 13, fontWeight: '700' },
  questionInput: { minHeight: 90, textAlignVertical: 'top' },
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: UI_COLORS.primary,
    borderRadius: UI_RADII.sm,
    minHeight: 48,
  },
  buttonDisabled: { opacity: 0.45 },
  buttonText: { color: UI_COLORS.white, fontWeight: '700', fontSize: 16 },
  loading: { alignItems: 'center', gap: 8, paddingVertical: 8 },
  muted: { color: UI_COLORS.textMuted, fontSize: 13, textAlign: 'center' },
  error: { color: '#ff9d92', fontSize: 14 },
  status: { color: '#f5c778', fontSize: 14, lineHeight: 21 },
  card: { backgroundColor: UI_COLORS.card, borderRadius: UI_RADII.sm, padding: 14, gap: 10 },
  asked: { color: UI_COLORS.textMuted, fontSize: 13 },
  answer: { color: UI_COLORS.white, fontSize: 15, lineHeight: 24 },
  headingRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  heading: { color: UI_COLORS.white, fontSize: 15, fontWeight: '700' },
  source: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: UI_COLORS.divider, paddingTop: 10, gap: 6 },
  reference: { color: UI_COLORS.tabActive, fontSize: 13, fontWeight: '600' },
  arabic: { color: UI_COLORS.white, fontSize: 19, lineHeight: 36, writingDirection: 'rtl', textAlign: 'center' },
  sourceActions: { flexDirection: 'row', gap: 18 },
  link: { color: UI_COLORS.tabActive, fontSize: 13 },
  small: { color: UI_COLORS.textMuted, fontSize: 12, lineHeight: 18 },
  list: { backgroundColor: UI_COLORS.card, borderRadius: UI_RADII.sm, paddingHorizontal: 14 },
  row: { minHeight: 46, justifyContent: 'center', paddingVertical: 8 },
  rowDivider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: UI_COLORS.divider },
  rowText: { color: UI_COLORS.white, fontSize: 14 },
});
