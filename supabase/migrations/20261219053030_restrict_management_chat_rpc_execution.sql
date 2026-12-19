
revoke all on function public.mc_open_managers_association(text) from public,anon;
revoke all on function public.mc_list_managers_association_rooms() from public,anon;
revoke all on function public.mc_staff_chat_contacts() from public,anon;
revoke all on function public.mc_start_staff_direct_conversation(uuid) from public,anon;
revoke all on function public.mc_list_staff_chat_messages(uuid) from public,anon;
revoke all on function public.mc_send_staff_chat_message(uuid,text,text,integer,text) from public,anon;
revoke all on function public.mc_set_care_request_voice(uuid,text,integer) from public,anon;
grant execute on function public.mc_open_managers_association(text) to authenticated;
grant execute on function public.mc_list_managers_association_rooms() to authenticated;
grant execute on function public.mc_staff_chat_contacts() to authenticated;
grant execute on function public.mc_start_staff_direct_conversation(uuid) to authenticated;
grant execute on function public.mc_list_staff_chat_messages(uuid) to authenticated;
grant execute on function public.mc_send_staff_chat_message(uuid,text,text,integer,text) to authenticated;
grant execute on function public.mc_set_care_request_voice(uuid,text,integer) to authenticated;
