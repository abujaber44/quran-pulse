import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  Switch,
  Linking,
  Platform,
} from 'react-native';
import { useSettings } from '../context/SettingsContext';
import { useThemedAlert } from '../context/ThemedAlertContext';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { ARABIC_FONT_OPTIONS, resolveArabicFontFamily } from '../theme/fonts';
import { TRANSLATION_OPTIONS, TAFSIR_OPTIONS } from '../services/quranApi';
import { UI_COLORS } from '../theme/ui';
import { Ionicons } from '@expo/vector-icons';
import { Card, SectionHeader } from '../components/ui';
import GlassBackground from '../components/GlassBackground';
import { useLanguage } from '../i18n';
import { getReminderSettings, saveReminderSettings, type ReminderSettings } from '../services/dailyReminderService';
import { getKahfReminderSettings, saveKahfReminderSettings, type KahfReminderSettings } from '../services/fridayKahfService';
import {
  getAthanAlarmPermission,
  isAthanAlarmEnabled,
  isAthanAlarmSupported,
  requestAthanAlarmPermission,
  setAthanAlarmEnabled,
} from '../services/athanAlarmService';
import {
  clearLiveCountdowns,
  isLiveCountdownAllowed,
  isLiveCountdownEnabled,
  isLiveCountdownSupported,
  setLiveCountdownEnabled,
} from '../services/liveCountdownService';
import { refreshAthanSchedule } from '../services/athanScheduler';
import { hasAiConsent, requestAiConsent, setAiConsent, subscribeAiConsent, PRIVACY_POLICY_URL } from '../services/aiConsent';
import Chevron from '../components/Chevron';

const FONT_MIN = 24;
const FONT_MAX = 48;
const FONT_STEP = 2;

const PAUSE_MIN = 3;
const PAUSE_MAX = 8;
const PAUSE_STEP = 1;

