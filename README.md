# KUROSAKI Bank API

A stateless REST API for a banking backend built with Express, PostgreSQL, and Clerk authentication.

## Stack

- **Runtime**: Node.js with Express
- **Database**: PostgreSQL with raw parameterized SQL
- **Authentication**: Clerk
- **Testing**: Jest with Supertest (mocked and integration tests)
- **Deployment**: Vercel with Neon PostgreSQL

## Features

- Account management (create, list, view)
- Deposit and withdraw operations
- Money transfers between accounts
- Transaction history with pagination
- Idempotency for safe retries
- Rate limiting
- Ledger integrity (append-only)
- Automated cleanup of stale data

## Setup

### Prerequisites

- Node.js 18+
- PostgreSQL 14+ (or Neon for cloud)
- Clerk account

### Installation

```bash
npm install
```

### Environment Variables

| Variable | Description | Required |
|----------|-------------|----------|
| `PORT` | Server port (default: 3000) | No |
| `DATABASE_URL` | PostgreSQL connection string | Yes |
| `TEST_DATABASE_URL` | Test database connection string | For integration tests |
| `CLERK_PUBLISHABLE_KEY` | Clerk publishable key | Yes |
| `CLERK_SECRET_KEY` | Clerk secret key | Yes |
| `FRONTEND_URL` | Frontend URL for CORS | Yes |
| `CRON_SECRET` | Secret for cleanup cron job | For production |

### Database Setup

```bash
# Create database
psql -U postgres -c "CREATE DATABASE banking_backend;"

# Run migrations
npm run migrate
```

### Running Locally

```bash
# Backend
npm run dev

# Frontend (in separate terminal)
cd frontend && npm run dev
```

## API Endpoints

| Method | Path | Description | Auth |
|--------|------|-------------|------|
| GET | `/health` | Health check | No |
| GET | `/me` | Current user info | Yes |
| POST | `/accounts` | Create account | Yes |
| GET | `/accounts` | List accounts | Yes |
| GET | `/accounts/:id` | Get account details | Yes |
| POST | `/accounts/:id/deposit` | Deposit money | Yes |
| POST | `/accounts/:id/withdraw` | Withdraw money | Yes |
| GET | `/accounts/:id/transactions` | Transaction history | Yes |
| POST | `/transfers` | Transfer money | Yes |
| GET | `/internal/cleanup` | Cleanup stale data | CRON_SECRET |

## Testing

### Mocked Tests (Unit)

```bash
npm test
```

### Integration Tests

```bash
# Set TEST_DATABASE_URL first
TEST_DATABASE_URL=postgresql://user:pass@localhost:5432/banking_test npm run test:integration
```

Integration tests require a real PostgreSQL database and test:
- Deposit/withdraw operations
- Insufficient funds handling
- Concurrent withdrawals
- Transfer rollback
- Idempotent replay
- Ledger UPDATE/DELETE blocking
- Rate limiting (429)
- History pagination
- Balance = ledger sum

## Deployment

### Vercel Deployment

This project uses Vercel Services to deploy both backend and frontend as a single project:

1. **Backend Service**: Internal service with Express API
2. **Frontend Service**: Public Vite app with API proxy
3. **Binding**: Frontend proxies `/api/*` to backend via `BACKEND_URL`

### Environment Variables on Vercel

**Backend:**
- `DATABASE_URL` (Neon pooled connection string)
- `CLERK_PUBLISHABLE_KEY`
- `CLERK_SECRET_KEY`
- `FRONTEND_URL` (auto-set by Vercel)
- `CRON_SECRET`

**Frontend:**
- `VITE_CLERK_PUBLISHABLE_KEY`
- `BACKEND_URL` (auto-injected by binding)

### Deployment Steps

1. Run migrations against Neon directly
2. Deploy backend service
3. Deploy frontend service
4. Vercel auto-sets FRONTEND_URL
5. Vercel auto-injects BACKEND_URL binding
6. Verify at `/health`

### Cron Job

Vercel automatically runs `/internal/cleanup` daily at midnight to:
- Delete idempotency keys older than 24 hours
- Delete idle rate limit buckets older than 1 day

Live demo: https://your-app.vercel.app

![App screenshot](docs/screenshot.png)
