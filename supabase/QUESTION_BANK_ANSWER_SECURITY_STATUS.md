# Question Bank answer-key security: implementation status

## Current status

This is a development-branch implementation note. It is not approval to apply migrations, deploy Edge Functions, or change production data.

The private answer-key migration is:
`supabase/migrations/20261204001500_private_question_answer_keys.sql`

It moves `correct_answer` from `mc_question_bank` into `mc_question_answers`, enables RLS, grants authenticated read access only through the staff policy, and prevents a question from being approved without a private answer key.

The staff Question Bank Edge Function was updated to read and write answer keys through the private table:
`supabase/functions/question-bank/index.ts`

Automated regression coverage was added:
`scripts/question-bank-answer-secrecy.test.mjs`

The workflow for commit `dbe39153d7790f481f0b8c990b0025e271a74c8f` passed build, type-check, automated tests, and lint.

## Important integration gap

The currently shipped React practice and scoring path still reads questions from the local Zustand store. In particular:

- `src/lib/clinic/store.ts` implements `saveBankQuestion` by writing to local state.
- The local `answer` action compares the learner's choice with `question.correct` in that same local state.
- `src/components/clinic/banktree.tsx` saves and edits questions through the local store.
- The new `question-bank` Edge Function is not yet called by those screens.
- The current app login is local-only, while the Edge Function requires a verified Supabase Auth bearer token.

Therefore, the new private table protects the Supabase database path, but it does not by itself protect answer values already bundled in or stored by the local client. Do not describe the complete student experience as server-secured until the integration below is finished.

## Required safe integration sequence

1. Preserve the current local login behavior until the account-auth migration has been explicitly designed and approved. Do not invent or silently create a Supabase session from a local PIN.
2. Add a student-facing server endpoint that returns only approved question prompts, options, and safe metadata. It must never return the correct answer.
3. Add server-side attempt submission and grading. The server must load the private answer key, calculate correctness, and return only the result needed by the learner. Never accept a client-supplied correct answer or score as authoritative.
4. Move the staff Question Bank create/edit/review screens to the authenticated Edge Function. Keep answer keys out of student payloads and ordinary question queries.
5. Migrate practice, competitions, and every other scoring path away from local `question.correct` comparisons before claiming answer secrecy.
6. Add tests for student payload redaction, server-side grading, forged score rejection, unauthorised staff actions, and regression coverage for every question-delivery path.
7. Only after review and explicit approval, apply migrations and deploy the required functions. Do not import local device data as authoritative without a separately approved reconciliation process.

## Safety boundary

Until steps 1–6 are complete, retain the existing app behavior only as a local/demo workflow and do not use it as a secure live examination or competition system. No production migration, deployment, merge, or data import is authorised by this note.


## Additional server-practice work (source only; not deployed)

The branch now also contains a staged `practice-session` Edge Function and
`mc_practice_attempts` migration. The function:
- verifies the Supabase Auth bearer token;
- requires that the Auth user is linked to an active, Director-approved
  Mathematics Clinic **student** account;
- returns approved question prompts/options without answer keys;
- stores each attempt and response on the server;
- grades answers inside a protected database function using the private answer
  table, rather than accepting a client-supplied score or correctness flag;
- returns the original result for duplicate submissions, including retries
  after the attempt has completed.

Typed browser helpers are available in `src/lib/clinic/server-practice.ts`.
They are intentionally not wired into the current local-PIN/Zustand practice
screens. The current local workflow therefore remains outside this server-side
protection until the Auth transition and screen integration are designed,
tested, and approved. No migration has been applied and no Edge Function has
been deployed.
