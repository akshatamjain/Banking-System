const pool = require('../db/pool');

const checkDatabase = async () => {
  await pool.query('SELECT 1');
};

module.exports = { checkDatabase };
