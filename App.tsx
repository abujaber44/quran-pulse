import React, { useEffect, useState } from 'react';
import {
  NavigationContainer,
  CommonActions,
  NavigationProp,
  ParamListBase,
} from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { AppState, TouchableOpacity, Text, View } from 'react-native';
import * as Font from 'expo-font';
import * as Notifications from 'expo-notifications';
import Constants from 'expo-constants';
import AsyncStorage from '@react-native-async-storage/async-storage';

import { navigationRef, flushPendingNavigation } from './src/navigation/navigationRef';
import { handleNotificationResponse } from './src/services/notificationDeepLink';
import { refreshAthanSchedule } from './src/services/athanScheduler';

import { AudioProvider } from './src/context/AudioContext';
import { SettingsProvider } from './src/context/SettingsContext';
import { ThemedAlertProvider } from './src/context/ThemedAlertContext';
import { CUSTOM_FONT_ASSETS } from './src/theme/fonts';
import { UI_COLORS, UI_RADII } from './src/theme/ui';
import LanguageProvider from './src/i18n/LanguageProvider';

import LandingScreen from './src/screens/LandingScreen';
import MemorizeUnderstandScreen from './src/screens/MemorizeUnderstandScreen';
import SurahScreen from './src/screens/SurahScreen';
import SettingsScreen from './src/screens/SettingsScreen';
import AthkarScreen from './src/screens/AsmaAlHusnaScreen';
import PrayerTimesScreen from './src/screens/PrayerTimesScreen';
import BookmarksScreen from './src/screens/BookmarksScreen';
import QuranPlayerScreen from './src/screens/QuranPlayerScreen';
import CalendarScreen from './src/screens/CalendarScreen';
import FullAthanScreen from './src/components/FullAthanScreen';
import AthanDiagnosticsScreen from './src/screens/AthanDiagnosticsScreen';
import QiblaCompassScreen from './src/screens/QiblaCompassScreen';
import QuranMiraclesScreen from './src/screens/QuranMiraclesScreen';
import MushafReaderScreen from './src/screens/MushafReaderScreen';
import StatsScreen from './src/screens/StatsScreen';
import AudioDiagnosticsScreen from './src/screens/AudioDiagnosticsScreen';
import OnboardingScreen, { ONBOARDING_DONE_KEY } from './src/screens/OnboardingScreen';
import ErrorBoundary from './src/components/ErrorBoundary';

const Stack = createNativeStackNavigator();
const isExpoGo = Constants.appOwnership === 'expo';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

const CustomBackButton = ({ navigation }: { navigation: NavigationProp<ParamListBase> }) => (
  <TouchableOpacity
    style={{
      minWidth: 82,
      height: 36,
      borderRadius: UI_RADII.lg,
      paddingHorizontal: 10,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
    }}
    onPress={() => {
      navigation.dispatch(
        CommonActions.reset({
          index: 0,
          routes: [{ name: 'Landing' }],
        })
      );
    }}
  >
    <View
      style={{
        width: 20,
        height: 20,
        borderRadius: 10,
        backgroundColor: UI_COLORS.accent,
        alignItems: 'center',
        justifyContent: 'center',
        marginRight: 6,
      }}
    >
      <Text style={{ fontSize: 14, color: UI_COLORS.white, fontWeight: '700' }}>←</Text>
    </View>
    <Text style={{ fontSize: 16, color: UI_COLORS.accent, fontWeight: '700' }}>Home</Text>
  </TouchableOpacity>
);

const GoBackButton = ({ navigation }: { navigation: NavigationProp<ParamListBase> }) => (
  <TouchableOpacity
    style={{
      minWidth: 82,
      height: 36,
      borderRadius: UI_RADII.lg,
      paddingHorizontal: 10,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
    }}
    onPress={() => navigation.goBack()}
  >
    <View
      style={{
        width: 20,
        height: 20,
        borderRadius: 10,
        backgroundColor: UI_COLORS.accent,
        alignItems: 'center',
        justifyContent: 'center',
        marginRight: 6,
      }}
    >
      <Text style={{ fontSize: 14, color: UI_COLORS.white, fontWeight: '700' }}>←</Text>
    </View>
    <Text style={{ fontSize: 16, color: UI_COLORS.accent, fontWeight: '700' }}>Back</Text>
  </TouchableOpacity>
);

