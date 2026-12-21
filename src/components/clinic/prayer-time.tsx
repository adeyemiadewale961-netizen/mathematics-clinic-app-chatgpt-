import { HandHeart, Play, Video } from "lucide-react";
import { Card } from "@/components/clinic/chrome";

/**
 * Prayer Time is intentionally an interface-only placeholder for now.
 * Do not connect YouTube, call Supabase Edge Functions, query tables, or
 * embed videos until the Director supplies the channel details and approves
 * the integration.
 */
export function PrayerTimeScreen() {
  return <div className="space-y-3">
    <div>
      <p className="text-xs font-bold uppercase tracking-wide text-clinic">Prayer Time</p>
      <h2 className="font-display text-3xl text-navy">Prayer video library</h2>
      <p className="mt-1 text-sm text-muted">A dedicated place for approved prayer and encouragement videos.</p>
    </div>
    <Card className="space-y-3">
      <div className="flex items-center gap-2">
        <HandHeart className="size-5 text-clinic" />
        <h3 className="font-semibold">Your daily prayer</h3>
      </div>
      <p className="text-sm text-muted">The prayer library is being prepared. No videos are being requested or loaded yet.</p>
      <div className="grid min-h-36 place-items-center rounded-xl border border-dashed border-line bg-paper p-5 text-center">
        <div className="space-y-2">
          <div className="mx-auto grid size-12 place-items-center rounded-full bg-card">
            <Video className="size-6 text-clinic" />
          </div>
          <p className="text-sm font-semibold">Video library coming soon</p>
          <p className="text-xs text-muted">Approved videos will appear here after the Director provides the channel information and authorizes the connection.</p>
        </div>
      </div>
      <div className="flex items-center gap-2 text-xs text-muted">
        <Play className="size-3.5" />
        Video playback is not connected yet.
      </div>
    </Card>
  </div>;
}
