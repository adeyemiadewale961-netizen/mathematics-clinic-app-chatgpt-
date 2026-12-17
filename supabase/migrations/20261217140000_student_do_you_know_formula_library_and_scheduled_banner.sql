-- Mathematics Clinic student knowledge pop-ups, formula library and scheduled home banner.
create table if not exists public.mc_clinic_formulas (
  id text primary key check (id ~ '^FM-[0-9]{3,}$'),
  section_number smallint not null check (section_number between 1 and 7),
  section_title text not null,
  topic text not null,
  subtopic text,
  title text not null,
  expression text not null,
  explanation text,
  active boolean not null default true,
  show_in_banner boolean not null default true,
  sort_order integer not null default 0,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.mc_clinic_formulas enable row level security;
revoke all on public.mc_clinic_formulas from public, anon;
grant select on public.mc_clinic_formulas to authenticated;
drop policy if exists mc_clinic_formulas_read_active on public.mc_clinic_formulas;
create policy mc_clinic_formulas_read_active on public.mc_clinic_formulas for select to authenticated using (active);
drop policy if exists mc_clinic_formulas_staff_manage on public.mc_clinic_formulas;
create policy mc_clinic_formulas_staff_manage on public.mc_clinic_formulas for all to authenticated
 using (public.mc_current_user_has_role(array['director','lead','lead_admin']::text[]))
 with check (public.mc_current_user_has_role(array['director','lead','lead_admin']::text[]));

alter table public.mc_motivational_messages
 add column if not exists message_type text not null default 'motivation',
 add column if not exists audience_roles text[] not null default array['student','teacher','parent']::text[],
 add column if not exists academic_levels smallint[] not null default array[1,2,3]::smallint[],
 add column if not exists display_seconds integer not null default 8,
 add column if not exists schedule_mode text not null default 'anytime',
 add column if not exists priority integer not null default 0;
alter table public.mc_motivational_messages
 add constraint mc_motivational_messages_type_check check (message_type in ('motivation','notification')),
 add constraint mc_motivational_messages_schedule_check check (schedule_mode in ('anytime','scheduled')),
 add constraint mc_motivational_messages_duration_check check (display_seconds between 3 and 300);
create index if not exists mc_motivational_messages_schedule_idx on public.mc_motivational_messages(active,schedule_mode,starts_at,ends_at,priority desc);

create table if not exists public.mc_do_you_know_items (
 id uuid primary key default gen_random_uuid(),
 title text not null default 'Do You Know?',
 body text not null check (length(btrim(body)) between 5 and 2000),
 explanation text,
 audience_roles text[] not null default array['student']::text[],
 academic_levels smallint[] not null default array[1,2,3]::smallint[],
 active boolean not null default true,
 starts_at timestamptz,
 ends_at timestamptz,
 priority integer not null default 0,
 created_by uuid references auth.users(id),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 check (ends_at is null or starts_at is null or ends_at > starts_at)
);
alter table public.mc_do_you_know_items enable row level security;
revoke all on public.mc_do_you_know_items from public, anon;
grant select on public.mc_do_you_know_items to authenticated;
drop policy if exists mc_do_you_know_read_active on public.mc_do_you_know_items;
create policy mc_do_you_know_read_active on public.mc_do_you_know_items for select to authenticated
 using (active and (starts_at is null or starts_at <= now()) and (ends_at is null or ends_at > now()));
drop policy if exists mc_do_you_know_staff_manage on public.mc_do_you_know_items;
create policy mc_do_you_know_staff_manage on public.mc_do_you_know_items for all to authenticated
 using (public.mc_current_user_has_role(array['director','lead','lead_admin']::text[]))
 with check (public.mc_current_user_has_role(array['director','lead','lead_admin']::text[]));

insert into public.mc_clinic_formulas
(id,section_number,section_title,topic,subtopic,title,expression,explanation,sort_order) values
('FM-001',2,'Algebra','Quadratic Equations','Quadratic formula','Quadratic formula','x = (-b ± √(b² − 4ac)) / 2a','For ax² + bx + c = 0, where a ≠ 0.',1),
('FM-002',2,'Algebra','Quadratic Equations','Quadratic formula','Discriminant','Δ = b² − 4ac','Δ determines the nature of the roots of a quadratic equation.',2),
('FM-003',2,'Algebra','Sequences and Series','Arithmetic progression (AP)','nth term of an AP','Tₙ = a + (n − 1)d','a is the first term and d is the common difference.',3),
('FM-004',2,'Algebra','Sequences and Series','Arithmetic progression (AP)','Sum of an AP','Sₙ = n/2 [2a + (n − 1)d]','Sum of the first n terms of an arithmetic progression.',4),
('FM-005',2,'Algebra','Sequences and Series','Geometric progression (GP)','Sum of a finite GP','Sₙ = a(1 − rⁿ)/(1 − r), r ≠ 1','a is the first term and r is the common ratio.',5),
('FM-006',3,'Trigonometry','Sine and Cosine Rules for Any Triangle','Sine rule','Sine rule','a/sin A = b/sin B = c/sin C','Use for a triangle when a side and its opposite angle are related.',6),
('FM-007',3,'Trigonometry','Sine and Cosine Rules for Any Triangle','Cosine rule','Cosine rule','c² = a² + b² − 2ab cos C','Use to find a side or angle in a non-right-angled triangle.',7),
('FM-008',3,'Trigonometry','Area of a Triangle Using Trigonometry','Area formula','Area of a triangle','A = ½ab sin C','a and b are two sides and C is the included angle.',8),
('FM-009',4,'Geometry and Mensuration','Mensuration of Plane Figures','Circle','Area of a circle','A = πr²','r is the radius of the circle.',9),
('FM-010',4,'Geometry and Mensuration','Mensuration of Plane Figures','Circle','Circumference of a circle','C = 2πr = πd','r is the radius and d is the diameter.',10),
('FM-011',4,'Geometry and Mensuration','Mensuration of Solids','Cylinder','Volume of a cylinder','V = πr²h','r is the base radius and h is the perpendicular height.',11),
('FM-012',5,'Statistics and Probability','Measures of Central Tendency and Dispersion (Basic)','Ungrouped data','Arithmetic mean (ungrouped data)','x̄ = Σx / n','Add all observations and divide by the number of observations.',12),
('FM-013',5,'Statistics and Probability','Measures of Central Tendency and Dispersion (Basic)','Grouped data','Arithmetic mean (grouped data)','x̄ = Σfx / Σf','x is the class midpoint and f is its frequency.',13),
('FM-014',5,'Statistics and Probability','Measures of Central Tendency and Dispersion (Basic)','Ungrouped data','Range','Range = Highest value − Lowest value','A simple measure of spread.',14),
('FM-015',5,'Statistics and Probability','Probability','Basic probability','Probability of an event','P(A) = Number of favourable outcomes / Total number of equally likely outcomes','The probability lies between 0 and 1.',15),
('FM-016',6,'Calculus — A-Level / Advanced Level','Differentiation','Power rule','Power rule of differentiation','d(xⁿ)/dx = nxⁿ⁻¹','For a constant index n.',16)
on conflict (id) do nothing;

insert into public.mc_do_you_know_items(title,body,explanation,audience_roles,academic_levels,priority) values
('Do You Know?','The quadratic formula can solve any quadratic equation that can be written as ax² + bx + c = 0, provided a is not zero.','x = (−b ± √(b² − 4ac)) / 2a',array['student'],array[3]::smallint[],10),
('Do You Know?','The average of ungrouped data is found by adding all the values and dividing by the number of values.','x̄ = Σx / n',array['student'],array[1,2,3]::smallint[],9),
('Do You Know?','For grouped data, the mean is calculated using the class midpoints multiplied by their frequencies.','x̄ = Σfx / Σf',array['student'],array[2,3]::smallint[],8),
('Do You Know?','The sum of the first n natural numbers can be calculated without adding them one by one.','S = n(n + 1) / 2',array['student'],array[1,2,3]::smallint[],7),
('Do You Know?','The angles inside every triangle add up to 180 degrees.','A + B + C = 180°',array['student'],array[1,2,3]::smallint[],6),
('Do You Know?','The circumference of a circle is the distance around its boundary.','C = 2πr',array['student'],array[1,2,3]::smallint[],5),
('Do You Know?','A prime number has exactly two positive factors: 1 and itself.','Examples: 2, 3, 5, 7, 11.',array['student'],array[1,2,3]::smallint[],4),
('Do You Know?','The gradient of a straight line measures how steep the line is.','m = (y₂ − y₁) / (x₂ − x₁)',array['student'],array[2,3]::smallint[],3),
('Do You Know?','The probability of an impossible event is zero, while the probability of a certain event is one.','0 ≤ P(A) ≤ 1',array['student'],array[1,2,3]::smallint[],2),
('Do You Know?','The sum of the interior angles of an n-sided polygon is (n − 2) × 180 degrees.','S = (n − 2) × 180°',array['student'],array[2,3]::smallint[],1)
on conflict do nothing;
