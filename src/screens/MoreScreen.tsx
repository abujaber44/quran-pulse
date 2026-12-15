import React from 'react';
import { ScrollView, StyleSheet } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import GlassBackground from '../components/GlassBackground';
import LinkRows, { type LinkRow } from '../components/LinkRows';
import { useLanguage } from '../i18n';
import { ASK_ENABLED } from '../config/features';

export default function MoreScreen() {
  const navigation = useNavigation<any>();
  const { t } = useLanguage();

  const go = (name: string, label: string, icon: LinkRow['icon']): LinkRow => ({
    key: name,
    icon,
    label,
    onPress: () => navigation.navigate(name),
  });

  return (
    <GlassBackground>
      <ScrollView contentContainerStyle={styles.content}>
        <LinkRows
          rows={[
            go('Athkar', t.athkar, 'radio-button-on-outline'),
            ...(ASK_ENABLED ? [] : [go('QuranMiracles', t.quranMiracles, 'sparkles-outline')]),
          ]}
          style={styles.group}
        />
        <LinkRows
          rows={[
            go('Stats', t.myStats, 'stats-chart-outline'),
            go('Settings', t.settings, 'settings-outline'),
          ]}
        />
      </ScrollView>
    </GlassBackground>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16 },
  group: { marginBottom: 16 },
});
