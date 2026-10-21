const { cleanup } = require('../services/cleanup.service');
const AppError = require('../utils/app-error');

const CRON_SECRET = process.env.CRON_SECRET;

const cleanupController = async (req, res, next) => {
  try {
    // Check Authorization header for manual calls
    const authHeader = req.headers.authorization;
    let token = null;

    if (authHeader && authHeader.startsWith('Bearer ')) {
      token = authHeader.substring(7);
    }

    // Check query parameter for Vercel cron jobs
    if (!token && req.query.secret) {
      token = req.query.secret;
    }

    if (!CRON_SECRET) {
      throw new AppError(500, 'CRON_SECRET_NOT_SET', 'CRON_SECRET environment variable is not set');
    }

    if (token !== CRON_SECRET) {
      throw new AppError(401, 'UNAUTHORIZED', 'Invalid authorization token');
    }

    const result = await cleanup();
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
};

module.exports = { cleanupController };
