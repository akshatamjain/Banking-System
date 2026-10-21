const applicationPool = require('../../src/db/pool');

beforeAll(async () => {
  await global.prepareIntegrationDatabase();
});

afterAll(async () => {
  await Promise.all([global.integrationPool.end(), applicationPool.end()]);
});
