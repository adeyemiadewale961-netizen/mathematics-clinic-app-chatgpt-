drop index if exists public.mc_counseling_video_topics_unique_audience;
alter table public.mc_counseling_video_topics
  drop constraint if exists mc_counseling_video_topics_pkey;
alter table public.mc_counseling_video_topics
  add constraint mc_counseling_video_topics_pkey primary key(video_id,topic_key,audience_role);
