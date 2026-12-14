import AsyncStorage from '@react-native-async-storage/async-storage';
import { Alert } from 'react-native';

import en from '../i18n/en';
import ar from '../i18n/ar';

// Permission to send data to the AI backend (our server -> Anthropic).
// Nothing may be sent before the user has allowed it (App Store 5.1.2).

const CONSENT_KEY = '@qp_ai_consent';
const LANGUAGE_KEY = '@quran_pulse_language'; // written by LanguageProvider

export const PRIVACY_POLICY_URL = 'https://abujaber44.github.io/quran-pulse/privacy/';

/**
 * prompt — the user tapped an AI feature: ask (again, if needed).
 * once   — ask, but not again after a "Not now" in this session (typed search).
 * silent — never ask; used by requests the user did not start.
 */
export type AiConsentMode = 'prompt' | 'once' | 'silent';

export class AiConsentRequiredError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AiConsentRequiredError';
  }
}

/** The "AI is off" message when that is why a request failed, else the fallback. */
export const aiErrorMessage = (error: unknown, fallback: string): string =>
  error instanceof AiConsentRequiredError ? error.message : fallback;

let cached: boolean | null = null;
let pending: Promise<boolean> | null = null;
let declinedThisSession = false;
const listeners = new Set<(granted: boolean) => void>();

export async function hasAiConsent(): Promise<boolean> {
  if (cached !== null) return cached;
  try {
    cached = (await AsyncStorage.getItem(CONSENT_KEY)) === 'granted';
  } catch {
    cached = false;
  }
  return cached;
}

export async function setAiConsent(granted: boolean): Promise<void> {
  cached = granted;
  if (granted) declinedThisSession = false;
  listeners.forEach((listener) => listener(granted));
  try {
    if (granted) await AsyncStorage.setItem(CONSENT_KEY, 'granted');
    else await AsyncStorage.removeItem(CONSENT_KEY);
  } catch {
    // The in-memory value still applies until the app restarts
  }
}

export function subscribeAiConsent(listener: (granted: boolean) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const getStrings = async (lang?: string) => {
  const resolved = lang ?? (await AsyncStorage.getItem(LANGUAGE_KEY).catch(() => null));
  return resolved === 'ar' ? ar : en;
};

/** Show the disclosure and record the answer. Concurrent callers share one dialog. */
export function requestAiConsent(lang?: string): Promise<boolean> {
  if (pending) return pending;

  pending = (async () => {
    const t = await getStrings(lang);
    const allowed = await new Promise<boolean>((resolve) => {
      // A native alert, because it can appear above an already-open modal
      Alert.alert(
        t.aiConsentTitle,
        t.aiConsentMessage,
        [
          { text: t.aiConsentDecline, style: 'cancel', onPress: () => resolve(false) },
          { text: t.aiConsentAllow, onPress: () => resolve(true) },
        ],
        { cancelable: true, onDismiss: () => resolve(false) }
      );
    });
    if (allowed) await setAiConsent(true);
    else declinedThisSession = true;
    return allowed;
  })().finally(() => {
    pending = null;
  });

  return pending;
}

/** Resolves when AI requests are allowed; otherwise throws AiConsentRequiredError. */
export async function requireAiConsent(lang?: string, mode: AiConsentMode = 'prompt'): Promise<void> {
  if (await hasAiConsent()) return;

  const mayAsk = mode === 'prompt' || (mode === 'once' && !declinedThisSession);
  if (mayAsk && (await requestAiConsent(lang))) return;

  const t = await getStrings(lang);
  throw new AiConsentRequiredError(t.aiConsentRequired);
}
