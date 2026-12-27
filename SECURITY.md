# Security

No implementation can guarantee zero vulnerabilities. This project relies on
layered controls and automated tests.

- **Identity:** Supabase Auth with TOTP MFA, an owner allow-list that fails
  closed, and re-authentication after 30 days by default. Every page, action and
  route handler verifies the session with the Auth server before touching data.
- **Authorisation:** Row Level Security on every table, with explicit policies
  per command. Links between records use composite `(id, user_id)` foreign keys,
  because foreign-key checks bypass RLS.
- **Input:** Zod on every server action, mirrored by database CHECK constraints.
- **Browser:** nonce-based CSP, HSTS, no framing, no tokens in web storage.
- **Abuse:** Postgres-backed rate limits on sign-in, reset, MFA, password change
  and export. Set `CLIENT_IP_SOURCE` to match your proxy.
- **Privacy:** logs exclude SQL parameters and emails; there is no analytics.

## If you run your own copy

- Turn off public sign-up in Supabase.
- Set `ALLOWED_EMAILS` and turn on MFA.
- Keep the secret / service-role key out of the app.
- Serve it over HTTPS.

## Checklist for changes

- New tables: RLS, policies for each command, and an entry in the RLS test suite.
- Every server action starts with `requireUserForAction()` and validates with Zod.
- No raw SQL built from input and no `dangerouslySetInnerHTML`.
- Errors are logged only through `logError`.

## Reporting a problem

Please report vulnerabilities privately through GitHub's
**Security → Report a vulnerability**, not in a public issue.
