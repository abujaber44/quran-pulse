// Prayer times are computed in the device's local timezone, so the schedule
// assertions only mean something against a fixed one.
process.env.TZ = 'America/New_York';

module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  testMatch: ['**/*.test.ts'],
  // api/ imports its own files with .js endings, as Node needs when deployed
  moduleNameMapper: { '^(\\.{1,2}/.*)\\.js$': '$1' },
  modulePathIgnorePatterns: ['<rootDir>/android/', '<rootDir>/ios/'],
};
