# Supabase Auth Cutover Plan

Status: planning and dependency inventory only. This document does not claim that application authentication has been migrated.

## Required destination

- Supabase Auth is the sole user identity provider.
- Google sign-in is configured directly in the Supabase project.
- Supabase issues and refreshes the user session.
- The browser app may hold only the Supabase publishable/anon key and the user's session; the service-role key must remain inside trusted server/Edge Function secrets.
- PostgreSQL Row Level Security (RLS) is the authorization boundary for user-owned data.
- Privileged role changes are performed through the audited Edge Function and atomic SQL function already added in this branch.
- No Grok identity broker, Better Auth session store, or Vercel hosting dependency may remain after the cutover is complete.

## Existing authentication dependencies found

The current application still contains a tightly connected Better Auth/Grok implementation:

1. `src/lib/auth/client.ts` creates a Better Auth browser client, exposes Grok provider buttons, manages a Grok preview bearer token, and implements popup/redirect sign-in.
2. `src/lib/auth/providers.ts` defines Google and X as Grok-brokered providers.
3. `src/lib/auth/gates.tsx` renders sign-in buttons and signed-in/signed-out gates through the Better Auth client.
4. `src/lib/auth/use-current-user.ts` derives the app's user model from Better Auth's `useSession()`.
5. `src/lib/auth/server.ts` creates the Better Auth server, uses a PostgreSQL/PGlite adapter, and configures the Grok OAuth broker.
6. `src/lib/auth/verify.server.ts` verifies Better Auth sessions for server-side requests.
7. `src/lib/auth/middleware.ts` passes a verified user ID into TanStack server functions.
8. `src/lib/auth/popup.server.ts` implements the Grok popup hand-off.
9. `src/routes/api.care-calls.ts`, `api.care-live.ts`, and `api.rtc.ts` call the existing identity verifier.
10. `src/lib/multiplayer/call.ts` uses the existing auth middleware.
11. `vite.config.ts`, the Grok PWA plugin, and the Vercel Nitro preset remain part of the app's current runtime and must be addressed only after server-side dependencies have been migrated.

## Safe migration sequence

### Phase A — preserve and test current behavior
- Keep the existing sign-in gates and identity interfaces stable while adding a Supabase implementation behind them.
- Add Supabase client dependencies and lockfile changes together; do not hand-edit an incomplete lockfile.
- Configure Google OAuth in Supabase Dashboard using the project's real callback URL. OAuth client secrets belong only in Supabase secrets/dashboard settings.
- Add tests for sign-in, callback, refresh, sign-out, expired sessions, and signed-out access.

### Phase B — replace identity and session verification
- Replace the browser session provider with Supabase Auth.
- Preserve the normalized `AppUser` shape so UI components do not need broad rewrites.
- Verify bearer JWTs server-side against Supabase Auth; never trust a user ID supplied in request JSON.
- Migrate all TanStack server functions and API routes to the same verified identity source.
- Remove preview popup and Grok bearer-token behavior only after the Supabase callback/session flow is proven.
- Do not silently fall back to a shared development identity when a real database is configured.

### Phase C — enforce data authorization
- Inventory every table and every read/write path.
- Add user/branch ownership columns and RLS policies where needed.
- Move privileged actions to Edge Functions with explicit role checks and audit records.
- Keep service-role credentials out of browser code, Android assets, and Git history.
- Test cross-user and cross-branch access denial, not only successful owner access.

### Phase D — remove old runtime dependencies
- Remove Better Auth, Grok popup/PWA middleware and plugins, and Grok environment variables only when no imports or runtime references remain.
- Replace the Vercel Nitro preset with the chosen supported app runtime only after all server operations have been moved to Supabase Edge Functions or another explicitly approved client-safe path.
- Ensure build, typecheck, tests, lint, Android packaging, and a staging end-to-end sign-in/data test pass before merging.

## Current blockers and safeguards

- `@supabase/supabase-js` is not yet declared in the app's package manifest/lockfile. The application client must not import it until both files are updated consistently.
- Existing server functions still depend on Better Auth session verification. Removing Better Auth now would break protected operations.
- The current app has PGlite/PostgreSQL server-side access and local-first state; these require a data-path and RLS audit before switching to direct Supabase access.
- No Supabase migration in this branch has been applied to the live project.
- The initial Director account must be provisioned through a trusted, controlled operation; public signup must never grant Director privileges.
- The old preview OAuth credential was present in Git history. Treat it as compromised and revoke/rotate it with its issuer. Removing it from the current source does not erase historical commits.

## Completion criteria

The cutover is complete only when Google sign-in and session refresh work through Supabase; every protected server/data operation uses verified Supabase identity and RLS; role assignment is audited; Grok and Better Auth references are removed from executable code; Vercel is no longer a runtime/deployment dependency; and CI plus staging tests pass.
