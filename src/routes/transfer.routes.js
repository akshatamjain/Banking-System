const express = require('express');
const auth = require('../middleware/auth');
const rateLimit = require('../middleware/rate-limit');
const transferController = require('../controllers/transfer.controller');

const router = express.Router();

router.post('/', auth, rateLimit, transferController.createTransfer);

module.exports = router;
