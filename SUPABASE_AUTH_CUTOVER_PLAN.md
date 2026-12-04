# Supabase Auth Cutover Plan

Status: Supabase browser sign-in and server token verification are now wired into the app's shared auth boundary. Full cutover is still in progress; legacy Better Auth routes/server modules and several server data paths remain.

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

1. `src/lib/auth/client.ts` now starts Google/X OAuth through the shared Supabase browser client; legacy Better Auth server modules remain elsewhere.
2. `src/lib/auth/providers.ts` defines Google and X as Grok-brokered providers.
3. `src/lib/auth/gates.tsx` retains the existing UI gates but now renders Supabase provider buttons.
4. `src/lib/auth/use-current-user.ts` now derives the stable `AppUser` model from the Supabase Auth session.
5. `src/lib/auth/server.ts` creates the Better Auth server, uses a PostgreSQL/PGlite adapter, and configures the Grok OAuth broker.
6. `src/lib/auth/verify.server.ts` now validates bearer access tokens through the Supabase Auth `/user` endpoint.
7. `src/lib/auth/middleware.ts` passes a verified user ID into TanStack server functions.
8. `src/lib/auth/popup.server.ts` implements the Grok popup hand-off.
9. `src/routes/api.care-calls.ts`, `api.care-live.ts`, and `api.rtc.ts` call the existing identity verifier.
10. `src/lib/multiplayer/call.ts` uses the existing auth middleware.
11. `vite.config.ts`, the Grok PWA plugin, and the Vercel Nitro preset remain part of the app's current runtime and must be addressed only after server-side dependencies have been migrated.

## Safe migration sequence

### Phase A — preserve and test current behavior
- Keep the existing sign-in gates and identity interfaces stable while adding a Supabase implementation behind them.
- [x] Add the official Supabase client dependency and resolve its lockfile through npm in GitHub Actions; do not hand-edit an incomplete lockfile.
- Configure Google OAuth in Supabase Dashboard using the project's real callback URL. OAuth client secrets belong only in Supabase secrets/dashboard settings.
- Add tests for sign-in, callback, refresh, sign-out, expired sessions, and signed-out access.

### Phase B — replace identity and session verification
- [x] Replace the shared browser sign-in/session provider with Supabase Auth for Google and X OAuth.
- Preserve the normalized `AppUser` shape so UI components do not need broad rewrites.
- [x] Verify access tokens server-side against Supabase Auth; never trust a user ID supplied in request JSON.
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

- The Supabase browser client is now declared in `package.json` and `package-lock.json`; CI must continue validating the lockfile.
- The active shared verifier now uses Supabase Auth, but legacy Better Auth routes, popup/server modules, and some server-side data access remain to be removed or migrated. Do not delete those modules until all imports and route behavior are accounted for.
- The current app has PGlite/PostgreSQL server-side access and local-first state; these require a data-path and RLS audit before switching to direct Supabase access.
- No Supabase migration in this branch has been applied to the live project.
- The initial Director account must be provisioned through a trusted, controlled operation; public signup must never grant Director privileges.
- The old preview OAuth credential was present in Git history. Treat it as compromised and revoke/rotate it with its issuer. Removing it from the current source does not erase historical commits.

## Completion criteria

The cutover is complete only when Google sign-in and session refresh work through Supabase; every protected server/data operation uses verified Supabase identity and RLS; role assignment is audited; Grok and Better Auth references are removed from executable code; Vercel is no longer a runtime/deployment dependency; and CI plus staging tests pass.

## Protected endpoint and data-access audit (follow-up)

The current route implementations were inspected after the initial inventory. These are migration requirements, not claims that the routes have already been converted.

