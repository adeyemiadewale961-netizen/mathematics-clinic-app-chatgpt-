-- Allow the Director to delegate access to the private Director Gemini assistant.
insert into public.mc_admin_permission_catalog
  (permission_key,department_key,display_name,description,sensitive)
values
  ('operations_security.use_director_ai','operations_security','Use Director AI assistant','Use the private Director Gemini assistant for authorised management support.',true)
on conflict (permission_key) do update
set department_key=excluded.department_key,
    display_name=excluded.display_name,
    description=excluded.description,
    sensitive=excluded.sensitive;
