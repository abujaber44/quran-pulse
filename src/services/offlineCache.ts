import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FileSystem from 'expo-file-system/legacy';

// Quran text, translations and tafsir are kept as files. AsyncStorage on Android
// has a 6 MB limit for everything, which offline reading would fill.
const CACHE_DIR = `${FileSystem.documentDirectory}quran-cache/`;
const LEGACY_PREFIX = '@qp_offline:';

const fileFor = (key: string): string => CACHE_DIR + encodeURIComponent(key);

export async function writeOffline(key: string, value: string): Promise<boolean> {
  try {
    await FileSystem.makeDirectoryAsync(CACHE_DIR, { intermediates: true });
    await FileSystem.writeAsStringAsync(fileFor(key), value);
    return true;
  } catch {
    return false;
  }
}

/** The cached text for a key, moving it out of AsyncStorage if an older version put it there. */
export async function readOffline(key: string): Promise<string | null> {
  try {
    return await FileSystem.readAsStringAsync(fileFor(key));
  } catch {
    // Not saved as a file yet
  }
  try {
    const legacy = await AsyncStorage.getItem(LEGACY_PREFIX + key);
    if (legacy && (await writeOffline(key, legacy))) {
      await AsyncStorage.removeItem(LEGACY_PREFIX + key);
    }
    return legacy;
  } catch {
    return null;
  }
}
