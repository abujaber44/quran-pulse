import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';

type ExactAlarmNativeModule = {
  canScheduleExactAlarms?: () => Promise<boolean> | boolean;
  openExactAlarmSettings?: () => Promise<boolean> | boolean;
  isIgnoringBatteryOptimizations?: () => Promise<boolean> | boolean;
};

// Lives in modules/exact-alarm (Android only)
const nativeModule = requireOptionalNativeModule<ExactAlarmNativeModule>('ExactAlarmModule');

const toBoolean = (value: unknown): boolean => value === true;

export const canScheduleExactAlarms = async (): Promise<boolean> => {
  if (Platform.OS !== 'android') return true;
  if (!nativeModule?.canScheduleExactAlarms) return false;

  try {
    return toBoolean(await nativeModule.canScheduleExactAlarms());
  } catch {
    return false;
  }
};

export const openExactAlarmSettings = async (): Promise<boolean> => {
  if (Platform.OS !== 'android') return false;
  if (!nativeModule?.openExactAlarmSettings) return false;

  try {
    return toBoolean(await nativeModule.openExactAlarmSettings());
  } catch {
    return false;
  }
};

export const isIgnoringBatteryOptimizations = async (): Promise<boolean> => {
  if (Platform.OS !== 'android') return true;
  if (!nativeModule?.isIgnoringBatteryOptimizations) return false;

  try {
    return toBoolean(await nativeModule.isIgnoringBatteryOptimizations());
  } catch {
    return false;
  }
};
