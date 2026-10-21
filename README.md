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

The mocked suite covers Clerk authentication and ownership, cleanup authorization, transfer input validation, money transaction rollback, concurrent withdrawal locking, idempotency behavior, rate-limit responses, and history cursor boundaries.

### Integration Tests

```bash
# Set TEST_DATABASE_URL to a disposable PostgreSQL database whose name contains "test".
# If DATABASE_URL is set, the test URL must not identify the same host/database.
$env:TEST_DATABASE_URL = "postgresql://user:password@localhost:5432/banking_test"
npm run test:integration
```

Integration tests run serially and truncate test tables once before each test file. They require `TEST_DATABASE_URL` and cover account and ledger behavior, 50 concurrent withdrawals, transfer rollback on a database failure, concurrent requests with one idempotency key, the PostgreSQL rate limiter, transfer replay and key reuse, ledger append-only protection, history pagination, and cleanup authorization.

## Deployment

### Vercel Deployment

Deploy this repository as two Vercel projects:

1. **Backend project**: Set the project root to the repository root. It serves the Express API through `api/index.js`.
2. **Frontend project**: Set the project root to `frontend/` and deploy the Vite app separately.
3. Configure the backend's `FRONTEND_URL` with the frontend's deployed origin (scheme and hostname, with no path). Configure the frontend's `VITE_API_URL` with the backend's deployed origin.

Open the frontend project's deployment URL in the browser. The backend project's root URL is the API deployment, so an Express `NOT_FOUND` response at `/` does not indicate a failed build.

### Environment Variables by Vercel Project

**Backend:**
- `DATABASE_URL` — Neon pooled connection string
- `CLERK_PUBLISHABLE_KEY`
- `CLERK_SECRET_KEY`
- `FRONTEND_URL` — manually set to the frontend deployment URL
- `CRON_SECRET`

**Frontend:**
- `VITE_CLERK_PUBLISHABLE_KEY`
- `VITE_API_URL` — backend deployment URL

### Deployment Steps

1. Configure the backend project and its environment variables.
2. Run migrations against Neon.
3. Deploy the backend and copy its deployment origin.
4. Configure the frontend project's `VITE_API_URL` and `VITE_CLERK_PUBLISHABLE_KEY`.
5. Deploy the frontend, then set the backend's `FRONTEND_URL` to the frontend origin and redeploy the backend.
6. Verify the backend at `/health` and confirm the frontend can make authenticated API requests.

### Cron Job

Vercel automatically runs `/internal/cleanup` daily at midnight to:
- Delete idempotency keys older than 24 hours
- Delete idle rate limit buckets older than 1 day

Live demo: https://banking-system-euvd.vercel.app/

![App screenshot]("C:\Users\aksha\OneDrive\Pictures\Screenshots\Screenshot 2026-10-21 164520.png")