| Current surface | Current identity / authorization | Required Supabase replacement |
|---|---|---|
| `src/routes/api.care-calls.ts` | Uses `authConfigured`, `requireUserId()`, same-site request checks, and a server-only `CARE_STAFF_USER_IDS` allowlist. Directly queries and updates care queue tables through `getSql()`. | Verify the Supabase access token for every request. Enforce caller ownership and staff authorization in RLS or a narrowly scoped Edge Function. Preserve queue state transitions and prevent callers from assigning/completing staff work. |
| `src/routes/api.care-live.ts` | Uses the Better Auth verifier and the same staff-ID environment allowlist. Directly reads/writes live-call records through `getSql()`. | Move call creation, answer, decline, and end transitions behind RLS-protected operations or Edge Functions. Keep caller/staff identity derived from the verified token, never the request body. |
| `src/routes/api.rtc.ts` | Uses Better Auth identity and same-site checks; checks Customer Care call membership before signaling. Directly accesses room members and signaling rows. | Preserve private-call membership checks and participant-only signal delivery. Apply RLS to membership/signaling rows or route the operations through an Edge Function that validates both participants and room membership. |
| `src/lib/multiplayer/call.ts` | TanStack server function uses `authMiddleware` and returns the middleware-verified user ID. | Replace the middleware identity source with verified Supabase Auth claims; retain the same server-verified identity contract for the calling UI. |

### Important database boundary finding

These endpoints use the app's `getSql()` PostgreSQL connection rather than a Supabase client carrying the end-user JWT. A privileged server database connection does not automatically apply the end-user's Supabase RLS context. Therefore, merely replacing the session verifier is not enough: each direct SQL operation must either be moved to a Supabase request that carries the user's JWT (so RLS applies), or be deliberately encapsulated in an Edge Function with explicit authorization checks. Do not assume RLS protects the current direct-`pg` queries.

### Authorization details to preserve and improve

- Customer Care staff are currently identified by the server-only `CARE_STAFF_USER_IDS` list. Migrate this to a managed role/branch assignment model where appropriate; never let a client declare itself staff.
- Customer Care queue callers may read their own requests; staff may read the queue. Callers may cancel only their own queued request. Staff may assign queued requests and complete only requests assigned to themselves.
- Live-call callers may see their own active call. Staff may answer or decline ringing calls. Either authenticated participant may end the call.
- RTC signaling must continue to reject non-members of a private Customer Care call, require the sender to have joined the room, and send signals only to another active participant in that same room.
- The existing audio-class room behavior is separate from private Customer Care rooms; retain its current access rules unless the product owner approves a change.
- Keep same-site/origin protections as defense in depth during the transition, but do not treat them as a substitute for JWT verification or RLS.

### Cutover sequencing constraint

Do not switch off Better Auth while any of these routes or server functions still import `verify.server.ts`, `authMiddleware`, or Better Auth server modules. Migrate and test each protected path first, including cross-user denial tests and staff/branch authorization tests.


## Browser session and legacy identity details confirmed

The follow-up source review also confirmed these constraints for the implementation:

- `src/lib/auth/use-current-user.ts` exposes a normalized `AppUser` shape (`id`, `displayName`, `primaryEmail`, `profileImageUrl`, `isDevFallback`). Keep this public shape stable while changing the session provider, so existing screens do not need an unnecessary identity-model rewrite.
- `src/lib/auth/gates.tsx` centralizes signed-in/signed-out rendering, redirects, sign-in buttons, and sign-out. Replace the provider calls behind this boundary rather than scattering Supabase calls throughout UI components.
- `src/lib/auth/client.ts` currently owns the Better Auth client, Grok provider list, preview bearer token in `sessionStorage`, popup flow, and sign-out cleanup. A Supabase replacement must remove the Grok preview token and popup protocol rather than carrying either into the new implementation.
- The former `x-grok-identity` / gate-session integration has been removed from the active branch. This intentionally disables Grok-hosted zero-click sign-in; do not recreate a trusted identity-header bypass in Supabase.
- `src/lib/multiplayer/call.ts` is the only inspected server-function wrapper using `authMiddleware`; it returns the middleware-verified user ID and explicitly refuses live calls when secure auth is not configured. Preserve that verified-identity contract.
- `vite.config.ts` still wires the Grok PWA plugin, development-only auth popup middleware, PGLite bootstrap, and the Vercel Nitro preset. The popup plugin is development-server middleware, while Vercel is the current production Nitro preset. These are separate removals and must not be conflated.

