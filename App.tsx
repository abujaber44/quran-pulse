import React, { useEffect, useState } from 'react';
import { DarkTheme, NavigationContainer } from '@react-navigation/native';
import { AppState, View } from 'react-native';
import * as Font from 'expo-font';
import * as Notifications from 'expo-notifications';
import AsyncStorage from '@react-native-async-storage/async-storage';

import DirectionRoot from './src/components/DirectionRoot';
import { navigationRef, flushPendingNavigation } from './src/navigation/navigationRef';
import { handleNotificationResponse } from './src/services/notificationDeepLink';
import { refreshAthanSchedule } from './src/services/athanScheduler';

import { AudioProvider } from './src/context/AudioContext';
import { SettingsProvider } from './src/context/SettingsContext';
import { ThemedAlertProvider } from './src/context/ThemedAlertContext';
import { CUSTOM_FONT_ASSETS } from './src/theme/fonts';
import { UI_COLORS } from './src/theme/ui';
import LanguageProvider from './src/i18n/LanguageProvider';

import AppNavigator from './src/navigation/AppNavigator';
import FullAthanScreen from './src/components/FullAthanScreen';
import { ONBOARDING_DONE_KEY } from './src/screens/OnboardingScreen';
import ErrorBoundary from './src/components/ErrorBoundary';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

// Every surface is dark, so nothing white can show while a screen is loading
const AppTheme = {
  ...DarkTheme,
  colors: {
    ...DarkTheme.colors,
    background: UI_COLORS.background,
    card: UI_COLORS.header,
    border: UI_COLORS.divider,
  },
};

function Navigation({ initialRouteName }: { initialRouteName: string }) {
  // The navigator stays left-to-right so the back button and the swipe-back
  // edge are in the same place in both languages. Screen content still
  // mirrors in Arabic through DirectionRoot.
  return (
    <NavigationContainer
      theme={AppTheme}
      direction="ltr"
      ref={navigationRef}
      onReady={flushPendingNavigation}
    >
      <AppNavigator initialRouteName={initialRouteName} />
    </NavigationContainer>
  );
}

export default function App() {
  const [fontsLoaded, setFontsLoaded] = useState(false);
  const [initialRoute, setInitialRoute] = useState<string | null>(null);

  useEffect(() => {
    async function loadFonts() {
      await Font.loadAsync(CUSTOM_FONT_ASSETS);
      setFontsLoaded(true);
    }
    loadFonts();
  }, []);

  useEffect(() => {
    async function resolveInitialRoute() {
      try {
        const done = await AsyncStorage.getItem(ONBOARDING_DONE_KEY);
        if (done) {
          setInitialRoute('Landing');
          return;
        }
        // Existing users (updating from an older version) already have a
        // saved city — don't show them first-launch onboarding.
        const existingCity = await AsyncStorage.getItem('prayer_city');
        if (existingCity) {
          await AsyncStorage.setItem(ONBOARDING_DONE_KEY, '1').catch(() => {});
          setInitialRoute('Landing');
          return;
        }
        setInitialRoute('Onboarding');
      } catch {
        setInitialRoute('Landing');
      }
    }
    resolveInitialRoute();
  }, []);

  // Keep the coming week of athan scheduled, whichever screen is used
  useEffect(() => {
    void refreshAthanSchedule();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void refreshAthanSchedule();
    });
    return () => subscription.remove();
  }, []);

  // Deep-link notification taps to the screen they are about. The listener
  // covers taps while the app is alive; the cold-start check covers taps
  // that launched the app (deduped inside handleNotificationResponse).
  useEffect(() => {
    const subscription = Notifications.addNotificationResponseReceivedListener(
      handleNotificationResponse
    );
    Notifications.getLastNotificationResponseAsync()
      .then((response) => {
        if (response) handleNotificationResponse(response);
      })
      .catch(() => {});
    return () => subscription.remove();
  }, []);

  if (!fontsLoaded || !initialRoute) {
    return <View style={{ flex: 1, backgroundColor: UI_COLORS.background }} />;
  }

  return (
    <ErrorBoundary>
    <LanguageProvider>
    <SettingsProvider>
      <DirectionRoot>
        <ThemedAlertProvider>
          <AudioProvider>
            <Navigation initialRouteName={initialRoute} />
            <FullAthanScreen />
          </AudioProvider>
        </ThemedAlertProvider>
      </DirectionRoot>
    </SettingsProvider>
    </LanguageProvider>
    </ErrorBoundary>
  );
}
