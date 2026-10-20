process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgresql://test:test@localhost:5432/test';
process.env.CLERK_SECRET_KEY = 'sk_test_unit_test';
process.env.CLERK_PUBLISHABLE_KEY = 'pk_test_unit_test';

jest.mock('@clerk/express', () => ({
  clerkMiddleware: () => (req, res, next) => next(),
  getAuth: jest.fn(),
  clerkClient: {
    users: {
      getUser: jest.fn(),
    },
  },
}));

jest.mock('../src/db/pool', () => ({ query: jest.fn() }));

const request = require('supertest');
const { getAuth, clerkClient } = require('@clerk/express');
const pool = require('../src/db/pool');
const app = require('../src/app');

describe('Clerk authentication and account ownership', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('returns 401 in the standard error format when there is no session', async () => {
    getAuth.mockReturnValue({ userId: null });

    const response = await request(app).get('/me');

    expect(response.status).toBe(401);
    expect(response.body).toEqual({
      error: { code: 'UNAUTHENTICATED', message: 'Authentication is required.' },
    });
    expect(pool.query).not.toHaveBeenCalled();
  });

  it('creates a local user on the first authenticated request', async () => {
    getAuth.mockReturnValue({ userId: 'clerk_user_123' });
    pool.query
      .mockResolvedValueOnce({ rowCount: 0, rows: [] })
      .mockResolvedValueOnce({
        rowCount: 1,
        rows: [{ id: '42', name: 'Test User', email: 'test@example.com', created_at: '2026-01-01T00:00:00.000Z' }],
      });
    clerkClient.users.getUser.mockResolvedValue({
      firstName: 'Test',
      lastName: 'User',
      primaryEmailAddress: { emailAddress: 'test@example.com' },
    });

    const response = await request(app).get('/me');

    expect(response.status).toBe(200);
    expect(response.body.user).toEqual({
      id: '42',
      name: 'Test User',
      email: 'test@example.com',
      created_at: '2026-01-01T00:00:00.000Z',
    });
    expect(clerkClient.users.getUser).toHaveBeenCalledWith('clerk_user_123');
    expect(pool.query).toHaveBeenNthCalledWith(
      2,
      expect.stringContaining('INSERT INTO users (clerk_user_id, name, email)'),
      ['clerk_user_123', 'Test User', 'test@example.com'],
    );
  });

  it('returns 409 when email is already registered', async () => {
    getAuth.mockReturnValue({ userId: 'clerk_user_123' });
    pool.query
      .mockResolvedValueOnce({ rowCount: 0, rows: [] })
      .mockRejectedValueOnce({ code: '23505', constraint: 'users_email_key' });
    clerkClient.users.getUser.mockResolvedValue({
      firstName: 'Test',
      lastName: 'User',
      primaryEmailAddress: { emailAddress: 'existing@example.com' },
    });

    const response = await request(app).get('/me');

    expect(response.status).toBe(409);
    expect(response.body).toEqual({
      error: { code: 'EMAIL_ALREADY_REGISTERED', message: 'An account with this email already exists.' },
    });
  });

  it('returns 404 when a user requests another user’s account', async () => {
    getAuth.mockReturnValue({ userId: 'clerk_user_a' });
    pool.query
      .mockResolvedValueOnce({
        rowCount: 1,
        rows: [{ id: '10', name: 'User A', email: 'a@example.com', created_at: '2026-01-01T00:00:00.000Z' }],
      })
      .mockResolvedValueOnce({ rowCount: 0, rows: [] });

    const response = await request(app).get('/accounts/99');

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('ACCOUNT_NOT_FOUND');
    expect(pool.query).toHaveBeenNthCalledWith(
      2,
      expect.stringContaining('WHERE id = $1 AND user_id = $2'),
      [99, '10'],
    );
  });
});
