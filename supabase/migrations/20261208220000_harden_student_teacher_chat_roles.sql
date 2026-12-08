create or replace function public.mc_enforce_student_teacher_question_only()
returns trigger language plpgsql security definer set search_path='' as $$
declare v_association text; v_role text;
begin
 select c.association_id into v_association from public.mc_conversations c where c.id::text=new.room_id;
 if v_association='student-teacher' then
   select a.account_role into v_role
   from public.mc_clinic_identity_links l join public.mc_clinic_accounts a on a.clinic_id=l.clinic_id
   where l.user_id=new.sender_user_id and a.account_status='active';
   if v_role not in ('student','teacher') then
     raise exception 'Only active students and teachers may post in the Student–Teacher Association' using errcode='42501';
   end if;
   if v_role='student' and (
     new.voice_path is not null
     or length(btrim(coalesce(new.body,'')))=0
     or position('?' in new.body)=0
   ) then
     raise exception 'Students may only post written questions in the Student–Teacher Association. Include a question mark.' using errcode='42501';
   end if;
 end if;
 return new;
end $$;
revoke all on function public.mc_enforce_student_teacher_question_only() from public,anon,authenticated;
