require('dotenv').config();

const missingClerkKeys = ['CLERK_SECRET_KEY', 'CLERK_PUBLISHABLE_KEY', 'FRONTEND_URL']
  .filter((key) => !process.env[key]);

if (missingClerkKeys.length > 0) {
  throw new Error(`Missing required environment variables: ${missingClerkKeys.join(', ')}`);
}

const app = require('./app');
const pool = require('./db/pool');

const port = Number(process.env.PORT) || 3000;

const server = app.listen(port, () => {
  console.log(`Banking API listening on port ${port}`);
});

const shutdown = async (signal) => {
  console.log(`${signal} received; shutting down.`);
  server.close(async () => {
    await pool.end();
    process.exit(0);
  });
};

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
