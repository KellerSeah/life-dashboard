# Architecture

A modular monolith: one Next.js app and one Postgres database (Supabase), with
clear boundaries between modules. Security is covered in [SECURITY.md](SECURITY.md).

## Request flow

```
Browser ──HTTPS, HttpOnly cookies only──▶ Next.js (middleware + server components + server actions)
                                             ├─▶ Supabase Auth      (sign-in, MFA, reset; server-side only)
                                             └─▶ Postgres as role dashboard_app
                                                   └─ SET LOCAL ROLE authenticated + verified user id ⇒ RLS
```

- **Pages** are server components that read data with `withUser()` and pass
  plain data to client components.
- **Mutations** are server actions: `requireUserForAction()` → Zod schema →
  `withUser()` → explicit owner filter → `{ ok, data | error }`.
- **The browser never talks to Supabase** and holds no keys.

### Auth checks and database access (performance-sensitive)

- **Middleware:** verifies the access token locally (`getClaims()`, ES256 signing key, key set cached) and only routes. On `/login*`, `/forgot-password` and `/auth/callback` it runs the full check, so blocked, expired and MFA-pending sessions are signed out or sent to the MFA step.
- **Pages, layouts, actions, route handlers:** `verifySession()` (in `src/lib/auth/policy.ts`) asks Supabase Auth to verify the token (`getUser(token)`), then applies the allow-list, session age and MFA level from verified data only. This is the authoritative check; never skip it for data access.
- **Database:** `withUser()` runs one transaction per call. Setup is one statement (`set_config('role', …)` + claims), awaited before any query. Independent reads inside it use `Promise.all`, which postgres.js pipelines. Queries are prepared statements on the session pooler (`withPreparedStatements`, `preparedStatementsFor`); `DATABASE_PREPARE=false` turns them off (required for the transaction pooler, port 6543, which is detected automatically).
- **Module links:**
  - `tasks.parent_id` (one level of subtasks, enforced by a trigger) and `tasks.goal_id`.
  - `weekly_items.task_id` and `weekly_items.goal_id`.
  - All are composite `(id, user_id)` keys, so a link can only reach the same owner's record.
  - Tasks are the authoritative record: the planner and My Day show the live state of linked tasks rather than copies.
  - Lists show top-level tasks; counts come from correlated subqueries in the same query (`taskListCols`, `goalCols`, `weeklyItemCols` in `src/lib/queries.ts`; they name the outer table explicitly).
- **Pages load in one transaction** after the session read. The dashboard (`getDashboard`) loads only the data its visible widgets need (`WIDGET_DATA_NEEDS`); pages don't query turned-off modules.

## Ownership model

Every personal record has a `user_id` referencing `auth.users`, with RLS
policies on `auth.uid()` for SELECT, INSERT, UPDATE and DELETE. Deleting the
account cascades to all of it.

There is no `workspace_id`: records belong to a person, not a workspace.

## Customisation

Customisation is driven by three registries, so no component hardcodes which
sections exist or whether they're on:

| File | Defines |
| --- | --- |
| `src/lib/modules.ts` | Every module: id, name, description, icon, route, group, roadmap phase, foundational flag, dependencies, sensitivity, settings schema. Also onboarding presets, `resolveModules()`, the start-page rules. |
| `src/lib/dashboard.ts` | Dashboard widget types (each tied to a module), layout schema, versioning, presets. A module that's off hides its widgets without deleting them. |
| `src/lib/appearance.ts` | Themes, accent presets + custom colour with derived WCAG AA variants, densities. |

User choices live in `user_settings`:

| Column | Meaning |
| --- | --- |
| `modules` | Ordered `[{ id, enabled, config? }]`: sidebar order, on/off, per-module settings. `null` = defaults. |
| `dashboard_layout` | Phase 1 Home layout (legacy; read once to seed the first `dashboard_layouts` row, no longer written). |
| `mobile_nav` | Mobile bottom-bar destinations (1–3 module ids; null = defaults). Read through `resolveMobileNav()`. Migration 0005. |
| `theme`, `accent`, `accent_custom`, `density`, `reduced_motion` | Appearance. Density is `compact`, `balanced` (default) or `comfortable` since migration 0005. Applied on the server as `<html data-accent data-density data-motion>`, so the first paint is right on every device. |
| `landing_page` | Module opened after sign-in (`/start` resolves it; falls back to the dashboard). |
| `active_layout_id` | Active dashboard layout. |
| `workspace_preset`, `onboarded_at` | First-run setup (`/welcome`), which can be skipped or re-run. |

