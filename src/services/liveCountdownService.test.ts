const native = {
  isSupported: jest.fn(() => true),
  isAllowed: jest.fn(() => true),
  schedule: jest.fn(async () => {}),
  clear: jest.fn(async () => {}),
  prayerTimes: jest.fn((): number[] => []),
};
const appState = { currentState: 'active' };

jest.mock('expo', () => ({ requireOptionalNativeModule: () => native }));
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: { getItem: jest.fn(async () => 'true'), setItem: jest.fn(async () => {}) },
}));
jest.mock('react-native', () => ({ Platform: { OS: 'ios' }, AppState: appState }));
jest.mock('./refreshLog', () => ({ logRefresh: jest.fn(async () => {}) }));

import { scheduleLiveCountdowns } from './liveCountdownService';

const inHours = (hours: number) => new Date(Date.now() + hours * 3600000);
const prayers = [1, 5, 9, 13, 17, 21].map((h, i) => ({ name: `P${i}`, date: inHours(h) }));

beforeEach(() => {
  jest.clearAllMocks();
  appState.currentState = 'active';
  native.prayerTimes.mockReturnValue([]);
});

describe('scheduleLiveCountdowns', () => {
  it('queues the coming prayers while the app is open', async () => {
    await scheduleLiveCountdowns(prayers);
    expect(native.clear).toHaveBeenCalledWith(false);
    expect(native.schedule).toHaveBeenCalledTimes(6);
  });

  it('leaves the waiting countdowns alone in the background', async () => {
    appState.currentState = 'background';
    native.prayerTimes.mockReturnValue(prayers.slice(0, 5).map((p) => p.date.getTime()));
    const waiting = await scheduleLiveCountdowns(prayers);
    expect(waiting).toBe(5);
    expect(native.clear).not.toHaveBeenCalled();
    expect(native.schedule).not.toHaveBeenCalled();
  });

  it('does not queue them again when they already are the soonest prayers', async () => {
    native.prayerTimes.mockReturnValue(prayers.slice(0, 5).map((p) => p.date.getTime()));
    await scheduleLiveCountdowns(prayers);
    expect(native.clear).not.toHaveBeenCalled();
    expect(native.schedule).not.toHaveBeenCalled();
  });

  it('queues again when the waiting ones are not the soonest prayers', async () => {
    native.prayerTimes.mockReturnValue(prayers.slice(1, 6).map((p) => p.date.getTime()));
    await scheduleLiveCountdowns(prayers);
    expect(native.clear).toHaveBeenCalledWith(false);
    expect(native.schedule).toHaveBeenCalled();
  });
});
