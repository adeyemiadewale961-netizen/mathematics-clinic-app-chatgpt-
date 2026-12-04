# Supabase Edge Functions

## assign-role

A privileged role assignment endpoint. It:
- validates the caller's Supabase access token with Auth;
- derives the actor identity from the verified token, never from request JSON;
- refuses to assign the Director role through the public endpoint;
- delegates the Director authorization check to a restricted database function;
- writes the role assignment and audit record in one PostgreSQL transaction;
- returns a conflict if the role is already assigned.

The database function `public.assign_user_role_with_audit` is created by migration
`20261204000300_atomic_role_assignment.sql`. EXECUTE permission is revoked from
`public`, `anon`, and `authenticated`, and granted only to `service_role`.
The Edge Function must therefore remain the only public entry point to this
privileged operation. It verifies the user's JWT before calling the function.

The service-role key is read only from the Supabase Edge Function environment.
It must never be placed in the Android app, browser bundle, or Git.

Deploy after applying the reviewed profile/role, audit, and atomic-assignment
migrations:

```sh
supabase functions deploy assign-role
```

The initial Director must be established separately through a trusted, one-time
administrative bootstrap. Do not make the first account to sign up the Director
automatically.

## care-live

The direct-dial Customer Care function preserves the intended calling flow:
the learner taps **Call Customer Care**, the call is created immediately with
status `ringing`, and the staff dashboard receives the incoming call. Staff
can answer, decline, or end the call. There is no learner request form, queue,
assignment step, or waiting-list workflow.

The function verifies the Supabase access token, derives the caller ID from
the verified identity, and checks the server-only `CARE_STAFF_USER_IDS`
allowlist before allowing staff actions. It uses the service-role key only
inside the Edge Function; browser clients cannot read or write call records.

Required Edge Function secrets:
- `CARE_STAFF_USER_IDS`: comma-separated Supabase Auth user UUIDs for approved
  Customer Care staff.
