insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('mc-assignment-uploads','mc-assignment-uploads',false,10485760,array['image/jpeg','image/png','image/webp','application/pdf'])
on conflict(id) do update set public=false,file_size_limit=10485760,allowed_mime_types=excluded.allowed_mime_types;
alter table public.mc_assignment_orders add column if not exists attachment_paths text[] not null default '{}'::text[];
drop policy if exists "customers upload private assignment attachments" on storage.objects;
create policy "customers upload private assignment attachments" on storage.objects
for insert to authenticated
with check(bucket_id='mc-assignment-uploads' and (storage.foldername(name))[1]=(select auth.uid())::text);
drop policy if exists "customers read own private assignment attachments" on storage.objects;
create policy "customers read own private assignment attachments" on storage.objects
for select to authenticated
using(bucket_id='mc-assignment-uploads' and (storage.foldername(name))[1]=(select auth.uid())::text);
