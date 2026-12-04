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