`resolveModules()` is the only way stored module choices are read: it keeps
the user's order, drops unknown or duplicate ids, appends modules added since,
forces foundational modules (Home, Settings) on, validates each module's
settings against its schema, and marks a module inactive while one of its
dependencies is off. Writes go through strict Zod schemas in
`src/lib/schemas.ts` and are normalised with the same function.

**Adding a module:** add it to `MODULES` (with its phase), add its route under
`src/app/(app)/`, gate the page with `isModuleActive()` + `<ModuleOff>`, tie
its widgets to it in `WIDGET_TYPES`, add its tables to the RLS suite and to
`/api/export` (both enforced by tests), and raise `CURRENT_PHASE` when the
phase ships. The sidebar lists only modules that are on and built.

## Data model

| Table | Purpose | Notes |
| --- | --- | --- |
| `tasks` (extended) | The one canonical task record | `day` = planning date ("do it on"), `deadline` + optional `due_time` = due. `week_start` is now nullable (unplanned backlog). My Day, Tasks, planner, calendar overlays and widgets all read the same rows. |
| `calendar_events` | Native events | Timed: `starts_at`/`ends_at` instants. All-day: `start_date`/`end_date` (inclusive). A CHECK makes the shapes exclusive. `timezone` records where it was entered. No recurrence yet. |
| `habits`, `habit_checkins` | Routines and check-ins | Weekday bitmask schedule (Mon=1 … Sun=64) plus `schedule_history`, so past days keep the schedule they had. One check-in per habit per local date (unique index). Composite FK keeps check-ins with the habit's owner. |
| `goals`, `goal_milestones` | Goals | `completion` goals (manual 0–100%) or `quantity` goals (current/target/unit). Yearly, quarterly or open timeframe. Status: active, completed or archived. Nothing is auto-completed. |
| `dashboard_layouts` | Named layouts | `config` = versioned JSON document (below), `revision` for optimistic concurrency. `user_settings.active_layout_id` has a same-owner FK. |

Times: "today" comes from the timezone in Settings. Timed events convert
between local wall-clock time and instants with `src/lib/time.ts` (Intl only;
DST gaps and overlaps are handled and tested).

## Dashboard layouts

`src/lib/dashboard.ts` defines the widget registry and the layout document:

```ts
{ version: 1 | 2,
  widgets: [{ id: "k3j…", type: "agenda", w: 1 | 2 | 3, h?: 2 }],  // desktop order, width in columns, optional row span (v2)
  mobileOrder?: ["…"] }                                           // optional phone order
```

Layout rules:
- `h` is allowed only for types with `maxH: 2`.
- `widgetSize(w, h)` gives the small, medium or large presentation.
- Documents are written as v1 unless a widget is actually two rows tall, so older builds still read them.

**Navigation sections** (`navSections()` in `src/lib/modules.ts`) are derived from the registry, not stored. The user's module order is kept within each section.

- Each placement is an *instance* with its own id; the same type can appear twice.
- `normaliseLayout()` handles every read and write:
  - validates the document and clamps widths to the type's limits
  - fixes `mobileOrder`
  - converts the Phase 1 `user_settings.dashboard_layout` list (version 0)
  - falls back to the default for anything unreadable
- Instances whose type is unknown (from a newer build), or whose module is off, are kept and simply not rendered. They show as placeholders in edit mode.
- Editing on a phone changes `mobileOrder` only, so a phone edit never rearranges the desktop layout.
- Saves send the revision they were based on. If another device saved first, the save is refused and the draft stays on screen with a "load latest" option.
- Resetting or deleting a layout never touches records. Deleting the last layout creates a fresh default.

**Adding a widget:** add it to `WIDGET_TYPES` (module, min/max/default width),
render it in `renderWidget()` (`src/components/dashboard/widgets.tsx`), and load
its data in `getDashboardData()` only when the active layout includes it.

## Which preferences sync

| Preference | Where | Why |
| --- | --- | --- |
| Theme, accent (incl. custom), density, reduced motion | Account (`user_settings`) | Follows you across devices; applied server-side before first paint |
| Modules on/off, sidebar order, module settings, start page | Account | Same workspace everywhere |
| Dashboard layouts and active layout | Account (`dashboard_layouts`) | Phone order is stored inside the layout |
| Sidebar collapsed | This device (`ld_sidebar` cookie) | Depends on screen size; not personal data |
| Theme cache | This device (next-themes, localStorage) | Only to avoid a flash; overwritten from the account on load. Holds no personal data, so it doesn't leak between users on a shared device. |

