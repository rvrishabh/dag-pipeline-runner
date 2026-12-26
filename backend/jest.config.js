module.exports = {
  rootDir: '.',
  testEnvironment: 'node',
  testRegex: '(src|test)/.*\\.spec\\.ts$',
  moduleFileExtensions: ['js', 'json', 'ts'],
  transform: { '^.+\\.ts$': 'ts-jest' },
  globalSetup: './test/helpers/global-setup.ts',
  globalTeardown: './test/helpers/global-teardown.ts',
  maxWorkers: 4,
  testTimeout: 30000,
};
