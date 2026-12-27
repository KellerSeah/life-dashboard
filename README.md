# Life Dashboard

A private, self-hosted personal dashboard for one owner: weekly planner, tasks,
My Day, calendar, habits and goals, on a dashboard you can rearrange. Built with
Next.js 15, TypeScript, Postgres and Supabase Auth.

This is a cleaned copy of a private project, shared to show how it's built.

## What it does

- **Dashboard:** named layouts, resizable widgets, separate phone order.
- **Planning:** weekly planner, tasks with subtasks and deadlines, My Day, calendar.
- **Tracking:** habits with schedules and history, goals with milestones.
- **Yours to shape:** turn modules on or off, light and dark themes, accent colours, density.
- **Your data:** JSON export from Settings.

Modules marked *Soon* in Settings aren't built.

## Security design

- **Row Level Security on every table.** The app's database role has no table
  access of its own; it can only act as the verified user, inside a transaction.
- **Server-only auth.** The browser never talks to Supabase and holds no keys.
  Cookies are HttpOnly.
- **Two-factor sign-in (TOTP)**, an owner allow-list, and forced re-authentication.
- **Nonce-based Content Security Policy** and Postgres-backed rate limits.
- **Automated isolation tests:** a simulated second account tries to reach the
  first account's data.

See [SECURITY.md](SECURITY.md) and [ARCHITECTURE.md](ARCHITECTURE.md).

## Run it locally

You need Node.js 22 and a free Supabase project.

1. Follow [docs/SUPABASE_SETUP.md](docs/SUPABASE_SETUP.md) to create the project,
   turn off sign-up, add your account and fill in `.env.local`.
2. Then:

```bash
npm install
npm run db:setup
npm run dev
```

Open http://localhost:3000, sign in, and turn on two-factor authentication in
**Settings → Security**. Until `.env.local` is complete, the app stays locked.

## Commands

| Command | What it does |
| --- | --- |
| `npm test` | Unit and security tests, on an embedded Postgres |
| `npm run test:integration` | Isolation and auth tests against your own Supabase project |
| `npm run security` | Lint, typecheck, tests, secret scan and dependency audit |
| `npm run build` | Production build |
| `npm run db:setup` | Apply migrations and create the restricted database role |

## Limits

- Designed for a single owner, not for public sign-up.
- Restoring from an export isn't built.
- Without MFA recovery codes, losing your authenticator means resetting the
  factor in Supabase.

## Licence

No licence is granted. You can read the code, but please ask before reusing it.
