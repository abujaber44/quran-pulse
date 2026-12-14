const files = new Map<string, string>();
const storage = new Map<string, string>();

jest.mock('expo-file-system/legacy', () => ({
  documentDirectory: 'file:///docs/',
  makeDirectoryAsync: jest.fn(async () => {}),
  writeAsStringAsync: jest.fn(async (path: string, value: string) => {
    files.set(path, value);
  }),
  readAsStringAsync: jest.fn(async (path: string) => {
    const value = files.get(path);
    if (value === undefined) throw new Error('missing');
    return value;
  }),
}));

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async (key: string) => storage.get(key) ?? null),
  removeItem: jest.fn(async (key: string) => {
    storage.delete(key);
  }),
}));

import { readOffline, writeOffline } from './offlineCache';

describe('offlineCache', () => {
  beforeEach(() => {
    files.clear();
    storage.clear();
  });

  it('reads back what it wrote', async () => {
    await writeOffline('verses:1', 'text');
    expect(await readOffline('verses:1')).toBe('text');
  });

  it('moves an entry saved by an older version into a file', async () => {
    storage.set('@qp_offline:verses:2', 'old');
    expect(await readOffline('verses:2')).toBe('old');
    expect(storage.size).toBe(0);
    expect(await readOffline('verses:2')).toBe('old');
  });

  it('returns null for something never saved', async () => {
    expect(await readOffline('juzs')).toBeNull();
  });
});
