const express = require('express');
const { cleanupController } = require('../controllers/cleanup.controller');

const router = express.Router();

router.get('/cleanup', cleanupController);

module.exports = router;
