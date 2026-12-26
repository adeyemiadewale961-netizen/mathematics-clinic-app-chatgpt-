create policy "Authenticated users can subscribe to clinic phone live rooms"
on realtime.messages
for select
to authenticated
using (
  extension = 'broadcast'
  and realtime.topic() like 'mc-phone-live-%'
);

create policy "Authenticated users can signal in clinic phone live rooms"
on realtime.messages
for insert
to authenticated
with check (
  extension = 'broadcast'
  and realtime.topic() like 'mc-phone-live-%'
);
