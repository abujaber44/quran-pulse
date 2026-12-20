import React from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { UI_COLORS } from '../theme/ui';
import { useLanguage } from '../i18n';
import type { AskProgress } from '../services/aiService';

export type AskProgressState = {
  /** The parts a story was planned in */
  parts: string[] | null;
  found: Extract<AskProgress, { step: 'found' }> | null;
  writing: boolean;
};

export const NO_PROGRESS: AskProgressState = { parts: null, found: null, writing: false };

/** What a question is doing right now, as the server reports it. */
export default function AskProgressSteps({ progress, bare = false }: { progress: AskProgressState; bare?: boolean }) {
  const { t } = useLanguage();
  const { found, writing, parts } = progress;

  // Each book is capped, so a per-book count would nearly always read the same
  const total = found ? found.quran + found.bukhari + found.muslim + found.tafsir : 0;
  const foundText = found
    ? total > 0
      ? (found.tafsir > 0 ? t.askStepPickedTafsir : t.askStepPicked).replace('{n}', String(total))
      : t.askStepFoundNothing
    : '';

  const rows: { text: string; done: boolean; detail?: string }[] = [
    { text: t.askStepUnderstanding, done: !!(found || parts) },
  ];
  if (parts) rows.push({ text: t.askStepOutline.replace('{n}', String(parts.length)), done: !!found, detail: parts.join(' · ') });
  if (found) rows.push({ text: foundText, done: true });
  if (writing) rows.push({ text: t.askStepWriting, done: false });

  return (
    <View style={bare ? styles.bare : styles.box} accessibilityLiveRegion="polite">
      {rows.map((row) => (
        <View key={row.text} style={styles.row}>
          <View style={styles.mark}>
            {row.done ? (
              <Ionicons name="checkmark-circle" size={20} color={UI_COLORS.mint} />
            ) : (
              <ActivityIndicator size="small" color={UI_COLORS.tabActive} />
            )}
          </View>
          <View style={styles.textBox}>
            <Text style={[styles.text, row.done && styles.textDone]}>{row.text}</Text>
            {!!row.detail && <Text style={styles.detail}>{row.detail}</Text>}
          </View>
        </View>
      ))}
      <Text style={styles.hint}>{t.askSearching}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  bare: { gap: 10 },
  box: {
    alignSelf: 'stretch',
    gap: 10,
    paddingVertical: 14,
    paddingHorizontal: 16,
    backgroundColor: UI_COLORS.card,
    borderColor: UI_COLORS.cardBorder,
    borderWidth: 1,
    borderRadius: 18,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  mark: { width: 22, alignItems: 'center' },
  textBox: { flex: 1, gap: 2 },
  text: { color: UI_COLORS.text, fontSize: 15 },
  detail: { color: UI_COLORS.textMuted, fontSize: 12, lineHeight: 17 },
  textDone: { color: UI_COLORS.textSoft },
  hint: { color: UI_COLORS.textMuted, fontSize: 12, marginTop: 2 },
});
