const express = require('express');
const cors = require('cors');
const { clerkMiddleware } = require('@clerk/express');
const healthRoutes = require('./routes/health.routes');
const accountRoutes = require('./routes/account.routes');
const transferRoutes = require('./routes/transfer.routes');
const cleanupRoutes = require('./routes/cleanup.routes');
const auth = require('./middleware/auth');
const meController = require('./controllers/me.controller');

const app = express();

app.use(cors({ origin: process.env.FRONTEND_URL || 'http://localhost:5173' }));
app.use(clerkMiddleware());
app.use(express.json());
app.use('/health', healthRoutes);
app.get('/me', auth, meController.getMe);
app.use('/accounts', accountRoutes);
app.use('/transfers', transferRoutes);
app.use('/internal', cleanupRoutes);

app.use((req, res) => {
  res.status(404).json({
    error: {
      code: 'NOT_FOUND',
      message: 'The requested resource was not found.',
    },
  });
});

// Keep this last so errors from routes and JSON parsing use one response shape.
app.use((err, req, res, next) => {
  if (res.headersSent) {
    return next(err);
  }

  const status = err.status || err.statusCode || 500;
  const code = err.name === 'AppError' && err.code
    ? err.code
    : (status >= 500 ? 'INTERNAL_SERVER_ERROR' : 'BAD_REQUEST');

  if (status >= 500) {
    console.error(err);
  }

  return res.status(status).json({
    error: {
      code,
      message: status >= 500 && !err.expose ? 'An unexpected error occurred.' : err.message,
    },
  });
});

module.exports = app;
