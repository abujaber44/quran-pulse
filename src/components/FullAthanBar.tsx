import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';

import { useAudio, useAudioProgress } from '../context/AudioContext';
import { useLanguage } from '../i18n';
import { stopFullAthan, subscribeFullAthan } from '../services/fullAthanService';
import { UI_COLORS, UI_RADII, UI_SHADOWS } from '../theme/ui';

/** Shown over any screen while the full athan plays. */
export default function FullAthanBar() {
  const { t } = useLanguage();
  const { togglePlayPause } = useAudio();
  const { isPlaying: recitationPlaying } = useAudioProgress();
  const [playing, setPlaying] = useState(false);
  const wasPlaying = useRef(false);

  useEffect(() => subscribeFullAthan(setPlaying), []);

  // Never both at once: the athan pauses a recitation, and a recitation
  // started afterwards ends the athan.
  useEffect(() => {
    const athanStarted = playing && !wasPlaying.current;
    wasPlaying.current = playing;
    if (!playing || !recitationPlaying) return;
    if (athanStarted) void togglePlayPause();
    else stopFullAthan();
  }, [playing, recitationPlaying, togglePlayPause]);

  if (!playing) return null;

  return (
    <View style={styles.bar}>
      <Text style={styles.label}>🕌 {t.fullAthanPlaying}</Text>
      <TouchableOpacity style={styles.button} onPress={stopFullAthan} accessibilityRole="button">
        <Text style={styles.buttonText}>{t.fullAthanStop}</Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    position: 'absolute',
    left: 16,
    right: 16,
    bottom: 40,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 14,
    borderRadius: UI_RADII.lg,
    backgroundColor: '#17384d',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.2)',
    ...UI_SHADOWS.card,
  },
  label: { flex: 1, fontSize: 15, fontWeight: '600', color: UI_COLORS.text },
  button: {
    paddingVertical: 10,
    paddingHorizontal: 22,
    borderRadius: UI_RADII.md,
    backgroundColor: UI_COLORS.primary,
  },
  buttonText: { fontSize: 15, fontWeight: '700', color: UI_COLORS.white },
});
