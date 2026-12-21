import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  type ScrollViewInstance,
  Share,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { HeaderHeightContext } from '@react-navigation/elements';
import { BottomTabBarHeightContext } from '@react-navigation/bottom-tabs';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import ReportAiButton from './ReportAiButton';
import AskProgressSteps, { NO_PROGRESS, type AskProgressState } from './AskProgress';
import { useLanguage } from '../i18n';
import { useSettings } from '../context/SettingsContext';
import { resolveArabicFontFamily } from '../theme/fonts';
import { UI_COLORS } from '../theme/ui';
import { askWithSources, type AskResult, type AskSource } from '../services/aiService';
import { aiErrorMessage } from '../services/aiConsent';
import {
  clearConversations,
  getConversations,
  historyFor,
  newId,
  saveConversation,
  type ChatTurn,
  type Conversation,
} from '../services/askHistory';
import type { Surah } from '../types';

type Props = {
  /** Opening the chat from a verse starts a new conversation about it */
  verseKey?: string;
  nonce?: number;
  surahs: Surah[];
  onOpenVerse: (surahId: number, ayah: number) => void;
};

type Failed = { question: string; message: string };

export default function AskChat({ verseKey: openedWith, nonce, surahs, onOpenVerse }: Props) {
  const { t, lang } = useLanguage();
  const { settings } = useSettings();
  const insets = useSafeAreaInsets();
  // Android: the keyboard covers the navigation bar, so its space must not be kept as padding
  const [keyboardUp, setKeyboardUp] = useState(false);
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const show = Keyboard.addListener('keyboardDidShow', () => setKeyboardUp(true));
    const hide = Keyboard.addListener('keyboardDidHide', () => setKeyboardUp(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  const headerHeight = useContext(HeaderHeightContext) ?? 0;
  // Inside the tab bar the bar itself keeps clear of the screen edge
  const inTabs = useContext(BottomTabBarHeightContext) !== undefined;
  const arabicFont = resolveArabicFontFamily(settings.arabicFontFamily);

  const [chat, setChat] = useState<Conversation | null>(null);
  const [verseKey, setVerseKey] = useState<string | undefined>(openedWith);
  const [input, setInput] = useState('');
  const [pending, setPending] = useState<string | null>(null);
  const [progress, setProgress] = useState<AskProgressState>(NO_PROGRESS);
  const [failed, setFailed] = useState<Failed | null>(null);
  const [past, setPast] = useState<Conversation[]>([]);
  const [showPast, setShowPast] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null);

  const scroller = useRef<ScrollViewInstance>(null);
  const request = useRef<AbortController | null>(null);
  const turns = chat?.turns ?? [];
  const asking = pending !== null;

  useEffect(() => {
    getConversations().then(setPast);
    return () => request.current?.abort();
  }, []);

  const startNewChat = useCallback((about?: string) => {
    request.current?.abort();
    setChat(null);
    setPending(null);
    setFailed(null);
    setProgress(NO_PROGRESS);
    setExpanded(null);
    setShowPast(false);
    setInput('');
    setVerseKey(about);
  }, []);

  // Opened from a verse: a fresh conversation about it
  const firstVisit = useRef(true);
  useEffect(() => {
    if (firstVisit.current) {
      firstVisit.current = false;
      return;
    }
    startNewChat(openedWith);
  }, [openedWith, nonce, startNewChat]);

  // Keep the newest message in view, but leave the reader alone while they expand a source
  const lastTurnY = useRef(0);
  const answeredCount = useRef(0);
  useEffect(() => {
    const timer = setTimeout(() => {
      // A new answer is read from its top; while waiting, follow the newest line
      if (turns.length > answeredCount.current && !asking && !failed) {
        scroller.current?.scrollTo({ y: Math.max(0, lastTurnY.current - 8), animated: true });
      } else {
        scroller.current?.scrollToEnd({ animated: true });
      }
      answeredCount.current = turns.length;
    }, 80);
    return () => clearTimeout(timer);
  }, [turns.length, pending, progress.found, progress.writing, failed, showPast]);

  const send = useCallback(
    async (text: string) => {
      const wanted = text.trim();
      if (!wanted || asking) return;
      Keyboard.dismiss();
      request.current?.abort();
      const controller = new AbortController();
      request.current = controller;
      setInput('');
      setFailed(null);
      setShowPast(false);
      setPending(wanted);
      setProgress(NO_PROGRESS);
      try {
        const result: AskResult = await askWithSources(
          wanted, lang, verseKey, controller.signal,
          (step) => {
            if (controller.signal.aborted) return;
            if (step.step === 'outline') setProgress((p) => ({ ...p, parts: step.parts }));
            else if (step.step === 'found') setProgress((p) => ({ ...p, found: step }));
            else if (step.step === 'writing') setProgress((p) => ({ ...p, writing: true }));
          },
          historyFor(turns),
        );
        const now = Date.now();
        const turn: ChatTurn = { id: newId(), question: wanted, lang, askedAt: now, result };
        const next: Conversation = chat
          ? { ...chat, updatedAt: now, turns: [...chat.turns, turn] }
          : { id: newId(), startedAt: now, updatedAt: now, verseKey, turns: [turn] };
        setChat(next);
        setPast(await saveConversation(next));
      } catch (error) {
        if (!controller.signal.aborted) setFailed({ question: wanted, message: aiErrorMessage(error, t.askFailed) });
      } finally {
        if (!controller.signal.aborted) setPending(null);
      }
    },
    [asking, chat, lang, t.askFailed, turns, verseKey],
  );

  // Stopping puts the question back in the box, so nothing typed is lost
  const stop = () => {
    if (!pending) return;
    request.current?.abort();
    setInput(pending);
    setPending(null);
    setProgress(NO_PROGRESS);
  };

  const surahName = useCallback(
    (id: number) => {
      const surah = surahs.find((s) => Number(s.id) === id);
      return surah ? (lang === 'ar' ? surah.name_arabic : surah.name_simple) : '';
    },
    [surahs, lang],
  );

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

  const share = (turn: ChatTurn) => {
    const sources = turn.result.sources.map((s) => `[${s.n}] ${reference(s)}`).join('\n');
    void Share.share({ message: `${turn.result.answer}${sources ? `\n\n${sources}` : ''}\n\n— Quran Pulse` });
  };

  const lastIndex = turns.length - 1;
  const examples = useMemo(() => [t.askExample1, t.askExample2, t.askExample3], [t]);
  const empty = turns.length === 0 && !asking && !failed;
  const showExamples = !verseKey;
  const canSend = input.trim().length > 0;

  const bubbleFor = (turn: ChatTurn, index: number) => {
    const { result } = turn;
    return (
      <View
        key={turn.id}
        style={styles.turn}
        onLayout={(e) => {
          if (index === lastIndex) lastTurnY.current = e.nativeEvent.layout.y;
        }}
      >
        <View style={styles.userBubble}>
          <Text style={styles.userText} selectable>{turn.question}</Text>
        </View>
        <View style={styles.botBubble}>
          {statusLine(result) && <Text style={styles.status}>{statusLine(result)}</Text>}
          {!!result.answer && <Text style={styles.answer} selectable>{result.answer}</Text>}

          {result.sources.length > 0 && <Text style={styles.heading}>{t.askSources}</Text>}
          {result.sources.map((source) => {
            const key = `${turn.id}:${source.id}`;
            const open = expanded === key;
            return (
              <View key={key} style={styles.source}>
                <Text style={styles.reference}>[{source.n}] {reference(source)}</Text>
                <Text style={[styles.arabic, arabicFont ? { fontFamily: arabicFont } : null]} selectable>
                  {open ? source.text : source.quote}
                </Text>
                <View style={styles.sourceActions}>
                  {source.text !== source.quote && (
                    <TouchableOpacity onPress={() => setExpanded(open ? null : key)} hitSlop={8}>
                      <Text style={styles.link}>{open ? t.askShowLess : t.askShowFull}</Text>
                    </TouchableOpacity>
                  )}
                  {source.sura > 0 && (
                    <TouchableOpacity onPress={() => onOpenVerse(source.sura, source.aya)} hitSlop={8}>
                      <Text style={styles.link}>{t.askOpenVerse}</Text>
                    </TouchableOpacity>
                  )}
                </View>
              </View>
            );
          })}

          <Text style={styles.small}>{t.askDisclaimer}</Text>
          {!!result.answer && (
            <View style={styles.tools}>
              <TouchableOpacity
                style={styles.tool}
                onPress={() => share(turn)}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel={t.askShare}
              >
                <Ionicons name="share-outline" size={16} color={UI_COLORS.textMuted} />
                <Text style={styles.toolText}>{t.askShare}</Text>
              </TouchableOpacity>
              <ReportAiButton feature="ask" content={`${turn.question}\n\n${result.answer}`} light />
            </View>
          )}
        </View>

        {index === lastIndex && !asking && !failed && !!result.followUps?.length && (
          <View style={styles.chips}>
            {result.followUps.map((question) => (
              <TouchableOpacity
                key={question}
                style={styles.chip}
                onPress={() => void send(question)}
                accessibilityRole="button"
              >
                <Text style={styles.chipText}>{question}</Text>
              </TouchableOpacity>
            ))}
          </View>
        )}
      </View>
    );
  };

  return (
    <KeyboardAvoidingView
      style={styles.root}
      // Android draws behind the keyboard too (edge to edge), so it has to lift the bar itself
      behavior="padding"
      keyboardVerticalOffset={headerHeight}
    >
      <View style={styles.bar}>
        <TouchableOpacity
          style={styles.barButton}
          onPress={() => setShowPast((v) => !v)}
          accessibilityRole="button"
        >
          <Ionicons name={showPast ? 'chatbubbles' : 'time-outline'} size={17} color={UI_COLORS.tabActive} />
          <Text style={styles.barText}>{showPast ? t.askBack : t.askPastChats}</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.barButton} onPress={() => startNewChat(undefined)} accessibilityRole="button">
          <Ionicons name="add-circle-outline" size={18} color={UI_COLORS.tabActive} />
          <Text style={styles.barText}>{t.askNewChat}</Text>
        </TouchableOpacity>
      </View>

      <ScrollView
        ref={scroller}
        style={styles.list}
        contentContainerStyle={styles.listContent}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
      >
        {showPast ? (
          past.length === 0 ? (
            <Text style={styles.muted}>{t.askNoChats}</Text>
          ) : (
            <>
              <View style={styles.headingRow}>
                <Text style={styles.heading}>{t.askPastChats}</Text>
                <TouchableOpacity onPress={() => clearConversations().then(() => setPast([]))} hitSlop={8}>
                  <Text style={styles.link}>{t.clearHistory}</Text>
                </TouchableOpacity>
              </View>
              <View style={styles.pastList}>
                {past.map((item, index) => (
                  <TouchableOpacity
                    key={item.id}
                    style={[styles.pastRow, index > 0 && styles.pastDivider]}
                    onPress={() => {
                      request.current?.abort();
                      setPending(null);
                      setFailed(null);
                      setChat(item);
                      setVerseKey(item.verseKey);
                      setExpanded(null);
                      setShowPast(false);
                    }}
                  >
                    <Text style={styles.pastText} numberOfLines={2}>{item.turns[0]?.question}</Text>
                    {item.turns.length > 1 && <Text style={styles.pastCount}>{item.turns.length}</Text>}
                  </TouchableOpacity>
                ))}
              </View>
            </>
          )
        ) : (
          <>
            {empty && (
              <View style={styles.intro}>
                <View style={styles.introIcon}>
                  <Ionicons name="library" size={26} color={UI_COLORS.gold} />
                </View>
                <Text style={styles.introText}>{t.askIntro}</Text>
                {showExamples && (
                <View style={styles.examples}>
                  {examples.map((example) => (
                    <TouchableOpacity
                      key={example}
                      style={styles.example}
                      onPress={() => void send(example)}
                      accessibilityRole="button"
                    >
                      <Text style={styles.exampleText}>{example}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
                )}
              </View>
            )}

            {turns.map(bubbleFor)}

            {pending !== null && (
              <View style={styles.turn}>
                <View style={styles.userBubble}>
                  <Text style={styles.userText}>{pending}</Text>
                </View>
                <View style={styles.botBubble}>
                  <AskProgressSteps progress={progress} bare />
                </View>
              </View>
            )}

            {failed && (
              <View style={styles.turn}>
                <View style={styles.userBubble}>
                  <Text style={styles.userText}>{failed.question}</Text>
                </View>
                <View style={styles.botBubble}>
                  <Text style={styles.error}>{failed.message}</Text>
                  <TouchableOpacity
                    style={styles.retry}
                    onPress={() => void send(failed.question)}
                    accessibilityRole="button"
                  >
                    <Ionicons name="refresh" size={16} color={UI_COLORS.primaryDeep} />
                    <Text style={styles.retryText}>{t.askRetry}</Text>
                  </TouchableOpacity>
                </View>
              </View>
            )}

            {!empty && <Text style={styles.small}>{t.askCredit}</Text>}
          </>
        )}
      </ScrollView>

      {!showPast && (
        <View style={[styles.composer, { paddingBottom: inTabs || keyboardUp ? 10 : insets.bottom + 10 }]}>
          {verseKey && (
            <TouchableOpacity style={styles.verseTag} onPress={() => setVerseKey(undefined)} accessibilityRole="button">
              <Text style={styles.verseTagText}>{t.askAboutVerse} {verseKey}</Text>
              <Ionicons name="close" size={15} color={UI_COLORS.textMuted} />
            </TouchableOpacity>
          )}
          <View style={styles.composerRow}>
            <TextInput
              style={styles.field}
              placeholder={turns.length > 0 ? t.askFollowUp : t.askPlaceholder}
              placeholderTextColor={UI_COLORS.textLight}
              value={input}
              onChangeText={setInput}
              maxLength={600}
              multiline
              editable={!asking}
            />
            <TouchableOpacity
              style={[styles.sendButton, !asking && !canSend && styles.sendDisabled]}
              onPress={() => (asking ? stop() : void send(input))}
              disabled={!asking && !canSend}
              accessibilityRole="button"
              accessibilityLabel={asking ? t.askStop : t.askButton}
            >
              <Ionicons name={asking ? 'stop' : 'arrow-up'} size={20} color={UI_COLORS.primaryDeep} />
            </TouchableOpacity>
          </View>
        </View>
      )}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  bar: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 16, paddingBottom: 6 },
  barButton: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 6 },
  barText: { color: UI_COLORS.tabActive, fontSize: 14, fontWeight: '600' },
  list: { flex: 1 },
  listContent: { padding: 16, paddingTop: 6, gap: 14, flexGrow: 1 },
  turn: { gap: 10 },
  userBubble: {
    alignSelf: 'flex-end',
    maxWidth: '84%',
    backgroundColor: UI_COLORS.primary,
    borderRadius: 20,
    borderBottomEndRadius: 5,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  userText: { color: UI_COLORS.white, fontSize: 15, lineHeight: 22 },
  botBubble: {
    alignSelf: 'flex-start',
    maxWidth: '96%',
    backgroundColor: UI_COLORS.card,
    borderColor: UI_COLORS.cardBorder,
    borderWidth: 1,
    borderRadius: 20,
    borderBottomStartRadius: 5,
    padding: 14,
    gap: 10,
  },
  answer: { color: UI_COLORS.white, fontSize: 15, lineHeight: 24 },
  status: { color: UI_COLORS.gold, fontSize: 14, lineHeight: 21 },
  error: { color: '#ff9d92', fontSize: 14, lineHeight: 21 },
  retry: {
    flexDirection: 'row',
    alignSelf: 'flex-start',
    alignItems: 'center',
    gap: 6,
    backgroundColor: UI_COLORS.mint,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  retryText: { color: UI_COLORS.primaryDeep, fontWeight: '700', fontSize: 14 },
  heading: { color: UI_COLORS.white, fontSize: 15, fontWeight: '700' },
  headingRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  source: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: UI_COLORS.divider, paddingTop: 10, gap: 6 },
  reference: { color: UI_COLORS.tabActive, fontSize: 13, fontWeight: '600' },
  arabic: { color: UI_COLORS.white, fontSize: 19, lineHeight: 36, writingDirection: 'rtl', textAlign: 'center' },
  sourceActions: { flexDirection: 'row', gap: 18 },
  link: { color: UI_COLORS.tabActive, fontSize: 13 },
  small: { color: UI_COLORS.textMuted, fontSize: 12, lineHeight: 18 },
  muted: { color: UI_COLORS.textMuted, fontSize: 14, textAlign: 'center', paddingVertical: 24 },
  tools: { flexDirection: 'row', alignItems: 'center', gap: 18 },
  tool: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  toolText: { color: UI_COLORS.textMuted, fontSize: 13 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingStart: 2 },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: UI_COLORS.mintBorder,
    backgroundColor: UI_COLORS.mintSoft,
    maxWidth: '100%',
  },
  chipText: { color: UI_COLORS.mint, fontSize: 13, fontWeight: '600' },
  intro: {
    alignItems: 'center',
    gap: 10,
    padding: 16,
    borderRadius: 26,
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
  pastList: { backgroundColor: UI_COLORS.card, borderRadius: 14, paddingHorizontal: 14 },
  pastRow: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10 },
  pastDivider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: UI_COLORS.divider },
  pastText: { flex: 1, color: UI_COLORS.white, fontSize: 14 },
  pastCount: {
    color: UI_COLORS.mint,
    backgroundColor: UI_COLORS.mintSoft,
    borderRadius: 10,
    overflow: 'hidden',
    paddingHorizontal: 8,
    paddingVertical: 2,
    fontSize: 12,
    fontWeight: '700',
  },
  composer: {
    paddingHorizontal: 12,
    paddingTop: 8,
    gap: 6,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: UI_COLORS.divider,
    backgroundColor: 'rgba(8,30,34,0.85)',
  },
  verseTag: {
    flexDirection: 'row',
    alignSelf: 'flex-start',
    alignItems: 'center',
    gap: 8,
    backgroundColor: UI_COLORS.card,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  verseTagText: { color: UI_COLORS.white, fontSize: 13 },
  composerRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  field: {
    flex: 1,
    maxHeight: 120,
    minHeight: 44,
    backgroundColor: UI_COLORS.card,
    borderColor: UI_COLORS.divider,
    borderWidth: 1,
    borderRadius: 22,
    color: UI_COLORS.white,
    fontSize: 16,
    paddingHorizontal: 16,
    paddingTop: Platform.OS === 'ios' ? 12 : 10,
    paddingBottom: Platform.OS === 'ios' ? 12 : 10,
  },
  sendButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: UI_COLORS.mint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendDisabled: { opacity: 0.4 },
});
