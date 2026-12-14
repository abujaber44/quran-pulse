import { isWithinFullAthanWindow } from './athanNotifications';

describe('isWithinFullAthanWindow', () => {
  const delivered = Date.UTC(2026, 11, 14, 12, 0);
  const minutes = (n: number) => n * 60 * 1000;

  it('plays for a tap soon after the athan', () => {
    expect(isWithinFullAthanWindow(delivered, delivered + minutes(1))).toBe(true);
    expect(isWithinFullAthanWindow(delivered, delivered + minutes(30))).toBe(true);
  });

  it('stays quiet for an old notification', () => {
    expect(isWithinFullAthanWindow(delivered, delivered + minutes(31))).toBe(false);
  });
});
