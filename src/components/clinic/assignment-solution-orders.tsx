import { useCallback, useEffect, useState } from "react";
import { BookOpen, RefreshCw } from "lucide-react";
import { Btn, Card } from "@/components/clinic/chrome";
import { useClinic } from "@/lib/clinic/store";
import { supabase } from "@/lib/auth/supabase-client";

type SolutionOrder = {
  id: string;
  service_type: "picture" | "recorded_video" | "live";
  amount_kobo: number;
  currency: "NGN";
  status: string;
  created_at: string;
  youtube_video_id: string | null;
  public_release_status: string;
};

const serviceNames: Record<SolutionOrder["service_type"], string> = {
  picture: "Picture solution",
  recorded_video: "Recorded video solution",
  live: "Interactive live solution",
};
const statusNames: Record<string, string> = {
  awaiting_payment: "Awaiting payment on the assignment website",
  payment_pending: "Payment verification pending",
  paid: "Payment verified",
  queued: "Waiting for teacher allocation",
  assigned: "Teacher assigned",
  in_progress: "Being prepared",
  review: "Under quality review",
  completed: "Solution ready",
  cancelled: "Cancelled",
  refunded: "Refunded",
  payment_failed: "Payment not completed",
};

export function AssignmentSolutionOrders() {
  const me = useClinic((s) => s.me());
  const [orders, setOrders] = useState<SolutionOrder[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const refresh = useCallback(async () => {
    if (!supabase || !me) {
      setMessage("Secure order history is not available right now.");
      return;
    }
    setBusy(true);
    setMessage("");
    const { data, error } = await supabase
      .from("mc_assignment_orders")
      .select("id,service_type,amount_kobo,currency,status,created_at,youtube_video_id,public_release_status")
      .eq("customer_user_id", me.id)
      .order("created_at", { ascending: false })
      .limit(30);
    if (error) {
      setMessage("Your assignment solution history could not be loaded. Please try again.");
      setOrders([]);
    } else {
      setOrders((data ?? []) as SolutionOrder[]);
    }
    setBusy(false);
  }, [me?.id]);
  useEffect(() => { void refresh(); }, [refresh]);

  if (!me || !["student", "parent"].includes(me.role)) return null;
  return (
    <div className="space-y-3">
      <div>
        <p className="text-xs font-semibold uppercase tracking-wide text-clinic">Student and parent service</p>
        <h2 className="font-display text-3xl text-navy">Assignment solutions</h2>
        <p className="mt-1 text-sm text-muted">Track picture, recorded-video and live-solution requests submitted through the separate Mathematics Clinic assignment website. This app view does not start an external payment.</p>
      </div>
      <Card>
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2"><BookOpen className="size-5 text-clinic"/><h3 className="font-semibold">My solution requests</h3></div>
          <Btn tone="ghost" disabled={busy} onClick={() => void refresh()}><RefreshCw className="mr-1 size-4"/>{busy ? "Loading…" : "Refresh"}</Btn>
        </div>
        {message ? <p role="status" className="mt-3 text-sm text-miss">{message}</p> : null}
        {!busy && !message && orders.length === 0 ? <p className="mt-3 text-sm text-muted">No solution requests are linked to this account yet. Orders submitted on the assignment website using this same email account will appear here.</p> : null}
        <div className="mt-2 space-y-2">
          {orders.map((order) => (
            <article key={order.id} className="rounded-xl border border-line p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-semibold">{serviceNames[order.service_type]}</p>
                <span className="rounded-full bg-mist px-2 py-1 text-xs font-semibold">{statusNames[order.status] ?? "Status update pending"}</span>
              </div>
              <p className="mt-1 text-xs text-muted">₦{(order.amount_kobo / 100).toLocaleString("en-NG")} · {new Date(order.created_at).toLocaleString("en-NG")}</p>
              {order.status === "completed" && order.youtube_video_id ? <p className="mt-2 text-sm text-clinic">Your solution is ready. Sign in to the Clinic lesson player to view the approved delivery.</p> : null}
              <p className="mt-1 text-xs text-muted">Reference: {order.id.slice(0, 8).toUpperCase()}</p>
            </article>
          ))}
        </div>
      </Card>
    </div>
  );
}
