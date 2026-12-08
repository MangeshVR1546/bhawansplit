# BhawanSplit — IIT-R Hostel Expense Ledger

A full-stack expense-splitting web app built for IIT-Roorkee hostel rooms, mess tables, weekend trips, and club events.

## Tech Stack

- **Frontend:** React 19 + TypeScript + Vite (`frontend/`)
- **Backend:** FastAPI + SQLAlchemy 2 + Alembic + SQLite/PostgreSQL (`backend/`)
- **Auth & Security:** JWT (`PyJWT`), `bcrypt` password hashing, sliding-window rate limiting on auth routes, 6-digit email verification & password-reset codes
- **Money & Math:** Integer paise everywhere (`₹125.50` = `12550` paise) + heap-based greedy debt simplification (`backend/app/settle.py`)

## Run Locally

### 1. Start the Backend (Terminal 1)

```powershell
cd C:\Users\mange\OneDrive\Desktop\bhawan-split\backend
.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --port 8000
```

- API docs (Swagger): http://127.0.0.1:8000/docs
- Health check: http://127.0.0.1:8000/api/health
- On first startup (with `ENABLE_DEMO_MODE=true`), `seed.py` populates 4 IIT-R demo accounts (`aarav@iitr.ac.in`, `diya@iitr.ac.in`, `kabir@iitr.ac.in`, `rohan@iitr.ac.in`, password `hostel123`) and 3 sample groups.

### 2. Start the Frontend (Terminal 2)

```powershell
cd C:\Users\mange\OneDrive\Desktop\bhawan-split\frontend
npm run dev
```

Open http://localhost:5173 in your browser. Vite proxies `/api/*` requests directly to `http://127.0.0.1:8000`.

### 3. Run Database Migrations & Tests

```powershell
cd C:\Users\mange\OneDrive\Desktop\bhawan-split\backend
.\.venv\Scripts\python.exe -m alembic upgrade head
.\.venv\Scripts\python.exe -m pytest -v
```

## Features Built

- **Authentication, Verification & Recovery:** Sign up, Sign in, Forgot/Reset Password, Email Verification codes (dev preview locally, SMTP in production), rate-limited auth endpoints, and 1-click Demo Roommates (`ENABLE_DEMO_MODE=true`).
- **Cross-Group Overview:** Live "Across all groups" net summary + per-friend net balances.
- **Groups & Management:** Create Room/Mess/Trip/Club groups, join by 6-char invite code, add friends by email, remove settled members, leave group, or delete group (with name confirmation).
- **Equal, Exact & Percentage Splits:** Integer paise with deterministic remainder / Hamilton rounding so group balances always sum to `₹0.00`.
- **Ledger, Activity Audit & Undo:** Edit/delete with 7-second Undo, expandable split breakdowns, and a group **Activity** tab tracking adds, edits, deletes, settlements, and member changes.
- **Greedy Settle-Up & UPI Links:** Minimizes raw debts using max/min heaps, plus **Record settlement**, **Pay via UPI** (`upi://pay?...`), and CSV export.

## Deploying Live (Supabase + Render + Vercel)

1. **Database (Supabase):** Create a Postgres project and copy its connection URI (`postgresql+psycopg://...`). Run `alembic upgrade head` against `DATABASE_URL` once.
2. **Backend (Render):** Deploy `backend/` (`uvicorn app.main:app --host 0.0.0.0 --port $PORT`) with:
   - `ENVIRONMENT=production`
   - `DATABASE_URL=<supabase-uri>`
   - `JWT_SECRET=<random-32+-char-secret>`
   - `ENABLE_DEMO_MODE=false`
   - `CORS_ORIGINS=https://your-app.vercel.app`
   - Optional SMTP env vars (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM`) and `REQUIRE_EMAIL_VERIFICATION=true`
3. **Frontend (Vercel):** Deploy `frontend/` (`npm run build`, output `dist/`) with `VITE_API_URL=https://your-backend.onrender.com`.
