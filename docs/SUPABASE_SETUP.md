# Supabase setup

About 10 minutes. You only need a free Supabase account. Keep every value you
copy out of chat, screenshots and Git; store the database password in a
password manager.

## 1. Create the project

1. Go to https://supabase.com/dashboard → **New project**.
2. Choose a region close to you (e.g. *Southeast Asia (Singapore)*).
3. Generate a strong **database password** and save it in your password manager.

## 2. Lock down sign-up (single owner)

**Authentication → Sign In / Providers → Email**

- **Allow new users to sign up: OFF** (the dashboard is private; nobody can register).
- **Confirm email: ON**.
- **Secure password change: ON** (if shown).
- Minimum password length: **12** or more.

## 3. Create your owner account

**Authentication → Users → Add user → Create new user**

- Your email and a strong, unique password.
- Tick **Auto Confirm User**.

(This is the only way an account can be created while sign-up is off.)

## 4. URLs for password reset

**Authentication → URL Configuration**

- **Site URL:** `http://localhost:3000` (change to your real domain when deploying)
- **Redirect URLs:** add `http://localhost:3000/auth/callback`

## 5. MFA

**Authentication → Multi-Factor** — make sure **TOTP (authenticator app)** is
enabled. You'll enrol your authenticator app inside the dashboard under
Settings → Security after you sign in.

## 6. Reduce the attack surface (recommended)

The app talks to Postgres directly from the server and never uses Supabase's
public REST/GraphQL Data API. Turn it off:

**Project Settings → Data API → Enable Data API: OFF**

(RLS would still protect your data if it stayed on; this simply removes an
entry point you don't need.)

## 7. Put the keys in `.env.local`

Create `.env.local` in the project folder (it is git-ignored) by copying
`.env.example`, then fill in:

| Variable | Where to find it |
| --- | --- |
| `SUPABASE_URL` | Project Settings → API Keys → *Project URL* (or **Connect**) |
| `SUPABASE_PUBLISHABLE_KEY` | Project Settings → API Keys → *Publishable key* (`sb_publishable_…`) |
| `MIGRATION_DATABASE_URL` | **Connect** → *Session pooler* URI, with `[YOUR-PASSWORD]` replaced by your database password |
| `ALLOWED_EMAILS` | Your owner email. Required: any other account is refused, and the app stays locked while this is empty |

Do **not** add the secret / service-role key to `.env.local` — the app does not need it.

## 8. Create the tables, policies and restricted app role

```bash
npm run db:setup
```

This applies the migrations (tables, Row Level Security policies, grants, the
private `attachments` storage bucket) and creates a restricted `dashboard_app`
database role with a random password, writing its connection string to
`.env.local` as `DATABASE_URL`. The app runs as that role, which has no table
access of its own.

`MIGRATION_DATABASE_URL` is only needed for this step; you can delete it from
`.env.local` afterwards and add it back when an update adds migrations.

To rotate the app role's password at any time: `npm run db:setup -- --rotate`.

## 9. Run

```bash
npm run dev
```

Sign in at http://localhost:3000 with the account from step 3, then enrol MFA
in Settings → Security.

## Optional: security integration tests against Supabase

`npm run test:integration` re-runs the Row Level Security suite against your
real Supabase database (it creates two throw-away test users and deletes them
afterwards). It needs `MIGRATION_DATABASE_URL` in `.env.local`. For the
authentication-flow tests also add, in a separate **`.env.test.local`** file:

```
SUPABASE_SECRET_KEY=sb_secret_...
```

That key bypasses all security; keep it only in `.env.test.local`, never in
`.env.local`, never on your host, and rotate it if it is ever exposed.
