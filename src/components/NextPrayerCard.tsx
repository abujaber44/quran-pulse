import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useLanguage } from '../i18n';
import { UI_COLORS, UI_RADII } from '../theme/ui';
import Countdown from './Countdown';
import type { PrayerName } from '../services/prayerTimesService';

export const PRAYER_ICONS: Record<string, React.ComponentProps<typeof Ionicons>['name']> = {
  Fajr: 'partly-sunny-outline',
  Dhuhr: 'sunny-outline',
  Asr: 'partly-sunny',
  Maghrib: 'cloudy-night-outline',
  Isha: 'moon-outline',
};

export type PrayerSlot = { name: PrayerName; time: string; past: boolean };

type Props = {
  city: string;
  hijri?: string;
  gregorian?: string;
  next: { name: string; time: string; at: number } | null;
  /** 0–1: how far we are between the previous prayer and the next. */
  progress: number;
  slots?: PrayerSlot[];
  offline?: boolean;
  onPress?: () => void;
};

/** The next prayer, shown the same way on Today and on the Prayer tab. */
export default function NextPrayerCard({ city, hijri, gregorian, next, progress, slots, offline, onPress }: Props) {
  const { t } = useLanguage();
  const labels: Record<string, string> = { Fajr: t.fajr, Dhuhr: t.dhuhr, Asr: t.asr, Maghrib: t.maghrib, Isha: t.isha };

  return (
    <TouchableOpacity style={styles.card} activeOpacity={onPress ? 0.85 : 1} onPress={onPress} disabled={!onPress}>
      <View style={styles.topRow}>
        <View style={styles.cityRow}>
          <Ionicons name="location-outline" size={14} color={UI_COLORS.white} />
          <Text style={styles.city}>{city}</Text>
        </View>
        <View style={styles.dates}>
          {hijri ? <Text style={styles.hijri}>{hijri}</Text> : null}
          {gregorian ? <Text style={styles.gregorian}>{gregorian}</Text> : null}
        </View>
      </View>

      <Text style={styles.label}>{t.nextPrayer}</Text>
      {next ? (
        <>
          <View style={styles.nameRow}>
            <Ionicons name={PRAYER_ICONS[next.name] ?? 'time-outline'} size={20} color={UI_COLORS.gold} />
            <Text style={styles.name}>{labels[next.name] ?? next.name}</Text>
            <Text style={styles.time}>{next.time}</Text>
          </View>
          <Countdown until={next.at} style={styles.countdown} />
          <View style={styles.track}>
            <View style={[styles.fill, { width: `${Math.round(progress * 100)}%` }]} />
          </View>
        </>
      ) : (
        <Text style={styles.unavailable}>{t.prayerScheduleUnavailable}</Text>
      )}

      {slots?.length ? (
        <View style={styles.slots}>
          {slots.map((slot) => {
            const isNext = next?.name === slot.name && !slot.past;
            return (
              <View key={slot.name} style={[styles.slot, isNext && styles.slotNext]}>
                <Text style={[styles.slotName, slot.past && styles.slotPast, isNext && styles.slotActive]} numberOfLines={1}>
                  {labels[slot.name]}
                </Text>
                <Text style={[styles.slotTime, slot.past && styles.slotPast, isNext && styles.slotActive]}>{slot.time}</Text>
              </View>
            );
          })}
        </View>
      ) : null}

      {offline ? (
        <View style={styles.offline}>
          <Ionicons name="cloud-offline-outline" size={13} color={UI_COLORS.gold} />
          <Text style={styles.offlineText}>{t.offlineTimesNotice}</Text>
        </View>
      ) : null}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: 'rgba(31,157,85,0.16)',
    borderRadius: UI_RADII.xl,
    borderWidth: 1,
    borderColor: UI_COLORS.mintBorder,
    padding: 16,
    marginBottom: 14,
  },
  topRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  cityRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  city: { fontSize: 14, fontWeight: '700', color: UI_COLORS.white },
  dates: { alignItems: 'flex-end' },
  hijri: { fontSize: 12, fontWeight: '700', color: UI_COLORS.mint },
  gregorian: { fontSize: 11, color: UI_COLORS.textMuted, marginTop: 1 },
  label: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1,
    textTransform: 'uppercase',
    color: UI_COLORS.textMuted,
    textAlign: 'center',
    marginTop: 6,
  },
  nameRow: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 8, marginTop: 4 },
  name: { fontSize: 24, fontWeight: '800', color: UI_COLORS.white },
  time: { fontSize: 16, fontWeight: '700', color: UI_COLORS.textSoft },
  countdown: {
    fontSize: 40,
    fontWeight: '800',
    color: UI_COLORS.mint,
    textAlign: 'center',
    fontVariant: ['tabular-nums'],
    marginTop: 2,
  },
  track: { height: 5, borderRadius: 3, backgroundColor: 'rgba(0,0,0,0.25)', overflow: 'hidden', marginTop: 8 },
  fill: { height: '100%', borderRadius: 3, backgroundColor: UI_COLORS.mint },
  unavailable: { fontSize: 16, color: UI_COLORS.white, textAlign: 'center', marginTop: 8 },
  slots: { flexDirection: 'row', marginTop: 14, gap: 4 },
  slot: { flex: 1, alignItems: 'center', paddingVertical: 7, borderRadius: UI_RADII.sm },
  slotNext: { backgroundColor: UI_COLORS.mintSoft },
  slotName: { fontSize: 11, fontWeight: '600', color: UI_COLORS.textSoft },
  slotTime: { fontSize: 13, fontWeight: '700', color: UI_COLORS.white, marginTop: 2, fontVariant: ['tabular-nums'] },
  slotPast: { color: UI_COLORS.textLight },
  slotActive: { color: UI_COLORS.mint },
  offline: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, marginTop: 10 },
  offlineText: { fontSize: 11, color: UI_COLORS.gold, fontWeight: '600' },
});
