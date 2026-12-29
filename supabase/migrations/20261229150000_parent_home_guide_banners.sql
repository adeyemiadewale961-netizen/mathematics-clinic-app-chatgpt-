-- Parent home-board content: practical Mathematics Clinic guidance, not formulas.
-- Keep the existing shared home board; role-target its content and retain the advert pipeline.

-- Existing generic banners were shared with all three roles by default. Keep them for
-- students and teachers, while preserving any messages deliberately targeted to parents.
update public.mc_motivational_messages
set audience_roles = array['student','teacher']::text[],
    updated_at = now()
where audience_roles @> array['student','teacher','parent']::text[]
  and cardinality(audience_roles) = 3;

insert into public.mc_motivational_messages
  (message, message_type, audience_roles, academic_levels, display_seconds, schedule_mode, active, priority)
select v.message, 'motivation', array['parent']::text[], array[1,2,3]::smallint[], 10, 'anytime', true, 20
from (values
  (1, 'Do you know that your child needs to master multiplication tables? Your child can practise and improve with Mathematics Clinic.'),
  (2, 'Do you know that regular practice helps children become better at Mathematics? Encourage your child to practise often on Mathematics Clinic.'),
  (3, 'Do you know that Mathematics Clinic has video lessons for your child? Encourage your child to watch and learn.'),
  (4, 'Do you know that your child can access a wide range of lessons on Mathematics Clinic? There is always more to learn.'),
  (5, 'Do you know that children’s Mathematics competitions take place every Saturday? Encourage your child to participate and build confidence.'),
  (6, 'Do you know that learning Mathematics can be enjoyable? Mathematics Clinic makes learning more interactive.'),
  (7, 'Do you know that your child can learn at their own pace? Encourage them to revisit lessons until they understand.'),
  (8, 'Do you know that watching a lesson is not enough? Your child also needs to practise what they have learned.'),
  (9, 'Do you know that Mathematics Clinic provides different topics for learning? Encourage your child to explore the available topics.'),
  (10, 'Do you know that regular revision helps children remember what they learn? Make revision part of your child’s routine.'),
  (11, 'Do you know that consistent practice can improve your child’s confidence? Small daily efforts can make a big difference.'),
  (12, 'Do you know that Mathematics Clinic gives children opportunities to test their knowledge? Encourage your child to take part.'),
  (13, 'Do you know that your encouragement can improve your child’s confidence? Ask what they learned on Mathematics Clinic today.'),
  (14, 'Do you know that children also need to practise independently? Give your child time to explore and answer questions.'),
  (15, 'Do you know that Mathematics is useful in everyday life? Help your child discover its value through Mathematics Clinic.'),
  (16, 'Do you know that your child should not wait until examination time before studying? Encourage learning throughout the week.'),
  (17, 'Do you know that video explanations can help your child understand difficult topics? Encourage them to watch and follow along.'),
  (18, 'Do you know that making mistakes is part of learning? Encourage your child to try again rather than give up.'),
  (19, 'Do you know that Mathematics Clinic can help your child develop problem-solving skills? Encourage regular practice.'),
  (20, 'Do you know that Saturday competitions give children a chance to challenge themselves? Remind your child about the weekly competition.'),
  (21, 'Do you know that a strong Mathematics foundation begins with the basics? Help your child master counting and the four operations.'),
  (22, 'Do you know that children need both accuracy and speed in Mathematics? Encourage careful and regular practice.'),
  (23, 'Do you know that learning a little every day is better than rushing at the last minute? Make Mathematics Clinic part of the routine.'),
  (24, 'Do you know that parents play an important role in academic success? Your interest in your child’s learning matters.'),
  (25, 'Do you know that asking your child what they learned today can motivate them? Take a moment to talk about their lessons.'),
  (26, 'Do you know that Mathematics Clinic brings learning opportunities together in one app? Encourage your child to make good use of it.'),
  (27, 'Do you know that your child can revisit lessons when they need more explanation? Learning does not have to stop after one lesson.'),
  (28, 'Do you know that competitions can help children build confidence? Encourage your child to participate and do their best.'),
  (29, 'Do you know that your child’s progress depends on consistent effort? Support them with a regular study routine.'),
  (30, 'Do you know that Mathematics Clinic can make your child’s Mathematics journey more exciting? Explore the learning opportunities together.')
) as v(priority, message)
where not exists (
  select 1 from public.mc_motivational_messages existing
  where existing.message = v.message
    and existing.audience_roles = array['parent']::text[]
);
