import { createAudioPlaylist, type AudioPlaylist, type AudioPlaylistStatus } from 'expo-audio';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';
import { configurePlaybackAudio } from '../services/audioMode';
import { getDownloadedSurahIds, getLocalSurahAudioUri } from '../services/audioDownloadService';
import { getSurahAudioUrl } from '../services/quranApi';
import { logAudioEvent } from '../services/audioDebugService';
import { onFullAthanStart } from '../services/fullAthanService';
import { claimLockScreen } from '../services/lockScreenOwner';

const SURAH_COUNT = 114;
const LOAD_TIMEOUT_MS = 20_000;

interface LockScreenTrack {
  title: string;
  artist: string;
}

/** One source per surah: the downloaded file where there is one, otherwise the stream. */
async function buildSources(reciterId: string): Promise<string[]> {
  const downloaded = await getDownloadedSurahIds(reciterId);
  return Promise.all(
    Array.from({ length: SURAH_COUNT }, async (_, index) => {
      const surahId = index + 1;
      const local = downloaded.has(surahId) ? await getLocalSurahAudioUri(reciterId, surahId) : null;
      return local ?? getSurahAudioUrl(reciterId, surahId);
    }),
  );
}

/**
 * Plays whole surahs as one playlist, so the system moves to the next surah by
 * itself and the lock screen gets next and previous buttons.
 */
export function useSurahPlaylist(onLoadError: () => void) {
  const playlistRef = useRef<{ key: string; playlist: AudioPlaylist } | null>(null);
  const requestRef = useRef(0);
  const loadTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const failedRef = useRef(false);
  const onLoadErrorRef = useRef(onLoadError);
  onLoadErrorRef.current = onLoadError;

  const [surahId, setSurahId] = useState<number | null>(null);
  const [status, setStatus] = useState<AudioPlaylistStatus | null>(null);
  const [isStarting, setIsStarting] = useState(false);

  const release = useCallback(() => {
    clearTimeout(loadTimerRef.current);
    const current = playlistRef.current;
    playlistRef.current = null;
    if (!current) return;
    try {
      current.playlist.pause();
      current.playlist.destroy();
      // destroy() leaves the native player behind with a paused media session,
      // which hides the next one on Android
      if (Platform.OS === 'android') current.playlist.release();
    } catch {
      // Already released.
    }
  }, []);

  const watchLoading = useCallback((playlist: AudioPlaylist) => {
    clearTimeout(loadTimerRef.current);
    failedRef.current = false;
    // A bad source never reports an error, it just stays unloaded
    loadTimerRef.current = setTimeout(() => {
      if (playlistRef.current?.playlist !== playlist || playlist.isLoaded) return;
      failedRef.current = true;
      logAudioEvent('surah', 'load_error', 'load timed out');
      onLoadErrorRef.current();
    }, LOAD_TIMEOUT_MS);
  }, []);

  const createPlaylist = useCallback(
    (sources: string[]) => {
      const playlist = createAudioPlaylist({
        sources: sources.map((uri) => ({ uri })),
        updateInterval: 250,
      });
      playlist.addListener('playlistStatusUpdate', (next) => {
        if (playlistRef.current?.playlist !== playlist) return;
        if (next.isLoaded) clearTimeout(loadTimerRef.current);
        setStatus(next);
      });
      // Fires for the lock screen buttons and when a surah ends
      playlist.addListener('trackChanged', ({ currentIndex }) => {
        if (playlistRef.current?.playlist !== playlist) return;
        logAudioEvent('surah', 'track_changed', `surah=${currentIndex + 1}`);
        setSurahId(currentIndex + 1);
        watchLoading(playlist);
      });
      return playlist;
    },
    [watchLoading],
  );

  const play = useCallback(
    async (reciterId: string, nextSurahId: number) => {
      const request = ++requestRef.current;
      logAudioEvent('surah', 'load_start', `surah=${nextSurahId} reciter=${reciterId}`);
      setSurahId(nextSurahId);
      setStatus(null);
      setIsStarting(true);
      try {
        const sources = await buildSources(reciterId);
        await configurePlaybackAudio();
        if (request !== requestRef.current) return;

        // Rebuilt when the reciter changes or a surah was downloaded or deleted
        const key = sources.join('\n');
        if (playlistRef.current?.key !== key || failedRef.current) {
          release();
          playlistRef.current = { key, playlist: createPlaylist(sources) };
        }
        const { playlist } = playlistRef.current;
        playlist.skipTo(nextSurahId - 1);
        playlist.play();
        watchLoading(playlist);
      } finally {
        if (request === requestRef.current) setIsStarting(false);
      }
    },
    [createPlaylist, release, watchLoading],
  );

  const pause = useCallback(() => playlistRef.current?.playlist.pause(), []);
  const resume = useCallback(() => playlistRef.current?.playlist.play(), []);
  const seekTo = useCallback(async (seconds: number) => {
    await playlistRef.current?.playlist.seekTo(seconds);
  }, []);

  useEffect(() => onFullAthanStart(() => playlistRef.current?.playlist.pause()), []);

  const showOnLockScreen = useCallback((track: LockScreenTrack) => {
    const playlist = playlistRef.current?.playlist;
    if (!playlist) return;
    try {
      const metadata = { ...track, albumTitle: 'Quran Pulse' };
      const isNew = claimLockScreen(playlist);
      if (Platform.OS === 'android' && !isNew) {
        playlist.updateLockScreenMetadata(metadata);
      } else {
        playlist.setActiveForLockScreen(true, metadata, { showNextTrack: true, showPreviousTrack: true });
      }
    } catch (error) {
      console.warn('Lock screen controls unavailable:', error);
    }
  }, []);

  const stop = useCallback(() => {
    requestRef.current += 1;
    release();
    setSurahId(null);
    setStatus(null);
    setIsStarting(false);
  }, [release]);

  useEffect(
    () => () => {
      requestRef.current += 1;
      release();
    },
    [release],
  );

  return {
    surahId,
    status,
    isStarting,
    hasFailed: () => failedRef.current,
    play,
    pause,
    resume,
    seekTo,
    showOnLockScreen,
    stop,
  };
}
