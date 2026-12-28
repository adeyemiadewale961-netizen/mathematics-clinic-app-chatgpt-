revoke execute on function public.mc_assert_chat_file_upload_allowed(text) from public, anon;
grant execute on function public.mc_assert_chat_file_upload_allowed(text) to authenticated;

revoke execute on function public.mc_set_chat_room_controls(text, boolean, boolean, boolean, text, time without time zone, time without time zone, boolean, boolean) from public, anon;
grant execute on function public.mc_set_chat_room_controls(text, boolean, boolean, boolean, text, time without time zone, time without time zone, boolean, boolean) to authenticated;
