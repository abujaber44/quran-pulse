import React from 'react';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { Ionicons } from '@expo/vector-icons';
import Constants from 'expo-constants';

import { useLanguage } from '../i18n';
import { UI_COLORS } from '../theme/ui';
import LandingScreen from '../screens/LandingScreen';
import MemorizeUnderstandScreen from '../screens/MemorizeUnderstandScreen';
import PrayerTimesScreen from '../screens/PrayerTimesScreen';
import MoreScreen from '../screens/MoreScreen';
import AskScreen from '../screens/AskScreen';
import { ASK_ENABLED } from '../config/features';
import SurahScreen from '../screens/SurahScreen';
import SettingsScreen from '../screens/SettingsScreen';
import AthkarScreen from '../screens/AsmaAlHusnaScreen';
import BookmarksScreen from '../screens/BookmarksScreen';
import QuranPlayerScreen from '../screens/QuranPlayerScreen';
import CalendarScreen from '../screens/CalendarScreen';
import AthanDiagnosticsScreen from '../screens/AthanDiagnosticsScreen';
import QiblaCompassScreen from '../screens/QiblaCompassScreen';
import QuranMiraclesScreen from '../screens/QuranMiraclesScreen';
import MushafReaderScreen from '../screens/MushafReaderScreen';
import StatsScreen from '../screens/StatsScreen';
import AudioDiagnosticsScreen from '../screens/AudioDiagnosticsScreen';
import OnboardingScreen from '../screens/OnboardingScreen';

const Stack = createNativeStackNavigator();
const Tab = createBottomTabNavigator();

const statusBar = Constants.appOwnership === 'expo' ? {} : { statusBarStyle: 'light' as const };

const headerOptions = {
  headerShadowVisible: false,
  headerStyle: { backgroundColor: UI_COLORS.header },
  headerTitleStyle: { color: UI_COLORS.white },
};

type IconName = React.ComponentProps<typeof Ionicons>['name'];

const tabIcon = (idle: IconName, active: IconName) =>
  function TabIcon({ focused, color, size }: { focused: boolean; color: unknown; size: number }) {
    return <Ionicons name={focused ? active : idle} color={color as string} size={size} />;
  };

// The tab route names differ from every stack route, so a navigate() by name
// is never ambiguous.
function Tabs() {
  const { t } = useLanguage();

  return (
    <Tab.Navigator
      screenOptions={{
        ...headerOptions,
        headerTitleAlign: 'center',
        tabBarStyle: { backgroundColor: UI_COLORS.tabBar, borderTopColor: UI_COLORS.divider },
        tabBarActiveTintColor: UI_COLORS.tabActive,
        tabBarInactiveTintColor: UI_COLORS.tabInactive,
        sceneStyle: { backgroundColor: UI_COLORS.background },
      }}
    >
      <Tab.Screen
        name="TodayTab"
        component={LandingScreen}
        options={{ headerShown: false, tabBarLabel: t.tabToday, tabBarIcon: tabIcon('sunny-outline', 'sunny') }}
      />
      <Tab.Screen
        name="QuranTab"
        component={MemorizeUnderstandScreen}
        options={{ title: t.tabQuran, tabBarIcon: tabIcon('book-outline', 'book') }}
      />
      <Tab.Screen
        name="PrayerTab"
        component={PrayerTimesScreen}
        options={{ title: t.prayerTimes, tabBarLabel: t.tabPrayer, tabBarIcon: tabIcon('time-outline', 'time') }}
      />
      {ASK_ENABLED && (
        <Tab.Screen
          name="AskTab"
          component={AskScreen}
          options={{ title: t.askTitle, tabBarLabel: t.tabAsk, tabBarIcon: tabIcon('sparkles-outline', 'sparkles') }}
        />
      )}
      <Tab.Screen
        name="MoreTab"
        component={MoreScreen}
        options={{ title: t.tabMore, tabBarIcon: tabIcon('grid-outline', 'grid') }}
      />
    </Tab.Navigator>
  );
}

export default function AppNavigator({ initialRouteName }: { initialRouteName: string }) {
  const { t } = useLanguage();

  return (
    <Stack.Navigator
      initialRouteName={initialRouteName}
      screenOptions={{
        ...headerOptions,
        ...statusBar,
        headerTintColor: UI_COLORS.tabActive,
        headerBackButtonDisplayMode: 'minimal',
        contentStyle: { backgroundColor: UI_COLORS.background },
      }}
    >
      <Stack.Screen name="Onboarding" component={OnboardingScreen} options={{ headerShown: false }} />
      <Stack.Screen name="Landing" component={Tabs} options={{ headerShown: false }} />
      <Stack.Screen name="Surah" component={SurahScreen} options={{ title: '' }} />
      <Stack.Screen name="MushafReader" component={MushafReaderScreen} options={{ title: '' }} />
      {/* A question started from a verse opens on top, so "back" returns to it */}
      <Stack.Screen name="Ask" component={AskScreen} options={{ title: t.askTitle }} />
      <Stack.Screen name="QuranPlayer" component={QuranPlayerScreen} options={{ title: t.listenToQuran }} />
      <Stack.Screen name="Bookmarks" component={BookmarksScreen} options={{ title: t.myBookmarks }} />
      <Stack.Screen name="Athkar" component={AthkarScreen} options={{ title: t.athkar }} />
      <Stack.Screen name="Calendar" component={CalendarScreen} options={{ title: t.islamicCalendar }} />
      <Stack.Screen name="QiblaCompass" component={QiblaCompassScreen} options={{ title: t.qiblaCompass }} />
      <Stack.Screen name="QuranMiracles" component={QuranMiraclesScreen} options={{ title: t.quranMiracles }} />
      <Stack.Screen name="Stats" component={StatsScreen} options={{ title: t.myStats }} />
      <Stack.Screen name="Settings" component={SettingsScreen} options={{ title: t.settings }} />
      <Stack.Screen name="AthanDiagnostics" component={AthanDiagnosticsScreen} options={{ title: 'Athan Diagnostics' }} />
      <Stack.Screen name="AudioDiagnostics" component={AudioDiagnosticsScreen} options={{ title: 'Audio Diagnostics' }} />
    </Stack.Navigator>
  );
}
