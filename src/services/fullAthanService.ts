// Plays the whole athan inside the app, after its notification is tapped.
import { createAudioPlayer, type AudioPlayer } from 'expo-audio';

import { configurePlaybackAudio } from './audioMode';
import { FULL_ATHAN_SOURCE } from './fullAthanSource';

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

/** Stop, or Done once it has finished. */
export function stopFullAthan(): void {
  releasePlayer();
  if (state.status !== 'idle') setState({ ...state, status: 'idle' });
}

export async function playFullAthan(prayerName: string, at: number): Promise<void> {
  if (FULL_ATHAN_SOURCE === null) return;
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
  next.play();
  setState({ status: 'playing', prayerName, at });
}
