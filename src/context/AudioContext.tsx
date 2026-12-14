import React, { createContext, useContext, useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { createAudioPlayer, type AudioPlayer, type AudioStatus } from 'expo-audio';
import { configurePlaybackAudio } from '../services/audioMode';
import { getReciter, saveReciter } from '../services/storage';
import { getGlobalAyahNumber } from '../utils/quranUtils';
import { getLocalAyahAudioUri, cacheAyahAudio } from '../services/audioDownloadService';
import { useSettings } from './SettingsContext';
import { useThemedAlert } from './ThemedAlertContext';
import { logAudioEvent } from '../services/audioDebugService';

interface Reciter {
  id: string;
  name: string;
}

const reciters = [
  { id: 'ar.alafasy', name: 'Mishary Rashid Alafasy' },
  { id: 'ar.husary', name: 'Mahmoud Khalil Al-Husary' },
  { id: 'ar.minshawi', name: 'Muhammad Siddiq Al-Minshawi' },
  { id: 'ar.muhammadayyoub', name: 'Muhammad Ayyoub' },
  { id: 'ar.mahermuaiqly', name: 'Maher Al Muaiqly' },
  { id: 'ar.shaatree', name: 'Abu Bakr Ash-Shatri' },
  { id: 'ar.ahmedajamy', name: 'Ahmed ibn Ali al-Ajamy' },
];

const BASE_URL = 'https://cdn.islamic.network/quran/audio/128';
const LOAD_TIMEOUT_MS = 20_000;

interface AudioContextType {
  currentAyah: { surah: number; ayah: number; global: number } | null;
  selectedReciter: Reciter;
  repeatMode: 'none' | 'single' | 'range';
  repeatRange: { start: number; end: number } | null;
  memorizationMode: boolean;
  playAyah: (surah: number, ayah: number, global: number) => Promise<void>;
  togglePlayPause: () => Promise<void>;
  seekTo: (millis: number) => Promise<void>;
  setReciter: (reciter: Reciter) => Promise<void>;
  setRepeatMode: (mode: 'none' | 'single' | 'range') => void;
  setRepeatRange: (start: number, end: number) => void;
  toggleMemorizationMode: () => void;
  downloadSurah: (surahId: number, totalVerses: number, surahs: any[]) => Promise<void>;
  stopListening: () => Promise<void>; // ← New: exit listening mode
}

interface AudioProgressContextType {
  isPlaying: boolean;
  positionMillis: number;
  durationMillis: number;
}

const AudioContext = createContext<AudioContextType | undefined>(undefined);
const AudioProgressContext = createContext<AudioProgressContextType | undefined>(undefined);

export function AudioProvider({ children }: { children: React.ReactNode }) {
  const [currentAyah, setCurrentAyah] = useState<{ surah: number; ayah: number; global: number } | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [positionMillis, setPositionMillis] = useState(0);
  const [durationMillis, setDurationMillis] = useState(0);
  const [selectedReciter, setSelectedReciter] = useState<Reciter>(reciters[0]);
  const [repeatMode, setRepeatMode] = useState<'none' | 'single' | 'range'>('none');
  const [repeatRange, setRepeatRangeState] = useState<{ start: number; end: number } | null>(null);
  const setRepeatRange = useCallback((start: number, end: number) => setRepeatRangeState({ start, end }), []);
  const [memorizationMode, setMemorizationMode] = useState(false);

  const { settings } = useSettings();
  const { showAlert } = useThemedAlert();

  const toggleMemorizationMode = useCallback(() => setMemorizationMode(prev => !prev), []);

  // One player for the whole app; each ayah replaces its source
  const playerRef = useRef<AudioPlayer | null>(null);
  const trackRef = useRef<{ surah: number; ayah: number } | null>(null);
  // Set until the new source reports from its start, to skip the old one's events
  const awaitingStartRef = useRef(false);
  const finishedRef = useRef(false);
  const playingRef = useRef(false);
  const loadTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const replayTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const repeatModeRef = useRef(repeatMode);
  repeatModeRef.current = repeatMode;
  const memorizationRef = useRef({ on: memorizationMode, pause: settings.memorizationPause });
  memorizationRef.current = { on: memorizationMode, pause: settings.memorizationPause };

  const clearTimers = () => {
    clearTimeout(loadTimerRef.current);
    clearTimeout(replayTimerRef.current);
  };

  const replay = (player: AudioPlayer) => {
    finishedRef.current = false;
    void player.seekTo(0).then(() => player.play());
  };

  const handleStatus = useCallback((status: AudioStatus) => {
    const player = playerRef.current;
    const track = trackRef.current;
    if (!player || !track) return;
    if (awaitingStartRef.current) {
      if (status.currentTime >= 1 || status.didJustFinish) return;
      awaitingStartRef.current = false;
    }
    if (status.isLoaded) clearTimeout(loadTimerRef.current);

    const duration = Math.round((status.duration || 0) * 1000);
    setDurationMillis(duration);
    setPositionMillis(status.didJustFinish ? duration : Math.round((status.currentTime || 0) * 1000));
    setIsPlaying(status.playing);

    const label = `surah=${track.surah} ayah=${track.ayah}`;
    if (status.playing !== playingRef.current) {
      playingRef.current = status.playing;
      logAudioEvent('ayah', status.playing ? 'playing' : 'paused', label);
    }

    if (status.didJustFinish && !finishedRef.current) {
      finishedRef.current = true;
      logAudioEvent('ayah', 'finished', label);
      if (repeatModeRef.current === 'single') {
        replay(player);
      } else if (memorizationRef.current.on) {
        replayTimerRef.current = setTimeout(() => replay(player), memorizationRef.current.pause * 1000);
      }
    }
  }, []);

  const getPlayer = useCallback(() => {
    if (!playerRef.current) {
      playerRef.current = createAudioPlayer(null, { updateInterval: 250 });
      playerRef.current.addListener('playbackStatusUpdate', handleStatus);
    }
    return playerRef.current;
  }, [handleStatus]);

  useEffect(
    () => () => {
      clearTimers();
      playerRef.current?.remove();
      playerRef.current = null;
    },
    [],
  );

  useEffect(() => {
    const loadSavedReciter = async () => {
      try {
        const id = await getReciter();
        const rec = reciters.find(r => r.id === id) || reciters[0];
        setSelectedReciter(rec);
      } catch (e) {
        console.warn('Failed to load saved reciter');
      }
    };
    loadSavedReciter();
  }, []);

  const playAyah = useCallback(async (surah: number, ayah: number, global: number) => {
    clearTimers();
    logAudioEvent('ayah', 'play_start', `surah=${surah} ayah=${ayah} reciter=${selectedReciter.id}`);

    const fail = (message: string) => {
      logAudioEvent('ayah', 'play_error', message);
      showAlert({
        title: 'Audio Error',
        message: 'Could not play the recitation. Please check your internet connection.',
        variant: 'danger',
      });
    };

    try {
      const remoteUri = `${BASE_URL}/${selectedReciter.id}/${global}.mp3`;
      // Play from the local cache when available; otherwise stream and cache
      // in the background so this ayah replays offline next time.
      const localUri = await getLocalAyahAudioUri(selectedReciter.id, global);
      if (!localUri) {
        cacheAyahAudio(selectedReciter.id, global, remoteUri);
      }

      await configurePlaybackAudio();
      const player = getPlayer();
      trackRef.current = { surah, ayah };
      awaitingStartRef.current = true;
      finishedRef.current = false;
      setPositionMillis(0);
      setDurationMillis(0);
      player.replace({ uri: localUri ?? remoteUri });
      player.play();
      player.setActiveForLockScreen(
        true,
        { title: `Surah ${surah} · Ayah ${ayah}`, artist: selectedReciter.name, albumTitle: 'Quran Pulse' },
        { showSeekBackward: true, showSeekForward: true },
      );
      // A bad source never reports an error, it just stays unloaded
      loadTimerRef.current = setTimeout(() => {
        if (!player.isLoaded) fail('load timed out');
      }, LOAD_TIMEOUT_MS);

      setCurrentAyah({ surah, ayah, global });
    } catch (error) {
      console.error('Failed to play ayah:', error);
      fail(error instanceof Error ? error.message : String(error));
    }
  }, [getPlayer, selectedReciter.id, selectedReciter.name, showAlert]);

  const togglePlayPause = useCallback(async () => {
    const player = playerRef.current;
    if (!player || !trackRef.current) return;
    if (player.playing) {
      player.pause();
    } else if (finishedRef.current) {
      replay(player);
    } else {
      player.play();
    }
  }, []);

  const seekTo = useCallback(async (millis: number) => {
    finishedRef.current = false;
    await playerRef.current?.seekTo(millis / 1000);
  }, []);

  const setReciter = useCallback(async (reciter: Reciter) => {
    setSelectedReciter(reciter);
    await saveReciter(reciter.id);
    if (currentAyah) {
      await playAyah(currentAyah.surah, currentAyah.ayah, currentAyah.global);
    }
  }, [currentAyah, playAyah]);

  const downloadSurah = useCallback(async (surahId: number, totalVerses: number, surahs: any[]) => {
    showAlert({
      title: 'Coming Soon',
      message: 'Offline download feature will be added in the next update.',
      variant: 'info',
    });
  }, [showAlert]);

  // New: Stop listening and clear state
  const stopListening = useCallback(async () => {
    logAudioEvent('ayah', 'stop_listening');
    clearTimers();
    trackRef.current = null;
    const player = playerRef.current;
    if (player) {
      player.pause();
      player.setActiveForLockScreen(false);
    }
    setIsPlaying(false);
    setCurrentAyah(null);
    setPositionMillis(0);
    setDurationMillis(0);
  }, []);

  const audioValue = useMemo<AudioContextType>(() => ({
    currentAyah,
    selectedReciter,
    repeatMode,
    repeatRange,
    memorizationMode,
    playAyah,
    togglePlayPause,
    seekTo,
    setReciter,
    setRepeatMode,
    setRepeatRange,
    toggleMemorizationMode,
    downloadSurah,
    stopListening, // ← Exposed to all screens
  }), [
    currentAyah,
    selectedReciter,
    repeatMode,
    repeatRange,
    memorizationMode,
    playAyah,
    togglePlayPause,
    seekTo,
    setReciter,
    setRepeatRange,
    toggleMemorizationMode,
    downloadSurah,
    stopListening,
  ]);

  const audioProgressValue = useMemo<AudioProgressContextType>(() => ({
    isPlaying,
    positionMillis,
    durationMillis,
  }), [isPlaying, positionMillis, durationMillis]);

  return (
    <AudioContext.Provider value={audioValue}>
      <AudioProgressContext.Provider value={audioProgressValue}>
        {children}
      </AudioProgressContext.Provider>
    </AudioContext.Provider>
  );
}

export function useAudio() {
  const context = useContext(AudioContext);
  if (!context) {
    throw new Error('useAudio must be used within an AudioProvider');
  }
  return context;
}

export function useAudioProgress() {
  const context = useContext(AudioProgressContext);
  if (!context) {
    throw new Error('useAudioProgress must be used within an AudioProvider');
  }
  return context;
}
