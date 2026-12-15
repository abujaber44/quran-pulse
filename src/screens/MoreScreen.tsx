import React, { useCallback, useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import GlassBackground from '../components/GlassBackground';
import LinkRows, { type LinkRow } from '../components/LinkRows';
import Chevron from '../components/Chevron';
import { SectionHeader, Tile, TileGrid } from '../components/ui';
import { getReadingStreak } from '../services/readingProgressService';
import { useLanguage } from '../i18n';
import { ASK_ENABLED } from '../config/features';
import { UI_COLORS, UI_RADII } from '../theme/ui';

export default function MoreScreen() {
  const navigation = useNavigation<any>();
  const { t } = useLanguage();
  const [streak, setStreak] = useState(0);

  useFocusEffect(
    useCallback(() => {
      getReadingStreak().then((s) => setStreak(s.currentStreak)).catch(() => {});
    }, [])
  );

  const athkar = (params: { period?: 'morning' | 'evening'; feature?: 'tasbeeh' | 'asma' }) =>
    navigation.navigate('Athkar', { ...params, nonce: Date.now() });
  const go = (name: string, label: string, icon: LinkRow['icon']): LinkRow => ({
    key: name,
    icon,
    label,
    onPress: () => navigation.navigate(name),
  });

  return (
    <GlassBackground>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <TouchableOpacity style={styles.journey} activeOpacity={0.85} onPress={() => navigation.navigate('Stats')}>
          <View style={styles.flame}>
            <Ionicons name="flame" size={28} color={UI_COLORS.gold} />
          </View>
          <View style={styles.journeyText}>
            <Text style={styles.journeyTitle}>{t.myStats}</Text>
            <Text style={styles.journeyDetail}>{streak} {t.dayStreak}</Text>
          </View>
          <Chevron size={18} color={UI_COLORS.textMuted} />
        </TouchableOpacity>

        <SectionHeader title={t.remembrance} />
        <TileGrid>
          <Tile half icon="sunny" tone="gold" title={t.morningAthkar} onPress={() => athkar({ period: 'morning' })} />
          <Tile half icon="moon" tone="gold" title={t.eveningAthkar} onPress={() => athkar({ period: 'evening' })} />
          <Tile half icon="ellipse-outline" title={t.tasbeeh} onPress={() => athkar({ feature: 'tasbeeh' })} />
          <Tile half icon="star" title={t.asmaAlHusna} onPress={() => athkar({ feature: 'asma' })} />
        </TileGrid>

        {ASK_ENABLED ? null : (
          <>
            <SectionHeader title={t.tabQuran} />
            <LinkRows rows={[go('QuranMiracles', t.quranMiracles, 'sparkles-outline')]} />
          </>
        )}

        <SectionHeader title={t.appSection} />
        <LinkRows rows={[go('Settings', t.settings, 'settings-outline')]} />
      </ScrollView>
    </GlassBackground>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, paddingBottom: 32 },
  journey: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    backgroundColor: UI_COLORS.goldSoft,
    borderRadius: UI_RADII.xl,
    borderWidth: 1,
    borderColor: UI_COLORS.goldBorder,
    padding: 16,
  },
  flame: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: 'rgba(0,0,0,0.2)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  journeyText: { flex: 1 },
  journeyTitle: { fontSize: 18, fontWeight: '800', color: UI_COLORS.white },
  journeyDetail: { fontSize: 13, color: UI_COLORS.textSoft, marginTop: 2 },
});
