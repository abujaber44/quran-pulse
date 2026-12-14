import React, { useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  BackHandler,
  Easing,
  Image,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAudio, useAudioProgress } from '../context/AudioContext';
import { useLanguage } from '../i18n';
import { ATHAN_PHOTOS } from '../services/athanPhotos';
import { stopFullAthan, subscribeFullAthan, type FullAthanState } from '../services/fullAthanService';
import { UI_COLORS, UI_RADII } from '../theme/ui';
import { ATHAN_DUA } from '../utils/athanNotifications';

const PHOTO_MS = 9000;
const FADE_MS = 2000;

/** Photos of the great mosques, each slowly zooming and fading into the next. */
function Slideshow() {
  const { width, height } = useWindowDimensions();
  const layers = useRef(
    ATHAN_PHOTOS.map((_, i) => ({ opacity: new Animated.Value(i === 0 ? 1 : 0), scale: new Animated.Value(1) })),
  ).current;
  const [index, setIndex] = useState(0);
  const [reduceMotion, setReduceMotion] = useState(false);

  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then(setReduceMotion).catch(() => {});
    const timer = setInterval(() => setIndex((i) => (i + 1) % ATHAN_PHOTOS.length), PHOTO_MS);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    layers.forEach((layer, i) => {
      Animated.timing(layer.opacity, {
        toValue: i === index ? 1 : 0,
        duration: FADE_MS,
        useNativeDriver: true,
      }).start();
    });
    if (reduceMotion) return;
    const { scale } = layers[index];
    scale.setValue(1);
    Animated.timing(scale, {
      toValue: 1.12,
      duration: PHOTO_MS + FADE_MS,
      easing: Easing.linear,
      useNativeDriver: true,
    }).start();
  }, [index, layers, reduceMotion]);

  return (
    <>
      {ATHAN_PHOTOS.map((photo, i) => {
        // Cover the screen, keeping the subject of the photo in view
        const imageHeight = Math.max(height, width / photo.ratio);
        const imageWidth = imageHeight * photo.ratio;
        const left = Math.min(0, Math.max(width - imageWidth, width / 2 - photo.focusX * imageWidth));
        return (
          <Animated.View
            key={photo.credit}
            style={[StyleSheet.absoluteFill, { opacity: layers[i].opacity, transform: [{ scale: layers[i].scale }] }]}
          >
            <Image
              source={photo.source}
              fadeDuration={0}
              style={{ position: 'absolute', left, width: imageWidth, height: imageHeight }} />
          </Animated.View>
        );
      })}
      <SafeAreaView style={styles.creditBar} pointerEvents="none">
        <Text style={styles.credit}>📷 {ATHAN_PHOTOS[index].credit} / Unsplash</Text>
      </SafeAreaView>
    </>
  );
}

/** Covers the app while the full athan plays, then holds the du'a until Done. */
export default function FullAthanScreen() {
  const { t } = useLanguage();
  const { togglePlayPause } = useAudio();
  const { isPlaying: recitationPlaying } = useAudioProgress();
  const [athan, setAthan] = useState<FullAthanState>({ status: 'idle', prayerName: '', at: 0 });
  const wasPlaying = useRef(false);
  const playing = athan.status === 'playing';

  useEffect(() => subscribeFullAthan(setAthan), []);

  // Never both at once: the athan pauses a recitation, and a recitation
  // started afterwards ends the athan.
  useEffect(() => {
    const athanStarted = playing && !wasPlaying.current;
    wasPlaying.current = playing;
    if (!playing || !recitationPlaying) return;
    if (athanStarted) void togglePlayPause();
    else stopFullAthan();
  }, [playing, recitationPlaying, togglePlayPause]);

  // Android's back button closes the athan, not the screen underneath
  const visible = athan.status !== 'idle';
  useEffect(() => {
    if (!visible) return;
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      stopFullAthan();
      return true;
    });
    return () => back.remove();
  }, [visible]);

  if (!visible) return null;

  const names: Record<string, string> = {
    Fajr: t.fajr,
    Dhuhr: t.dhuhr,
    Asr: t.asr,
    Maghrib: t.maghrib,
    Isha: t.isha,
  };
  const time = new Date(athan.at);
  const clock = `${String(time.getHours()).padStart(2, '0')}:${String(time.getMinutes()).padStart(2, '0')}`;

  return (
    <View style={styles.screen} accessibilityViewIsModal>
      <Slideshow />
      <LinearGradient
        colors={['rgba(0,0,0,0.65)', 'rgba(0,0,0,0.05)', 'rgba(0,0,0,0.15)', 'rgba(0,0,0,0.85)']}
        locations={[0, 0.3, 0.55, 1]}
        style={StyleSheet.absoluteFill}
        pointerEvents="none"
      />
      <SafeAreaView style={styles.content}>
        <View style={styles.header}>
          <Text style={styles.prayer}>{names[athan.prayerName] ?? athan.prayerName}</Text>
          <Text style={styles.time}>{clock}</Text>
        </View>

        <View style={styles.footer}>
          {athan.status === 'finished' ? (
            <View style={styles.duaBox}>
              <Text style={styles.duaTitle}>{t.athanDuaTitle}</Text>
              <Text style={styles.dua}>{ATHAN_DUA}</Text>
            </View>
          ) : (
            <Text style={styles.status}>{t.fullAthanPlaying}</Text>
          )}
          <TouchableOpacity style={styles.button} onPress={stopFullAthan} accessibilityRole="button">
            <Text style={styles.buttonText}>{athan.status === 'finished' ? t.fullAthanDone : t.fullAthanStop}</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: '#000', overflow: 'hidden' },
  content: { flex: 1, justifyContent: 'space-between', paddingHorizontal: 24, paddingBottom: 36 },
  header: { alignItems: 'center', marginTop: 24 },
  prayer: { fontSize: 44, fontWeight: '700', color: UI_COLORS.white },
  time: { fontSize: 22, color: 'rgba(255,255,255,0.85)', marginTop: 4 },
  footer: { alignItems: 'center', gap: 18 },
  status: { fontSize: 16, color: 'rgba(255,255,255,0.85)' },
  duaBox: {
    padding: 18,
    borderRadius: UI_RADII.lg,
    backgroundColor: 'rgba(0,0,0,0.55)',
    alignItems: 'center',
  },
  duaTitle: { fontSize: 14, color: 'rgba(255,255,255,0.8)', marginBottom: 10 },
  dua: { fontSize: 21, lineHeight: 38, color: UI_COLORS.white, textAlign: 'center', writingDirection: 'rtl' },
  button: {
    paddingVertical: 14,
    paddingHorizontal: 56,
    borderRadius: 30,
    backgroundColor: UI_COLORS.primary,
  },
  buttonText: { fontSize: 18, fontWeight: '700', color: UI_COLORS.white },
  // Above the footer's gradient, clear of the button and the system bar
  creditBar: { position: 'absolute', left: 0, right: 0, bottom: 0, alignItems: 'center', zIndex: 1 },
  credit: { marginBottom: 14, fontSize: 11, color: 'rgba(255,255,255,0.6)' },
});
