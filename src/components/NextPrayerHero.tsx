import React, { useCallback, useRef, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { UI_COLORS, UI_RADII } from '../theme/ui';
import { useLanguage } from '../i18n';
import {
  getNextPrayerFromCache,
  prayerInstant,
  PRAYER_NAMES,
  type NextPrayerFromCache,
} from '../services/prayerTimesService';
import NextPrayerCard from './NextPrayerCard';

const formatClock = (date: Date): string =>
  `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;

// The next prayer on Today, read from the cached 7-day schedule (no network).
export default function NextPrayerHero({ onPress }: { onPress: () => void }) {
  const { t, lang } = useLanguage();
  const [next, setNext] = useState<NextPrayerFromCache | null>(null);
  const [hasCache, setHasCache] = useState<boolean | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const nextRef = useRef<NextPrayerFromCache | null>(null);

  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      // Still mounted behind another tab: don't show the time it was left at
      setNow(Date.now());

      const load = async () => {
        const info = await getNextPrayerFromCache();
        if (cancelled) return;
        nextRef.current = info;
        setNext(info);
        setHasCache(info !== null);
      };
      void load();

      let ticks = 0;
      // The countdown ticks by itself; this only moves the bar and changes prayer
      const timer = setInterval(() => {
        ticks += 1;
        const current = nextRef.current;
        const passed = current !== null && current.at.getTime() <= Date.now();
        if (passed || ticks % 15 === 0) setNow(Date.now());
        // With no schedule yet, keep looking: it may still be being written
        if (current ? passed : ticks % 5 === 0) void load();
      }, 1000);

      return () => {
        cancelled = true;
        clearInterval(timer);
      };
    }, [])
  );

  if (hasCache === null) return null;

  if (!next) {
    return (
      <TouchableOpacity style={styles.emptyCard} activeOpacity={0.85} onPress={onPress}>
        <Text style={styles.label}>{t.nextPrayer}</Text>
        <Text style={styles.emptyText}>{t.homeSetCity}</Text>
      </TouchableOpacity>
    );
  }

  let progress = 0;
  if (next.previousAt) {
    const total = next.at.getTime() - next.previousAt.getTime();
    if (total > 0) progress = Math.min(1, Math.max(0, (now - next.previousAt.getTime()) / total));
  }

  const today = next.today;
  const slots = today
    ? PRAYER_NAMES.map((name) => {
        const at = prayerInstant(today, name);
        return { name, time: today.timings[name].slice(0, 5), past: at !== null && at.getTime() <= now };
      })
    : undefined;

  return (
    <NextPrayerCard
      city={next.city}
      hijri={lang === 'ar' ? today?.hijriDateAr : today?.hijriDate}
      gregorian={new Date(now).toLocaleDateString(lang === 'ar' ? 'ar' : 'en-GB', {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
      })}
      next={{ name: next.name, time: formatClock(next.at), at: next.at.getTime() }}
      progress={progress}
      slots={slots}
      onPress={onPress}
    />
  );
}

const styles = StyleSheet.create({
  emptyCard: {
    backgroundColor: 'rgba(31,157,85,0.16)',
    borderWidth: 1,
    borderColor: UI_COLORS.mintBorder,
    borderRadius: UI_RADII.xl,
    padding: 18,
    marginBottom: 14,
    alignItems: 'center',
  },
  label: { fontSize: 12, fontWeight: '600', color: UI_COLORS.textSoft },
  emptyText: { fontSize: 16, fontWeight: '700', color: UI_COLORS.white, marginTop: 6, textAlign: 'center' },
});
