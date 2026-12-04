# Supabase Edge Functions

## assign-role

A privileged role assignment endpoint. It:
- validates the caller's Supabase access token with Auth;
- checks that the caller already has the global Director role;
- refuses to assign the Director role through the public endpoint;
- writes the role assignment with the authenticated Director as assigner;
- writes an audit record and rolls back the assignment if audit logging fails.

The service-role key is read only from the Supabase Edge Function environment. It must never be placed in the Android app, browser bundle, or Git.

Deploy after applying the reviewed profile/role and audit migrations:

```sh
supabase functions deploy assign-role
```

The initial Director must be established separately through a trusted, one-time administrative bootstrap. Do not make the first account to sign up the Director automatically.
