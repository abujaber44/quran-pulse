import { setAudioModeAsync } from 'expo-audio';
import { Platform } from 'react-native';

/**
 * The one audio session setup for every recitation player. iOS only shows lock
 * screen controls for a session that does not mix with other apps. Android
 * keeps ducking, so a notification does not stop the recitation.
 */
export function configurePlaybackAudio(): Promise<void> {
  return setAudioModeAsync({
    playsInSilentMode: true,
    shouldPlayInBackground: true,
    interruptionMode: Platform.OS === 'ios' ? 'doNotMix' : 'duckOthers',
    shouldRouteThroughEarpiece: false,
    allowsRecording: false,
  }).catch((error) => {
    console.warn('Audio mode setup failed:', error);
  });
}
