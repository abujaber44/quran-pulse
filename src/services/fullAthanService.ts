// Plays the whole athan inside the app, after its notification is tapped.
import { createAudioPlayer, type AudioPlayer } from 'expo-audio';
import { Platform } from 'react-native';

import { configurePlaybackAudio } from './audioMode';
import { FULL_ATHAN_SOURCE } from './fullAthanSource';

const FULL_ATHAN_SECONDS = 196; // length of athan_v2.mp3

export interface FullAthanState {
  status: 'idle' | 'playing' | 'finished'; // finished: the du'a is still on screen
  prayerName: string;
  at: number; // when the athan notification arrived
}

type Listener = (state: FullAthanState) => void;

let player: AudioPlayer | null = null;
let state: FullAthanState = { status: 'idle', prayerName: '', at: 0 };
const listeners = new Set<Listener>();

function setState(next: FullAthanState): void {
  state = next;
  listeners.forEach((listener) => listener(state));
}

function releasePlayer(): void {
  if (!player) return;
  const current = player;
  player = null;
  current.pause();
  current.remove();
}

export function subscribeFullAthan(listener: Listener): () => void {
  listeners.add(listener);
  listener(state); // a tap that launched the app comes before the UI
  return () => void listeners.delete(listener);
}

/** For the players that are not in AudioContext: pause when the athan starts. */
export function onFullAthanStart(pause: () => void): () => void {
  return subscribeFullAthan(({ status }) => {
    if (status === 'playing') pause();
  });
}

/** Stop, or Done once it has finished. */
export function stopFullAthan(): void {
  releasePlayer();
  if (state.status !== 'idle') setState({ ...state, status: 'idle' });
}

export async function playFullAthan(prayerName: string, at: number): Promise<void> {
  // Android's notification has been sounding the athan since it arrived, so
  // carry on from there. iOS cuts it off at 30 seconds: start over.
  const elapsed = Platform.OS === 'android' ? Math.max(0, (Date.now() - at) / 1000) : 0;
  if (elapsed >= FULL_ATHAN_SECONDS) {
    releasePlayer();
    setState({ status: 'finished', prayerName, at });
    return;
  }
  await configurePlaybackAudio();
  releasePlayer();
  const next = createAudioPlayer(FULL_ATHAN_SOURCE);
  next.addListener('playbackStatusUpdate', (status) => {
    if (status.didJustFinish && player === next) {
      releasePlayer();
      setState({ ...state, status: 'finished' });
    }
  });
  player = next;
  if (elapsed > 0) void next.seekTo(elapsed);
  next.play();
  setState({ status: 'playing', prayerName, at });
}
