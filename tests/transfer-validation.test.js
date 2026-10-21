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

jest.mock('../src/middleware/rate-limit', () => (req, res, next) => next());

jest.mock('../src/db/pool', () => ({ query: jest.fn() }));

const request = require('supertest');
const { getAuth } = require('@clerk/express');
const pool = require('../src/db/pool');
const app = require('../src/app');

describe('Transfer amount validation', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('returns 400 INVALID_TRANSFER_INPUT when amount is a string', async () => {
    getAuth.mockReturnValue({ userId: 'clerk_user_123' });
    pool.query
      .mockResolvedValueOnce({
        rowCount: 1,
        rows: [{ id: '10', name: 'Test User', email: 'test@example.com', created_at: '2026-01-01T00:00:00.000Z' }],
      });

    const response = await request(app)
      .post('/transfers')
      .send({
        fromAccountId: 1,
        toAccountId: 2,
        amount: '100',
      });

    expect(response.status).toBe(400);
    expect(response.body).toEqual({
      error: { code: 'INVALID_TRANSFER_INPUT', message: 'amount must be a positive integer.' },
    });
  });
});
