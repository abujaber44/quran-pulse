import React, { useState } from 'react';
import { Alert, StyleSheet, Text, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { useLanguage } from '../i18n';
import { reportAiContent, type AiFeature } from '../services/aiReportService';

interface Props {
  feature: AiFeature;
  content: string;
  /** Use on dark backgrounds */
  light?: boolean;
}

/** Google Play requires a way to flag AI output without leaving the app. */
export default function ReportAiButton({ feature, content, light }: Props) {
  const { t, lang } = useLanguage();
  const [sent, setSent] = useState<string | null>(null);
  const color = light ? 'rgba(255,255,255,0.55)' : '#6b7280';

  const send = async (reason: 'inaccurate' | 'offensive') => {
    try {
      await reportAiContent({ feature, content, reason, lang });
      setSent(content);
      Alert.alert(t.reportThanks);
    } catch {
      Alert.alert(t.reportFailed);
    }
  };

  const ask = () =>
    Alert.alert(t.reportTitle, t.reportMessage, [
      { text: t.reportInaccurate, onPress: () => void send('inaccurate') },
      { text: t.reportOffensive, onPress: () => void send('offensive') },
      { text: t.cancel, style: 'cancel' },
    ]);

  const done = sent === content;
  return (
    <TouchableOpacity
      style={styles.button}
      onPress={ask}
      disabled={done}
      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
      accessibilityRole="button"
      accessibilityLabel={t.reportTitle}
    >
      <Ionicons name={done ? 'checkmark' : 'flag-outline'} size={13} color={color} />
      <Text style={[styles.text, { color }]}>{done ? t.reportSent : t.report}</Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  button: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 4, marginTop: 8 },
  text: { fontSize: 12 },
});
