drop function if exists public.mc_get_parent_child_dashboard();
create function public.mc_get_parent_child_dashboard()
returns table(
  child_user_id uuid, child_clinic_id text, child_name text, academic_level smallint,
  birth_year smallint, birth_month smallint, birth_day smallint, profile_photo_url text,
  assignment_total integer, assignment_submitted integer, assignment_reviewed integer,
  competition_entries integer, assignments jsonb, competition_history jsonb, recent_activity jsonb
)
language sql stable security definer set search_path=''
as $$
  select child_identity.user_id,child_account.clinic_id,child_account.full_name,child_account.academic_level,
    child_account.birth_year,child_account.birth_month,child_account.birth_day,child_account.profile_photo_url,
    coalesce(assignment_summary.total_count,0)::integer,coalesce(assignment_summary.submitted_count,0)::integer,
    coalesce(assignment_summary.reviewed_count,0)::integer,coalesce(competition_summary.entry_count,0)::integer,
    coalesce(assignment_summary.assignment_rows,'[]'::jsonb),coalesce(competition_summary.history_rows,'[]'::jsonb),
    coalesce(activity_summary.activity_rows,'[]'::jsonb)
  from public.mc_parent_child_links link
  join public.mc_clinic_auth_identities parent_identity
    on parent_identity.clinic_id=link.parent_clinic_id and parent_identity.user_id=auth.uid() and parent_identity.identity_kind='phone_pin'
  join public.mc_clinic_accounts parent_account
    on parent_account.clinic_id=link.parent_clinic_id and parent_account.account_role='parent' and parent_account.account_status='active'
  join public.mc_clinic_accounts child_account
    on child_account.clinic_id=link.child_clinic_id and child_account.account_role='student' and child_account.account_status='active'
  join public.mc_clinic_auth_identities child_identity
    on child_identity.clinic_id=child_account.clinic_id and child_identity.identity_kind='phone_pin'
  left join lateral (
    select count(*)::integer total_count,count(*) filter(where sub.id is not null)::integer submitted_count,
      count(*) filter(where sub.reviewed_at is not null)::integer reviewed_count,
      jsonb_agg(jsonb_build_object(
        'assignment_id',a.id,'title',a.title,'instructions',a.instructions,'due_at',a.due_at,'created_at',a.created_at,
        'submission_status',sub.status,'answer_text',sub.answer_text,'score',sub.score,'feedback',sub.feedback,
        'submitted_at',sub.submitted_at,'reviewed_at',sub.reviewed_at
      ) order by a.created_at desc) assignment_rows
    from public.mc_assignments a
    left join public.mc_assignment_submissions sub on sub.assignment_id=a.id and sub.student_user_id=child_identity.user_id
    where a.status='published' and a.level=child_account.academic_level
  ) assignment_summary on true
  left join lateral (
    select count(*)::integer entry_count,
      jsonb_agg(jsonb_build_object(
        'competition_title',c.title,'competition_tier',c.competition_tier,'competition_status',c.status,
        'stage_title',st.title,'stage_number',st.stage_number,'entry_status',ce.entry_status,
        'score',ce.score,'rank',ce.rank,'created_at',ce.created_at
      ) order by ce.created_at desc) history_rows
    from public.mc_competition_entries ce
    left join public.mc_competitions c on c.id=ce.competition_id
    left join public.mc_competition_stages st on st.id=ce.stage_id
    where ce.user_id=child_identity.user_id
  ) competition_summary on true
  left join lateral (
    select jsonb_agg(jsonb_build_object(
      'activity_type',recent.activity_type,'quantity',recent.quantity,'source_id',recent.source_id,
      'occurred_at',recent.occurred_at,'metadata',recent.metadata
    ) order by recent.occurred_at desc) activity_rows
    from (
      select la.activity_type,la.quantity,la.source_id,la.occurred_at,la.metadata
      from public.mc_learning_activity la where la.user_id=child_identity.user_id
      order by la.occurred_at desc limit 5
    ) recent
  ) activity_summary on true
  where auth.uid() is not null
  order by child_account.birth_year asc nulls last,child_account.birth_month asc nulls last,
    child_account.birth_day asc nulls last,child_account.full_name;
$$;
revoke all on function public.mc_get_parent_child_dashboard() from public,anon;
grant execute on function public.mc_get_parent_child_dashboard() to authenticated;
