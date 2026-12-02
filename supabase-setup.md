# Supabase Setup — Optional Cloud Sync

## Default: Browser-Only Local Storage

Study Hub v2 runs entirely in the browser by default. All data (goals, tasks, sessions, notes, flashcards, groups, etc.) is persisted to `localStorage` and never leaves your device. **No account, no sign-in, and no cloud sync is required to use the app.**

## Supabase (Optional Future Feature)

Supabase integration is documented here as a **planned, optional** cloud sync layer for v1.2+. It is not wired into the app by default. If you want to add cloud sync later:

### 1. Create a Supabase Project

- Sign up at [supabase.com](https://supabase.com)
- Create a new project
- Note your `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY`

### 2. Add Environment Variables

Create a `.env` file in the project root:

```bash
VITE_SUPABASE_URL=your-supabase-project-url
VITE_SUPABASE_ANON_KEY=your-supabase-anon-key
```

### 3. Database Schema

Run this SQL in the Supabase SQL Editor:

```sql
-- Users
create table users (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  email text unique not null,
  created_at timestamptz default now()
);

-- Study sessions
create table study_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references users(id) on delete cascade,
  subject text not null,
  topic text,
  mode text,
  planned_minutes integer,
  actual_minutes integer,
  quality integer check (quality >= 1 and quality <= 10),
  started_at bigint,
  ended_at bigint,
  created_at timestamptz default now()
);

-- Enable RLS
alter table users enable row level security;
alter table study_sessions enable row level security;

-- Policies: users can only access their own data
create policy "Users can view own data" on users for all using (auth.uid() = id);
create policy "Users can view own sessions" on study_sessions for all using (auth.uid() = user_id);
```

### 4. Install Client

```bash
npm install @supabase/supabase-js @supabase/ssr
```

### 5. Sync Logic (Future)

Implement sync in `src/core/state.ts` — push local changes to Supabase on `persist()`, pull remote changes on load, and resolve conflicts client-side (last-write-wins or merge by `updatedAt`).

**Important:** Until this is implemented, all data stays in `localStorage`. No network requests are made by the production build.