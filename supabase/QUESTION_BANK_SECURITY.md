# Question Bank security design

This is the first database foundation for the owner-approved question-bank workflow. It is a migration file only; it has not been applied to Supabase.

## Required workflow

1. Manual entry, single-page scan, and multi-question scan create drafts. None may become student-visible merely because staff saved or bulk-saved it.
2. A staff member edits and submits each question for review. An authorised staff member explicitly approves or rejects it.
3. Scanned written working is kept in `mc_question_solutions`, separate from the question. It is never included in the question record or returned by the scan preview to students.
4. Staff can edit the written solution while it is draft or pending. It becomes eligible for release only after its own approval.
5. The Director's global `written_solutions_released` switch starts OFF. Even an approved written solution stays hidden until that switch is ON.
6. Written and video access are separate. A student needs a server-issued written grant plus an approved solution and the global release switch for written access. A video solution needs its own video grant; it does not depend on written-solution approval or the written-release switch.
7. A trusted Edge Function must verify coin balance/payment, atomically debit coins, and create the corresponding access grant. The browser cannot create grants or award itself access.
8. Review/audit events are written by trusted server code, not by a client-supplied actor ID.

## Database objects added

- `mc_question_bank`: question text, choices, exam metadata, provenance, and review status. Student SELECT is restricted to approved questions.
- `mc_question_solutions`: separate written solution and its independent review status. Student SELECT uses the secure written-access predicate.
- `mc_video_solutions`: video URL and coin price, separately controlled from written solutions.
- `mc_solution_access_grants`: server-issued per-student access grants. Authenticated clients can read only their own grants; they cannot insert or update grants.
- `mc_question_bank_settings`: one global written-solution release switch, default OFF.
- `mc_question_review_audit`: staff review audit, with no direct client write privileges.

## Important unfinished work

The existing React/Zustand Question Bank still keeps its question records and scan drafts in browser-local persisted state. Its scan prompt currently discards solution steps, and the manual-entry/save paths are not yet connected to these tables. This schema alone does not complete the feature.

Next implementation steps:
- Change Gemini extraction to return question data and a separate private written-solution draft.
- Added the authenticated `question-bank` Edge Function for creating/editing question drafts, submitting and reviewing questions, saving/submitting/reviewing written solutions, saving video-solution metadata, and toggling written release (global Director only). It is not deployed.
- Still add secure student solution retrieval and transactional coin debit + access-grant creation.
- Enforce the Director-only global release toggle on the server.
- Implement transactional coin debit + access grant creation for written and video solutions.
- Connect the staff Question Bank UI and student lesson UI to the Edge Functions; remove local-only authority.
- Add automated tests for student/staff RLS, draft invisibility, approval, global release OFF/ON, and separate written/video grants.

Do not apply the migration to a live database until the owner separately approves it.
