# Director and Lead Desk PIN access

The Global Director uses the existing Director Clinic PIN for both the Director Management Centre and the Lead Desk. The Global Director does not need a separate Lead Desk PIN and does not need the Lead Admin's PIN to perform Lead Desk work.

Each Lead Admin uses that administrator's own Clinic account PIN. Lead Admin credentials remain separate from the Global Director's credentials. A Lead Admin cannot use or change the Director's PIN.

The backend identifies the signed-in user from the verified Supabase Auth token and checks the user's global or branch-scoped role before unlocking. A Director entering the Lead Desk is recorded as the Director in the security audit. A Lead Admin is recorded as the Lead Admin. Failed attempts remain rate-limited and the protected desk automatically locks after two minutes of inactivity.

## Other Director security

The Director Centre PIN, the normal member sign-in credentials, and each Lead Admin's own PIN remain separate. The Director's private recovery checks and the separate Lead Desk recovery workflow do not grant Lead Admins authority over Director credentials. Do not put any PIN or private recovery answer in source code, logs, analytics, or chat.
