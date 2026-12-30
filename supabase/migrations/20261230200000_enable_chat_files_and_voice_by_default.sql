alter table public.mc_chat_room_settings alter column file_upload_enabled set default true;
alter table public.mc_chat_room_settings alter column voice_enabled set default true;
update public.mc_chat_room_settings set file_upload_enabled=true,voice_enabled=true,updated_at=now();