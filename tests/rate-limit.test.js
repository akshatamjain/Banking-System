process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgresql://test:test@localhost:5432/test';

jest.mock('../src/db/pool', () => ({ query: jest.fn() }));

const pool = require('../src/db/pool');
const rateLimit = require('../src/middleware/rate-limit');

describe('money operation rate limit', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('returns 429 with Retry-After when the PostgreSQL bucket is empty', async () => {
    pool.query
      .mockResolvedValueOnce({ rowCount: 0, rows: [] })
      .mockResolvedValueOnce({ rowCount: 1, rows: [{ retry_after: 6 }] });

    const req = { userId: 'user-17' };
    const res = {
      set: jest.fn(),
      status: jest.fn().mockReturnThis(),
      json: jest.fn().mockReturnThis(),
    };
    const next = jest.fn();

    await rateLimit(req, res, next);

    expect(pool.query).toHaveBeenNthCalledWith(
      1,
      expect.stringContaining('ON CONFLICT (key) DO UPDATE'),
      ['user-17', 10, 1 / 6],
    );
    expect(res.set).toHaveBeenCalledWith('Retry-After', '6');
    expect(res.status).toHaveBeenCalledWith(429);
    expect(res.json).toHaveBeenCalledWith({
      error: { code: 'RATE_LIMITED', message: 'Too many money operations. Please try again later.' },
    });
    expect(next).not.toHaveBeenCalled();
  });
});