const getSharedHeaderOptions = (navigation: NavigationProp<ParamListBase>) => ({
  title: '',
  headerShadowVisible: false,
  headerStyle: { backgroundColor: '#17384d' },
  ...(isExpoGo ? {} : { statusBarStyle: 'light' as const }),
  headerBackVisible: false,
  headerTintColor: UI_COLORS.accent,
  headerLeftContainerStyle: { paddingLeft: 8, paddingRight: 0 },
  headerLeft: () => <CustomBackButton navigation={navigation} />,
});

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
    return null; // Loading screen
  }

  return (
    <ErrorBoundary>
    <LanguageProvider>
    <SettingsProvider>
      <ThemedAlertProvider>
        <AudioProvider>
          <NavigationContainer ref={navigationRef} onReady={flushPendingNavigation}>
            <Stack.Navigator
              initialRouteName={initialRoute}
              screenOptions={isExpoGo ? undefined : { statusBarStyle: 'light' as const }}
            >
            <Stack.Screen
              name="Onboarding"
              component={OnboardingScreen}
              options={{
                headerShown: false,
                ...(isExpoGo ? {} : { statusBarStyle: 'light' as const }),
              } as any}
            />
            <Stack.Screen
              name="Landing"
              component={LandingScreen}
              options={{
                headerShown: false,
                ...(isExpoGo ? {} : { statusBarStyle: 'light' as const }),
              } as any}
            />
            <Stack.Screen
              name="MemorizeUnderstand"
              component={MemorizeUnderstandScreen}
              options={({ navigation }) => getSharedHeaderOptions(navigation)}
            />
            <Stack.Screen
              name="Surah"
              component={SurahScreen}
              options={({ navigation }) => ({
                ...getSharedHeaderOptions(navigation),
                headerLeft: () => <GoBackButton navigation={navigation} />,
              })}
            />
            <Stack.Screen
              name="Settings"
              component={SettingsScreen}
              options={({ navigation }) => getSharedHeaderOptions(navigation)}
            />
            <Stack.Screen 
              name="Athkar" 
              component={AthkarScreen} 
              options={({ navigation }) => getSharedHeaderOptions(navigation)}
            />
            <Stack.Screen
              name="PrayerTimes"
              component={PrayerTimesScreen}
              options={({ navigation }) => getSharedHeaderOptions(navigation)}
            />
            <Stack.Screen
              name="AthanDiagnostics"
              component={AthanDiagnosticsScreen}
              options={({ navigation }) => getSharedHeaderOptions(navigation)}
            />
            <Stack.Screen
              name="QiblaCompass"
              component={QiblaCompassScreen}
              options={{
                title: '',
                headerShadowVisible: false,
                headerStyle: { backgroundColor: '#17384d' },
                ...(isExpoGo ? {} : { statusBarStyle: 'light' as const }),
                headerBackVisible: true,
                headerBackTitle: 'Prayer Times',
                headerTintColor: UI_COLORS.accent,
              }}
            />
            <Stack.Screen
              name="Bookmarks"
              component={BookmarksScreen}
              options={({ navigation }) => getSharedHeaderOptions(navigation)}
            />
            <Stack.Screen
              name="QuranPlayer"
              component={QuranPlayerScreen}
              options={({ navigation }) => getSharedHeaderOptions(navigation)}
            />
            <Stack.Screen
              name="Calendar"
              component={CalendarScreen}
              options={({ navigation }) => getSharedHeaderOptions(navigation)}
            />
            <Stack.Screen
              name="QuranMiracles"
              component={QuranMiraclesScreen}
              options={({ navigation }) => getSharedHeaderOptions(navigation)}
            />
            <Stack.Screen
              name="Stats"
              component={StatsScreen}
              options={({ navigation }) => getSharedHeaderOptions(navigation)}
            />
            <Stack.Screen
              name="AudioDiagnostics"
              component={AudioDiagnosticsScreen}
              options={({ navigation }) => getSharedHeaderOptions(navigation)}
            />
            <Stack.Screen
              name="MushafReader"
              component={MushafReaderScreen}
              options={({ navigation }) => ({
                ...getSharedHeaderOptions(navigation),
                headerLeft: () => <GoBackButton navigation={navigation} />,
              })}
            />
            </Stack.Navigator>
          </NavigationContainer>
          <FullAthanScreen />
        </AudioProvider>
      </ThemedAlertProvider>
    </SettingsProvider>
    </LanguageProvider>
    </ErrorBoundary>
  );
}
