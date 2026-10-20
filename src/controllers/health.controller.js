const { checkDatabase } = require('../services/health.service');

const getHealth = async (req, res, next) => {
  try {
    await checkDatabase();
    return res.status(200).json({ status: 'ok' });
  } catch (err) {
    return next(err);
  }
};

module.exports = { getHealth };
