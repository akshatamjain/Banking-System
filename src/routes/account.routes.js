const express = require('express');
const accountController = require('../controllers/account.controller');
const auth = require('../middleware/auth');
const rateLimit = require('../middleware/rate-limit');

const router = express.Router();

router.use(auth);
router.post('/', accountController.createAccount);
router.get('/', accountController.listAccounts);
router.get('/:id/transactions', accountController.getAccountTransactions);
router.get('/:id', accountController.getAccount);
router.post('/:id/deposit', rateLimit, accountController.deposit);
router.post('/:id/withdraw', rateLimit, accountController.withdraw);

module.exports = router;