### Implementation order refined

1. Preserve the `AppUser` and gate component contracts while introducing the Supabase session client and tests.
2. Establish the supported runtime/deployment target and move every server-only operation off the current Nitro/Vercel server before removing the preset.
3. Replace `verify.server.ts` and `authMiddleware` with Supabase JWT verification; migrate the three Customer Care/RTC endpoints and multiplayer identity function.
4. The legacy Grok gate-identity feature is now removed. If zero-click organization sign-in is still required later, design a Supabase-compatible, cryptographically verified identity flow with explicit approval; never trust a forwarded identity header.
5. Only after all imports and behavior have moved, remove Better Auth, Grok auth/PWA code, PGlite runtime dependencies where no longer needed, and Vercel/Nitro deployment dependencies.

This refinement is based on source inspection; it does not represent an implementation or live Supabase configuration change.


## Legacy Grok gate identity removal

The legacy `x-grok-identity` integration has now been removed from the active authentication path. The server no longer accepts gate identities as a fallback when Better Auth is unconfigured, the Better Auth plugin no longer materializes sessions from Grok gate headers, and the sign-out UI no longer hides sign-out for those sessions. The gate verifier, session plugin, marker, and their dedicated tests are removed from the working branch.

This deliberately disables Grok-hosted zero-click/gate sign-in. It does not replace it with a custom trusted-header mechanism. Supabase Auth is the intended replacement identity provider. This change does not yet complete the broader Better Auth-to-Supabase Auth cutover.


## Supabase Auth client and token verification (implemented and active at the shared auth boundary)

The branch now contains `src/lib/auth/supabase-verify.server.ts`. It validates a supplied access token by calling the configured Supabase project's authoritative `/auth/v1/user` endpoint over HTTPS and returns only the verified user ID and email. Missing configuration or rejected credentials fail closed; upstream server errors throw rather than silently authenticating a user.

A focused test file covers successful verification, missing configuration, rejected tokens, upstream errors, and HTTPS enforcement. The tests are included in the normal CI test command.

The browser client is now wired to Google/X OAuth using PKCE, automatic token refresh, and persistent Supabase sessions. `use-current-user.ts` maps the Supabase session into the existing `AppUser` contract. `middleware.ts` forwards the access token from the browser session, and `verify.server.ts` calls the authoritative Supabase Auth user endpoint before returning a verified identity. The helper's focused tests remain part of CI. Legacy Better Auth routes/modules and direct PostgreSQL data operations are still present and are not yet considered removed or fully migrated. No live Supabase setting or database has been changed.


## Supabase browser/session cutover work completed

- Added `@supabase/supabase-js` to the application manifest and generated the matching lockfile with npm in GitHub Actions.
- Added a shared browser client configured for PKCE, persistent sessions, automatic refresh, and callback URL detection. It uses only the Supabase URL and publishable key.
- Replaced the active sign-in actions with Google and X OAuth through Supabase Auth. Redirects are constrained to the app's own origin.
- Replaced the Better Auth session hook in the shared user hook with Supabase session state while preserving the existing `AppUser` shape.
- Updated the server-function middleware to forward the current Supabase access token and updated the shared server verifier to verify it against Supabase Auth.

### Remaining work before the cutover is complete

1. Run and pass CI on the current branch head; fix any type, build, test, or lint issues.
2. Remove the legacy Better Auth API route, popup handler, server instance, and dependencies after confirming no executable imports remain.
3. Migrate Customer Care, live-call, RTC, and other direct SQL operations so authorization is enforced by RLS or audited Edge Functions; the current privileged PostgreSQL connection does not automatically carry end-user RLS context.
4. Replace Grok PWA/plugin and Vercel/Nitro runtime dependencies only after the app's remaining server operations have been moved to supported Supabase Edge Functions or another explicitly approved frontend-safe route.
5. Configure Google/X providers and redirect URLs in Supabase Dashboard, then complete staging sign-in, refresh, sign-out, and cross-user authorization tests.
