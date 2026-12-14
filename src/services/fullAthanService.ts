// Plays the whole athan inside the app, after its notification is tapped.
import { createAudioPlayer, type AudioPlayer } from 'expo-audio';

import { configurePlaybackAudio } from './audioMode';
import { FULL_ATHAN_SOURCE } from './fullAthanSource';

type Listener = (playing: boolean) => void;

let player: AudioPlayer | null = null;
const listeners = new Set<Listener>();

const notify = () => listeners.forEach((listener) => listener(player !== null));

export function subscribeFullAthan(listener: Listener): () => void {
  listeners.add(listener);
  listener(player !== null); // a tap that launched the app comes before the UI
  return () => void listeners.delete(listener);
}

export function stopFullAthan(): void {
  if (!player) return;
  const current = player;
  player = null;
  current.pause();
  current.remove();
  notify();
}

export async function playFullAthan(): Promise<void> {
  if (FULL_ATHAN_SOURCE === null) return;
  await configurePlaybackAudio();
  stopFullAthan();
  const next = createAudioPlayer(FULL_ATHAN_SOURCE);
  next.addListener('playbackStatusUpdate', (status) => {
    if (status.didJustFinish && player === next) stopFullAthan();
  });
  player = next;
  next.play();
  notify();
}