## Code layout

```
src/
  app/(auth)/        login, login/mfa, forgot-password, reset-password, not-configured
  app/(app)/         Dashboard (/), start, welcome, my-day, tasks/[[...view]], calendar/[[...params]],
                     habits, goals, planner/[[...week]], settings (all require a session)
  app/auth/callback  PKCE email-link callback
  app/api/export     JSON backup (authenticated, rate-limited)
  app/api/health     Health check (public; status words only)
  middleware.ts      CSP nonce, session refresh, routing (local token check; full check on sign-in routes)
  lib/modules.ts     Module registry + presets          lib/brand.ts       Product name
  lib/dashboard.ts   Widget registry + layout schema    lib/appearance.ts  Themes, accents (derived AA variants), density
  lib/time.ts        Timezone conversion (Intl)         lib/habits.ts      Schedules, streaks, rates
  lib/goals.ts       Goal progress helpers
  lib/auth/          Session verification, policy, workspace prefs on the session user
  lib/db/            Schema (with RLS policies), RLS wrapper, connection
  lib/actions/       Server actions (auth, planner, settings, workspace, calendar, habits, goals, dashboard, search)
  lib/schemas.ts     All input validation
  lib/client-ip.ts   Client IP from the configured proxy header (rate limits)
components/
  layout/            App shell, command palette, wordmark, save status, theme, module-off notice
  dashboard/ tasks/ my-day/ calendar/ habits/ goals/ planner/ settings/ onboarding/ ui/
drizzle/             Migrations (generated + hand-written security/CHECK SQL)
tests/security/      RLS suite, validation, headers, static rules, logging…
tests/integration/   Same RLS suite + auth/storage tests against live Supabase
```

## Key decisions

- **Next.js 15 App Router + TypeScript (strict)**, Tailwind v4, Radix
  primitives, Lucide icons, Recharts.
- **Supabase Auth** for identity; no custom password or token crypto.
- **Drizzle ORM** for schema, migrations and parameterised queries.
- **Calendar days are `date`, moments are `timestamptz`.** "Today" comes from
  the timezone in Settings. Weeks are keyed by their Monday and never
  rewritten.
- **Data-driving params go in the path** (`/planner/2026-11-30`): in Next 15,
  re-rendering the same page with only changed search params after a server
  action can show stale UI.
- **Branding** comes from `src/lib/brand.ts` (`NEXT_PUBLIC_APP_NAME`) and `src/components/layout/brand.tsx`.
- **Database errors** leaving `withUser()` are replaced by a redacted `DatabaseError` (SQLSTATE kept), so an uncaught error can't print query parameters into framework logs.
- **Offline:** an online app that shows offline status and refuses to pretend a save worked.

## Migrations and recovery

| Migration | What it does | Destructive? | Rollback |
| --- | --- | --- | --- |
| `0000_init`, `0001_security` | Phase 1 tables, RLS, roles, grants, rate limiter, storage bucket | No | n/a (baseline) |
| `0002_preferences` | Workspace preference columns on `user_settings` + CHECKs | No (additive) | Drop the added columns/constraints |
| `0005_design2_prefs` | Density CHECK widened to `compact`/`balanced`/`comfortable`, stored `comfortable` renamed `balanced` (the same look), default `balanced`; `user_settings.mobile_nav` jsonb with a shape CHECK | One preference value is rewritten; no rows are deleted | Drop the `mobile_nav` column and its CHECK; set `balanced` back to `comfortable`; restore the old CHECK and default. A user's choice of the new Comfortable can't be told apart afterwards. |
| `0003_productivity` | Six Phase 2 tables (RLS, grants, same-owner FKs, CHECKs); `tasks.week_start` becomes nullable; `tasks.due_time`; `user_settings.accent_custom` / `active_layout_id`; new defaults `theme='dark'`, `accent='neutral'`; maps Phase 1 accent ids to the new palette | No rows are deleted. The accent mapping overwrites the old accent id (not the theme). | `DROP TABLE` the six tables (only if their data has been exported); drop the added columns/constraints; `week_start` can only be made `NOT NULL` again once no backlog tasks exist. The old accent ids aren't kept. Re-pick an accent if needed. |

Apply with `npm run db:setup` (uses `MIGRATION_DATABASE_URL`, never the app
role). Before any migration on real data, take a JSON export
(Settings → Export) and a Supabase backup.
