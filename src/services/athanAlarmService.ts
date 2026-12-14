import { requireOptionalNativeModule } from 'expo';

export type AlarmTestResult = 'scheduled' | 'denied' | 'unsupported';

interface AthanAlarmModule {
  scheduleTest(seconds: number, title: string, sound: string): Promise<AlarmTestResult>;
}

// iOS only; null everywhere else
const nativeModule = requireOptionalNativeModule<AthanAlarmModule>('AthanAlarm');

export async function scheduleAthanAlarmTest(seconds: number, title: string, sound: string): Promise<AlarmTestResult> {
  return nativeModule ? nativeModule.scheduleTest(seconds, title, sound) : 'unsupported';
}
