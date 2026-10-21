const { cleanup } = require('../services/cleanup.service');
const AppError = require('../utils/app-error');

const cleanupController = async (req, res, next) => {
  try {
    const expectedSecret = process.env.CRON_SECRET;
    const authorization = req.get('Authorization');
    const expectedAuthorization = expectedSecret ? `Bearer ${expectedSecret}` : null;

    if (!expectedAuthorization || authorization !== expectedAuthorization) {
      throw new AppError(401, 'UNAUTHORIZED', 'Invalid authorization token');
    }

    const result = await cleanup();
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
};

module.exports = { cleanupController };
