module.exports = {
  testEnvironment: 'node',
  testMatch: ['**/*.test.js'],
  setupFiles: ['./setup.js'],
  setupFilesAfterEnv: ['./setup-after-env.js'],
  rootDir: __dirname,
};
