drop policy if exists "clip votes visible to members" on public.mc_video_clip_votes;
create policy "members can see only their own clip vote" on public.mc_video_clip_votes for select to authenticated
using(user_id=auth.uid() or public.mc_current_user_has_role(array['director','manager','admin','lead','lead_admin']));
create or replace function public.mc_list_video_clip_vote_counts()
returns table(clip_id uuid,vote_count bigint) language sql stable security definer set search_path = '' as $$
 select v.clip_id,count(*)::bigint from public.mc_video_clip_votes v
 join public.mc_video_clips c on c.id=v.clip_id
 where c.owner_user_id=auth.uid() or c.status in ('approved','uploaded')
  or public.mc_current_user_has_role(array['director','manager','admin','lead','lead_admin'])
 group by v.clip_id;
$$;
revoke all on function public.mc_list_video_clip_vote_counts() from public,anon;
grant execute on function public.mc_list_video_clip_vote_counts() to authenticated;
