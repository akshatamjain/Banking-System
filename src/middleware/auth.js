const { clerkClient, getAuth } = require('@clerk/express');
const pool = require('../db/pool');
const AppError = require('../utils/app-error');

const createLocalUser = async (clerkUserId) => {
  const clerkUser = await clerkClient.users.getUser(clerkUserId);
  const email = clerkUser.primaryEmailAddress?.emailAddress
    || clerkUser.emailAddresses?.[0]?.emailAddress;

  if (!email) {
    throw new AppError(422, 'CLERK_EMAIL_REQUIRED', 'A Clerk email address is required to create a user.');
  }

  const name = [clerkUser.firstName, clerkUser.lastName].filter(Boolean).join(' ')
    || clerkUser.username
    || email;

  try {
    const result = await pool.query(
      `INSERT INTO users (clerk_user_id, name, email)
       VALUES ($1, $2, $3)
       ON CONFLICT (clerk_user_id) DO UPDATE SET clerk_user_id = EXCLUDED.clerk_user_id
       RETURNING id, name, email, created_at`,
      [clerkUserId, name, email],
    );

    return result.rows[0];
  } catch (err) {
    if (err.code === '23505' && err.constraint === 'users_email_key') {
      throw new AppError(409, 'EMAIL_ALREADY_REGISTERED', 'An account with this email already exists.');
    }
    throw err;
  }
};

const attachUser = async (req) => {
  const { userId: clerkUserId } = getAuth(req);

  if (!clerkUserId) {
    throw new AppError(401, 'UNAUTHENTICATED', 'Authentication is required.');
  }

  const existing = await pool.query(
    'SELECT id, name, email, created_at FROM users WHERE clerk_user_id = $1',
    [clerkUserId],
  );
  const user = existing.rowCount > 0
    ? existing.rows[0]
    : await createLocalUser(clerkUserId);

  req.user = user;
  req.userId = user.id;
};

const auth = (req, res, next) => {
  attachUser(req).then(() => next()).catch(next);
};

module.exports = auth;