export default function SettingsScreen({ navigation }: any) {
  const insets = useSafeAreaInsets();
  const { settings, updateSetting } = useSettings();
  const { showAlert } = useThemedAlert();
  const { lang, t, setLanguage } = useLanguage();
  const isDark = settings.isDarkMode;
  const { arabicFontSize, memorizationPause, arabicFontFamily } = settings;

  const [reminder, setReminder] = useState<ReminderSettings>({ enabled: false, hour: 20, minute: 0 });
  const [kahfReminder, setKahfReminder] = useState<KahfReminderSettings>({ enabled: true, hour: 9, minute: 0 });

  const [aiAllowed, setAiAllowed] = useState(false);
  useEffect(() => {
    hasAiConsent().then(setAiAllowed);
    return subscribeAiConsent(setAiAllowed);
  }, []);

  // Turning it on shows the same disclosure as everywhere else
  const toggleAi = (enabled: boolean) => {
    void (enabled ? requestAiConsent(lang) : setAiConsent(false));
  };

  const countdownSupported = isLiveCountdownSupported();
  const [liveCountdown, setLiveCountdown] = useState(Platform.OS === 'android');
  useEffect(() => {
    isLiveCountdownEnabled().then(setLiveCountdown);
  }, []);
  const toggleLiveCountdown = async (enabled: boolean) => {
    setLiveCountdown(enabled);
    await setLiveCountdownEnabled(enabled);
    if (!enabled) await clearLiveCountdowns(true);
    await refreshAthanSchedule();
  };

  const alarmSupported = isAthanAlarmSupported();
  const [athanAlarm, setAthanAlarm] = useState(false);
  useEffect(() => {
    isAthanAlarmEnabled().then(setAthanAlarm);
  }, []);

  const toggleAthanAlarm = async (enabled: boolean) => {
    try {
      if (enabled && (await requestAthanAlarmPermission()) !== 'authorized') {
        showAlert({
          title: t.athanAlarm,
          message: t.athanAlarmDenied,
          variant: 'info',
          buttons: [
            { text: t.openAppSettings, onPress: openAppSettings },
            { text: t.cancel, role: 'cancel' },
          ],
        });
        return;
      }
      setAthanAlarm(enabled);
      await setAthanAlarmEnabled(enabled);
      await refreshAthanSchedule();
    } catch (error) {
      console.warn('Failed to change the athan alarm setting:', error);
      showAlert({ title: t.athanAlarm, message: t.athanAlarmDenied, variant: 'info' });
    }
  };

  useEffect(() => {
    getReminderSettings().then(setReminder);
    getKahfReminderSettings().then(setKahfReminder);
  }, []);

  const toggleKahfReminder = async (enabled: boolean) => {
    const updated = { ...kahfReminder, enabled };
    setKahfReminder(updated);
    await saveKahfReminderSettings(updated, lang);
  };

  const adjustKahfHour = async (delta: number) => {
    const newHour = (kahfReminder.hour + delta + 24) % 24;
    const updated = { ...kahfReminder, hour: newHour };
    setKahfReminder(updated);
    if (updated.enabled) await saveKahfReminderSettings(updated, lang);
  };

  const toggleReminder = async (enabled: boolean) => {
    const updated = { ...reminder, enabled };
    setReminder(updated);
    await saveReminderSettings(updated, lang);
  };

  const adjustReminderHour = async (delta: number) => {
    const newHour = (reminder.hour + delta + 24) % 24;
    const updated = { ...reminder, hour: newHour };
    setReminder(updated);
    if (updated.enabled) await saveReminderSettings(updated, lang);
  };

  const formatTime = (h: number, m: number) =>
    `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  const resolvedArabicFontFamily = resolveArabicFontFamily(arabicFontFamily);

  const resetFontSize = () => {
    void updateSetting('arabicFontSize', FONT_MIN);
  };

  const resetArabicFontFamily = () => {
    void updateSetting('arabicFontFamily', ARABIC_FONT_OPTIONS[0].id);
  };

  const openAppSettings = () => {
    Linking.openSettings().catch(() => {
      showAlert({
        title: t.unavailable,
        message: t.cannotOpenAppSettings,
        variant: 'info',
      });
    });
  };

  const adjustArabicFontSize = (delta: number) => {
    const next = Math.max(FONT_MIN, Math.min(FONT_MAX, arabicFontSize + delta));
    void updateSetting('arabicFontSize', next);
  };

  const adjustMemorizationPause = (delta: number) => {
    const next = Math.max(PAUSE_MIN, Math.min(PAUSE_MAX, memorizationPause + delta));
    void updateSetting('memorizationPause', next);
  };

  const stepper = (
    value: string,
    onLess: () => void,
    onMore: () => void,
    lessDisabled = false,
    moreDisabled = false,
  ) => (
    <View style={styles.stepper}>
      <TouchableOpacity style={[styles.stepButton, lessDisabled && styles.disabled]} onPress={onLess} disabled={lessDisabled} hitSlop={6}>
        <Ionicons name="remove" size={18} color={UI_COLORS.mint} />
      </TouchableOpacity>
      <Text style={styles.stepValue}>{value}</Text>
      <TouchableOpacity style={[styles.stepButton, moreDisabled && styles.disabled]} onPress={onMore} disabled={moreDisabled} hitSlop={6}>
        <Ionicons name="add" size={18} color={UI_COLORS.mint} />
      </TouchableOpacity>
    </View>
  );

  const chips = <T extends string | number>(options: Array<{ value: T; label: string }>, selected: T, onSelect: (value: T) => void) => (
    <View style={styles.chips}>
      {options.map((option) => {
        const active = option.value === selected;
        return (
          <TouchableOpacity
            key={option.value}
            style={[styles.chip, active && styles.chipActive]}
            onPress={() => onSelect(option.value)}
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
          >
            <Text style={[styles.chipText, active && styles.chipTextActive]}>{option.label}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );

  const toggle = (label: string, detail: string, value: boolean, onChange: (next: boolean) => void) => (
    <View style={styles.toggleRow}>
      <View style={styles.rowText}>
        <Text style={styles.rowLabel}>{label}</Text>
        <Text style={styles.rowDetail}>{detail}</Text>
      </View>
      <Switch value={value} onValueChange={onChange} trackColor={{ false: '#5b7480', true: UI_COLORS.primary }} thumbColor="#fff" />
    </View>
  );

  return (
    <GlassBackground isDark={isDark}>
    <SafeAreaView style={styles.container} edges={['left', 'right']}>
      <ScrollView contentContainerStyle={[styles.scroll, { paddingBottom: insets.bottom + 40 }]} showsVerticalScrollIndicator={false}>

        <SectionHeader title={t.language} />
        <View style={styles.segment}>
          {([['en', 'English'], ['ar', 'العربية']] as const).map(([code, label]) => (
            <TouchableOpacity
              key={code}
              style={[styles.segmentButton, lang === code && styles.segmentActive]}
              onPress={() => setLanguage(code)}
            >
              <Text style={[styles.segmentText, lang === code && styles.segmentTextActive]}>{label}</Text>
            </TouchableOpacity>
          ))}
        </View>

        <SectionHeader title={t.readingSection} />
        <Card style={styles.group}>
          <Text
            style={[
              styles.preview,
              resolvedArabicFontFamily ? { fontFamily: resolvedArabicFontFamily } : null,
              { fontSize: arabicFontSize, lineHeight: Math.round(arabicFontSize * 1.8) },
            ]}
            numberOfLines={2}
            adjustsFontSizeToFit
            minimumFontScale={0.6}
          >
            بِسْمِ اللَّهِ الرَّحْمٰنِ الرَّحِيمِ
          </Text>

          <View style={[styles.block, styles.divider]}>
            <Text style={styles.rowLabel}>{t.arabicFontStyle}</Text>
            {chips(
              ARABIC_FONT_OPTIONS.map((o) => ({ value: o.id, label: lang === 'ar' ? o.labelAr : o.label })),
              arabicFontFamily,
              (id) => void updateSetting('arabicFontFamily', id),
            )}
          </View>

          <View style={[styles.inlineRow, styles.divider]}>
            <Text style={[styles.rowLabel, styles.rowText]}>{t.arabicFontSizeTitle}</Text>
            {stepper(
              String(arabicFontSize),
              () => adjustArabicFontSize(-FONT_STEP),
              () => adjustArabicFontSize(FONT_STEP),
              arabicFontSize <= FONT_MIN,
              arabicFontSize >= FONT_MAX,
            )}
          </View>

          <View style={[styles.block, styles.divider]}>
            <Text style={styles.rowLabel}>{t.translationSetting}</Text>
            <Text style={styles.rowDetail}>{t.translationSettingDesc}</Text>
            {chips(
              TRANSLATION_OPTIONS.map((o) => ({ value: o.id, label: lang === 'ar' ? o.labelAr : o.label })),
              settings.translationId,
              (id) => void updateSetting('translationId', id),
            )}
          </View>

          <View style={[styles.block, styles.divider]}>
            <Text style={styles.rowLabel}>{t.tafsirSetting}</Text>
            <Text style={styles.rowDetail}>{t.tafsirSettingDesc}</Text>
            {chips(
              TAFSIR_OPTIONS.map((o) => ({ value: o.slug, label: lang === 'ar' ? o.labelAr : o.label })),
              settings.tafsirSlug,
              (slug) => void updateSetting('tafsirSlug', slug),
            )}
          </View>

          <View style={[styles.inlineRow, styles.divider]}>
            <View style={styles.rowText}>
              <Text style={styles.rowLabel}>{t.memorizePauseTitle}</Text>
              <Text style={styles.rowDetail}>
                {t.memorizePauseRange.replace('{min}', String(PAUSE_MIN)).replace('{max}', String(PAUSE_MAX))}
              </Text>
            </View>
            {stepper(
              lang === 'ar' ? `${memorizationPause} ث` : `${memorizationPause}s`,
              () => adjustMemorizationPause(-PAUSE_STEP),
              () => adjustMemorizationPause(PAUSE_STEP),
              memorizationPause <= PAUSE_MIN,
              memorizationPause >= PAUSE_MAX,
            )}
          </View>
        </Card>

        <SectionHeader title={t.remindersSection} />
        <Card style={styles.group}>
          {/* Athan as alarm: iOS 26.1+ only */}
          {alarmSupported && (
            <View style={styles.block}>
              {toggle(t.athanAlarm, t.athanAlarmDesc, athanAlarm, toggleAthanAlarm)}
              {athanAlarm && getAthanAlarmPermission() !== 'authorized' && (
                <Text style={styles.warning}>{t.athanAlarmDenied}</Text>
              )}
            </View>
          )}

          {/* Lock Screen countdown: iOS 26+ and Android 16+ only */}
          {countdownSupported && (
            <View style={[styles.block, alarmSupported && styles.divider]}>
              {toggle(t.liveCountdown, Platform.OS === 'ios' ? t.liveCountdownDescIos : t.liveCountdownDesc, liveCountdown, toggleLiveCountdown)}
              {liveCountdown && !isLiveCountdownAllowed() && (
                <Text style={styles.warning}>{Platform.OS === 'android' ? t.liveCountdownBlockedAndroid : t.liveCountdownBlocked}</Text>
              )}
            </View>
          )}

          <View style={[styles.block, (alarmSupported || countdownSupported) && styles.divider]}>
            {toggle(t.dailyReminder, t.dailyReminderDesc, reminder.enabled, toggleReminder)}
            {reminder.enabled &&
              stepper(formatTime(reminder.hour, reminder.minute), () => adjustReminderHour(-1), () => adjustReminderHour(1))}
          </View>

          <View style={[styles.block, styles.divider]}>
            {toggle(t.kahfReminder, t.kahfReminderDesc, kahfReminder.enabled, toggleKahfReminder)}
            {kahfReminder.enabled &&
              stepper(formatTime(kahfReminder.hour, kahfReminder.minute), () => adjustKahfHour(-1), () => adjustKahfHour(1))}
          </View>
        </Card>

        <SectionHeader title={t.privacyAndAi} />
        <Card style={styles.group}>
          <View style={styles.block}>{toggle(t.aiFeatures, t.aiFeaturesDesc, aiAllowed, toggleAi)}</View>
          <TouchableOpacity
            style={[styles.inlineRow, styles.divider]}
            onPress={() => {
              Linking.openURL(PRIVACY_POLICY_URL).catch(() => {});
            }}
          >
            <Text style={[styles.rowLabel, styles.rowText]}>{t.privacyPolicy}</Text>
            <Chevron size={16} color={UI_COLORS.textLight} />
          </TouchableOpacity>
        </Card>

        <SectionHeader title={t.quickActions} />
        <Card style={styles.group}>
          <TouchableOpacity style={styles.inlineRow} onPress={resetFontSize}>
            <Text style={[styles.rowLabel, styles.rowText]}>{t.resetFontSize}</Text>
            <Ionicons name="refresh" size={17} color={UI_COLORS.textMuted} />
          </TouchableOpacity>
          <TouchableOpacity style={[styles.inlineRow, styles.divider]} onPress={resetArabicFontFamily}>
            <Text style={[styles.rowLabel, styles.rowText]}>{t.resetArabicFont}</Text>
            <Ionicons name="refresh" size={17} color={UI_COLORS.textMuted} />
          </TouchableOpacity>
          <TouchableOpacity style={[styles.inlineRow, styles.divider]} onPress={openAppSettings}>
            <Text style={[styles.rowLabel, styles.rowText]}>{t.openAppSettings}</Text>
            <Chevron size={16} color={UI_COLORS.textLight} />
          </TouchableOpacity>
        </Card>

        <Text style={styles.tip}>{t.athanTip}</Text>
        {/* Long-press this tip to reach the hidden diagnostics screens */}
        <TouchableOpacity
          activeOpacity={1}
          delayLongPress={1500}
          onLongPress={() =>
            showAlert({
              title: 'Diagnostics',
              message: 'Hidden developer tools',
              variant: 'info',
              buttons: [
                { text: t.athanDiagnostics, onPress: () => navigation?.navigate?.('AthanDiagnostics') },
                { text: 'Audio Diagnostics', onPress: () => navigation?.navigate?.('AudioDiagnostics') },
                { text: t.cancel, role: 'cancel' },
              ],
            })
          }
        >
          <Text style={styles.tip}>{t.restartTip}</Text>
        </TouchableOpacity>
      </ScrollView>
    </SafeAreaView>
    </GlassBackground>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  scroll: { paddingHorizontal: 16, paddingBottom: 40 },
  segment: { flexDirection: 'row', backgroundColor: 'rgba(0,0,0,0.22)', borderRadius: 14, padding: 4 },
  segmentButton: { flex: 1, minHeight: 38, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  segmentActive: { backgroundColor: UI_COLORS.primary },
  segmentText: { fontSize: 14, fontWeight: '700', color: UI_COLORS.textMuted },
  segmentTextActive: { color: UI_COLORS.white },
  group: { paddingVertical: 2, paddingHorizontal: 14 },
  block: { paddingVertical: 12 },
  inlineRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 54, paddingVertical: 8 },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: UI_COLORS.divider },
  toggleRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  rowText: { flex: 1 },
  rowLabel: { fontSize: 15, fontWeight: '700', color: UI_COLORS.white },
  rowDetail: { fontSize: 12, lineHeight: 17, color: UI_COLORS.textMuted, marginTop: 2 },
  warning: { fontSize: 12, color: UI_COLORS.gold, marginTop: 6 },
  preview: { color: UI_COLORS.white, textAlign: 'center', writingDirection: 'rtl', paddingVertical: 10 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 },
  chip: {
    paddingHorizontal: 14,
    minHeight: 36,
    justifyContent: 'center',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: UI_COLORS.cardBorder,
    backgroundColor: 'rgba(0,0,0,0.18)',
  },
  chipActive: { backgroundColor: UI_COLORS.mintSoft, borderColor: UI_COLORS.mintBorder },
  chipText: { fontSize: 13, fontWeight: '600', color: UI_COLORS.textSoft },
  chipTextActive: { color: UI_COLORS.mint, fontWeight: '800' },
  // Minus stays left of plus in both languages
  stepper: { flexDirection: 'row', direction: 'ltr', alignItems: 'center', alignSelf: 'flex-end', gap: 4, marginTop: 4 },
  stepButton: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: UI_COLORS.mintSoft },
  disabled: { opacity: 0.3 },
  stepValue: { minWidth: 52, textAlign: 'center', fontSize: 15, fontWeight: '800', color: UI_COLORS.white, fontVariant: ['tabular-nums'] },
  tip: { fontSize: 12, lineHeight: 18, color: UI_COLORS.textMuted, textAlign: 'center', marginTop: 12 },
});
