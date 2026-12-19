drop policy if exists "Care participants read voice notes" on storage.objects;
create policy "Care participants read voice notes" on storage.objects for select to authenticated using (
 bucket_id='mc-chat-voice' and exists(select 1 from public.mc_counseling_requests r where r.id::text=(storage.foldername(name))[1]
 and (r.user_id=(select auth.uid()) or exists(select 1 from public.mc_clinic_identity_links l join public.mc_clinic_accounts a on a.clinic_id=l.clinic_id where l.user_id=(select auth.uid()) and lower(a.account_role) in ('director','manager','admin','lead','lead_admin')))
 and (r.voice_path=name or r.staff_voice_path=name))
);
drop policy if exists "Care participants upload voice notes" on storage.objects;
create policy "Care participants upload voice notes" on storage.objects for insert to authenticated with check (
 bucket_id='mc-chat-voice' and (storage.foldername(name))[2]=(select auth.uid())::text
 and exists(select 1 from public.mc_counseling_requests r where r.id::text=(storage.foldername(name))[1]
 and (r.user_id=(select auth.uid()) or exists(select 1 from public.mc_clinic_identity_links l join public.mc_clinic_accounts a on a.clinic_id=l.clinic_id where l.user_id=(select auth.uid()) and lower(a.account_role) in ('director','manager','admin','lead','lead_admin'))))
);