- Supabase-provided `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and
  `SUPABASE_SERVICE_ROLE_KEY`.

Deploy only after the direct-call table and reviewed RLS migration are ready,
and after testing in a non-production Supabase project:

```sh
supabase functions deploy care-live
```

The existing legacy migration `migrations/0003_customer_care_queue.sql` is
retained as historical schema history only. The app no longer exposes or uses
the request-queue route/function. Do not drop any previously created legacy
table without a separately reviewed data-preservation plan.

## rtc

The RTC signaling function provides authenticated WebRTC room polling,
membership registration/refresh, participant departure, and offer/answer/ICE
signal delivery. It derives the participant ID from the verified Supabase
Auth token; it never trusts a client-supplied sender ID.

For Customer Care rooms, it checks the matching `care_live_calls` record and
allows only the learner who dialled and the staff account that answered that
specific call. General audio-class rooms remain restricted to signed-in users.
The service-role key is used only inside the Edge Function after token
verification and explicit room/member authorization.

Deploy after the owner approves the reviewed schema migration and after
staging tests:

```sh
supabase functions deploy rtc
```

## youtube-feed

The authenticated `youtube-feed` function retrieves a public YouTube channel,
handle, or playlist RSS feed and returns up to twelve video IDs and titles.
The app uses these records to populate the lesson/video selection interface.
It does not upload, copy, or store lesson videos in Supabase.

Deploy after testing the function:

```sh
supabase functions deploy youtube-feed
```

## scan-exam-page

The authenticated `scan-exam-page` function reads a photographed exam page
using Google Gemini 2.5 Flash-Lite on Google's free API tier. It returns structured question boxes while
excluding solution steps. It verifies the Supabase access token and checks
that the caller has a Director, Lead, or Admin role in `public.user_roles`.
The Gemini key and Supabase service-role key remain in Edge Function secrets;
neither is sent to the Android app.

Required secret:
- `GEMINI_API_KEY`: Google AI Studio / Gemini API key created under a project that has no billing account attached. The function uses the free-tier Flash-Lite model only and does not enable paid features or grounding.

Google's free-tier terms currently state that submitted content may be used to improve Google products. Do not scan confidential or sensitive material unless the owner accepts those terms. Free-tier rate limits apply; when exhausted, scanning must wait rather than switch to a paid tier.

Add the secret through the Supabase Dashboard's Edge Function secrets
interface. Do not put it in Git, the Android app, or chat, and do not paste it
into a terminal command that may be saved in shell history. Deploy the function
only after non-production testing and the owner's separate deployment approval. No paid billing is authorised or required for the intended free-tier setup.
This repository change does not set the secret or deploy the function.

## question-bank

The authenticated `question-bank` function manages staff-side question drafts,
question review, private written-solution drafts/review, video-solution
metadata, and the global written-solution release switch. It verifies the
Supabase Auth token and checks the caller's staff role. Only a global Director
(role `director` with `branch_id IS NULL`) can change the global written
solution release switch.

Supported actions:
- `create_question`, `update_question`, `submit_question`,
  `review_question`
- `save_written_solution`, `submit_written_solution`,
  `review_written_solution`
- `save_video_solution`
- `set_written_release` (global Director only)

The function uses the service-role key only server-side. Student purchases are handled separately by the authenticated `solution-access` function and migration `20261204001100_atomic_solution_access_purchase.sql`. The database transaction debits the server-owned wallet and creates the matching written/video access grant atomically. Written-solution pricing remains unset until the Director configures it; the written release switch and independent solution approval are still required. Video purchases use the saved video coin price and do not depend on written-solution release. The app UI is not yet connected to either function.

Deploy only after the owner separately approves the migration and function
deployment, and after non-production tests:
```sh
supabase functions deploy question-bank
```


## points-wallet

The authenticated `points-wallet` function supports:
- `get_balance`: returns the signed-in user's server-side points and coin balances.
- `get_history`: returns up to 100 recent points-ledger entries for the signed-in user.
- `redeem_points`: atomically converts the configured points amount into coins through `mc_points_redeem_for_coins`. The user ID is taken from the verified Supabase session, not request data; a caller-supplied idempotency key prevents repeat conversion.

It does not accept arbitrary point/coin credits, perform Paystack top-ups, or enable paid solution access. Those require separately authorized server workflows. The endpoint depends on migrations `20261204000700` and `20261204000800`; it is source-only until those migrations are separately reviewed/applied and the function is separately approved for deployment. Do not deploy against a database missing those objects.


## coin-wallet

The authenticated `coin-wallet` function is deliberately read-only:
- `get_balance`: returns the signed-in user's server-side coin balance.
- `get_history`: returns up to 100 of that user's recent ledger entries.
- It rejects all mutation actions. Coin credits/debits must be implemented through event-specific, trusted workflows with source validation and idempotency; never expose the generic posting RPC to the client.

It depends on migration `20261204000700_coin_wallet_foundation.sql`. The function is source-only until that migration is separately reviewed/applied and deployment is separately approved. It does not replace the local client wallet yet, and must not be treated as production-ready until the full coin-mutation inventory is migrated.


## solution-access

The authenticated `solution-access` function lets a signed-in learner purchase access to one approved written solution or one available video solution. It derives the learner ID from the verified Supabase Auth token and calls the service-role-only `mc_purchase_solution_access` database function. The database transaction checks question/solution approval and release rules, verifies the current server-side coin price and balance, debits the wallet, appends the immutable coin ledger entry, and creates the matching access grant atomically. A repeated purchase reference cannot debit twice; an already-owned solution is not charged again.

Written-solution price is deliberately unset until the Director configures it. The written route also requires the written-solution global switch to be ON and the written solution independently approved. Video access requires an approved question and an available video; it does not depend on the written-solution approval or release switch. Zero-cost video solutions can be granted without a zero-value ledger entry. This workflow is source-only: the migration and Edge Function are not deployed, and the app UI is not connected.

Deploy only after the owner separately approves the migration and function deployment, and after staging tests:
```sh
supabase functions deploy solution-access
```


## clinic-pin-enroll

The authenticated `clinic-pin-enroll` function is the first server-side Google + Clinic PIN device-enrollment path. It:
- requires a verified Google identity and a verified Google email matching the email on an active central Clinic account;
- permits initial PIN setup only when that exact Auth identity already has the Director-approved legacy identity link;
- hashes a four-digit PIN on the server using bcrypt (cost 12), never in browser code;
- verifies the PIN before linking an additional Google-authenticated device in the private multi-device identity registry;
- uses the database's atomic five-failure / 15-minute lockout functions and clears failed attempts after successful verification;
- records non-secret enrollment and failed-verification audit events;
- never returns PIN hashes or accepts a client-supplied user ID.

This first path deliberately does not enable phone-only accounts, PIN recovery, or unapproved first-device registration. Those require their own verified flows. Existing SHA-256 local preview PINs are not imported or accepted. The function is source-only until migration `20261204001900_clinic_pin_google_device_enrollment.sql` and the PIN foundation migration are separately reviewed/applied, and the function is separately approved for deployment and staging-tested.




## clinic-phone-register and clinic-phone-login

These two public entry points implement the owner's phone-number + four-digit
PIN requirement. Registration creates an active student, teacher, or parent
account immediately; it does not require an email address, Google account,
SMS/OTP, or administrator approval. The user enters the PIN twice in the
registration screen; the client rejects mismatched entries before calling the
server. The server independently validates the PIN format and stores only a
bcrypt hash.

The four-digit PIN is **not** used as a Supabase Auth password. The registration
function creates a Supabase Auth identity with a random server-generated
password and a non-deliverable internal email alias derived from the phone
number. On successful PIN verification, the login function asks Supabase Auth
to generate a one-time magic-link token and returns only its hash; the client
exchanges that token for a normal Supabase session. No email is sent and no
SMS is used. The service-role key and random Auth password remain server-side.

The registration database transaction creates the central Clinic account,
standard user role, profile, phone-PIN identity, and audit record together.
Self-registration can create only student, teacher, or parent roles; it cannot
grant Lead, Admin, or Director. PIN attempts are throttled using the existing
database-backed five-failure / 15-minute lockout. The endpoint source depends
on the account, profile/role, and PIN-auth migrations, including the new
`20261204002500_phone_pin_self_registration.sql`.

Both entry points are marked `verify_jwt = false` because a user has no session
before entering a phone number and PIN. This does **not** mean they are trusted:
each endpoint validates all input, uses the private service-role client only
inside the Edge Function, and returns no account data beyond the Clinic ID and
one-time token. Keep the server-side PIN verification and lockout in place.

Source-only until the required migrations and functions are separately
reviewed, applied/deployed, and tested in a non-production Supabase project.
The existing app gate and local data store still need a controlled integration
step before these endpoints can replace the preview sign-in flow. Do not deploy
or apply migrations as part of this repository change.


## Shared household phone numbers and parent/child links

A phone number is a contact detail, not a unique account key. A parent and one
or more children may register separate Clinic accounts with the same household
phone number. Each person receives a distinct Clinic ID, PIN hash, Supabase Auth
identity and wallet. The phone/PIN sign-in endpoint checks the PIN against all
active accounts sharing that phone. If the same PIN matches more than one
account, the sign-in request asks for the person's Clinic ID to disambiguate.
The Auth identity uses a unique internal alias per registration, not an alias
derived solely from the shared phone number.

Students can add or change a parent's phone number later in their profile.
The server links the student to one active parent account whose registered
phone matches the supplied number. If no parent account exists, the student is
told to ask the parent to register first. If multiple parent accounts use the
same number, the system refuses an ambiguous link rather than exposing a
different family's records. The student may clear the parent phone to remove
the link. Parents can list children who have linked to their account; the
private relationship table is accessible only through authenticated server
functions. Neither person's PIN or wallet is shared.

The parent-child migration is
`20261204002600_parent_child_links.sql`. The family endpoint supports
`set_parent_phone`, `get_my_parent_phone`, and `list_children`. This is the
secure relationship foundation. Detailed parent views of practice, TTT,
lessons, competition participation/results, and child coin requests/purchases
must be connected to authoritative server records and payment workflows before
those capabilities can be described as complete.

## clinic-security-notifications

The authenticated `clinic-security-notifications` function provides the enrolled account owner's private in-app security inbox and one-tap reporting. The owner sees only the affected Clinic ID, failed-attempt count, lockout status, and timestamp. The owner never receives or sees the attempted person's phone number or email address. Tapping **Report to Admin** sends the selected alert directly to the private administrator report queue without requiring a message or form.

A Supabase-confirmed phone number is retained as verified. If no confirmed phone exists, the service may retain the phone entered in the attempted user's profile and clearly labels it unverified in the administrator queue. The owner never sees either value. The report queue endpoint checks the caller's `user_roles` and permits only global Directors, Leads, and Admins (role with `branch_id IS NULL`) to view the attempted phone and its verification status. The owner endpoint does not select or return either field. The report queue and contact details are server-only, with no direct authenticated-table access. The administrator queue refreshes while open and provides a tap-to-call link. This workflow depends on migrations `20261204002000_clinic_security_login_alerts.sql` and `20261204002100_clinic_security_owner_reports.sql`.

The function is an authenticated in-app inbox/report workflow, not a native push or email delivery service. No SMS is used. Phone details are only available when Supabase Auth confirms the attempted identity's phone number; otherwise the admin report explicitly shows that no verified phone number was available. A mismatched Google identity is recorded through a separate throttled alert path and does not increment or trigger the victim account's PIN lockout. Wrong PIN attempts continue to use the five-attempt/15-minute account lockout.

## Phone PIN family linking and parent coin requests

The phone PIN account flow supports separate parent and student Clinic accounts
that share one household phone number. Each person has a separate Auth identity,
Clinic ID, PIN hash, and account data. When a phone+PIN pair identifies more
than one account, sign-in requires the person's Clinic ID to disambiguate.

The authenticated `clinic-family-links` function lets a signed-in student add,
change, or remove a parent's phone number. The server links only to an active
parent account matching that number. Parents can list their linked children;
the function returns the currently server-backed practice, points, and coin
summary only. TTT completion, watched lessons, and competition records still
need server-side activity integration before they can be shown authoritatively.

The authenticated `clinic-parent-coin-requests` function supports student
requests, parent inbox listing, parent acknowledgement/decline, and student
cancellation. It records a request only. It does not charge a parent, initiate
Paystack, or credit the child's wallet. Those steps must be completed by a
separately verified payment flow that credits the child's wallet atomically.

Related source migrations:
- `20261204002600_parent_child_links.sql`
- `20261204002700_parent_coin_requests.sql`

Both migrations and the new function are source-only until separately reviewed,
approved, applied, and deployed. Keep service-role credentials inside Edge
Functions; never expose them to the client.
