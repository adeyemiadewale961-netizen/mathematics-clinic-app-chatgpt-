import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const picker = await readFile(new URL("../src/components/clinic/lesson-admin.tsx", import.meta.url), "utf8");
const client = await readFile(new URL("../src/lib/clinic/youtube.ts", import.meta.url), "utf8");
const edge = await readFile(new URL("../supabase/functions/youtube-channel-videos/index.ts", import.meta.url), "utf8");
const config = await readFile(new URL("../supabase/config.toml", import.meta.url), "utf8");
const channelLoader = client.slice(client.indexOf("export async function loadDirectorYoutubeVideos"), client.indexOf("/** Search public YouTube videos"));

test("Director lesson desk browses channel uploads as thumbnail cards with search, preview and paging", () => {
  assert.match(picker, /Your YouTube channel/);
  assert.match(picker, /video\.thumbnail/);
  assert.match(picker, /Search your uploaded videos/);
  assert.match(picker, /youtube-nocookie\.com\/embed/);
  assert.match(picker, /Load more videos/);
  assert.match(picker, /chooseVideo/);
});

test("channel browser uses the server-side API key and Director-assigned manager access", () => {
  assert.doesNotMatch(channelLoader, /provider_token/);
  assert.match(client, /youtube-channel-videos/);
  assert.match(edge, /YOUTUBE_API_KEY/);
  assert.match(edge, /forHandle/);
  assert.match(edge, /mc_lesson_video_managers/);
  assert.match(edge, /playlistItems/);
  assert.match(edge, /relatedPlaylists\?\.uploads/);
  assert.match(edge, /user_roles/);
  assert.match(edge, /Director has not assigned YouTube lesson management/);
  assert.match(edge, /mathematicsclinicnigeria/);
  assert.match(config, /\[functions\.youtube-channel-videos\]\nverify_jwt = true/);
});
