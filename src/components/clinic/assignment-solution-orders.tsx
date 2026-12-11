import { useCallback, useEffect, useState } from "react";
import { BookOpen, RefreshCw } from "lucide-react";
import { Btn, Card } from "@/components/clinic/chrome";
import { useClinic } from "@/lib/clinic/store";
import { supabase } from "@/lib/auth/supabase-client";

type Delivery = { solution_text: string; submission_number: number; created_at: string; attachments: { path: string; preview_url: string | null }[] };
type SolutionOrder = {
  id: string;
  service_type: "picture" | "recorded_video" | "live";
  amount_kobo: number;
  currency: "NGN";
  status: string;
  service_status: string;
  payment_status: string;
  created_at: string;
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
  approved_pending_delivery: "Pending",
  completed: "Delivered",
  cancelled: "Cancelled",
  refunded: "Refunded",
  payment_failed: "Payment not completed",
};

export function AssignmentSolutionOrders() {
  const me = useClinic((s) => s.me());
  const [orders, setOrders] = useState<SolutionOrder[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [deliveries,setDeliveries]=useState<Record<string,Delivery>>({});
  const [deliveryBusy,setDeliveryBusy]=useState<Record<string,boolean>>({});
  const [deliveryErrors,setDeliveryErrors]=useState<Record<string,string>>({});
  const [feedbackDrafts,setFeedbackDrafts]=useState<Record<string,string>>({});
  const [feedbackSent,setFeedbackSent]=useState<Record<string,boolean>>({});
  const [feedbackBusy,setFeedbackBusy]=useState<Record<string,boolean>>({});
  const [feedbackErrors,setFeedbackErrors]=useState<Record<string,string>>({});
  const refresh = useCallback(async () => {
    if (!supabase || !me) {
      setMessage("Secure order history is not available right now.");
      return;
    }
    setBusy(true);
    setMessage("");
    const { data, error } = await supabase
      .from("mc_assignment_orders")
      .select("id,service_type,amount_kobo,currency,status,service_status,payment_status,created_at")
      .or(`customer_user_id.eq.${me.id},learner_user_id.eq.${me.id}`)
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
  const sendFeedback=async(order:SolutionOrder)=>{if(!supabase||!me)return;const value=(feedbackDrafts[order.id]??"").trim();if(value.length<3){setFeedbackErrors(v=>({...v,[order.id]:"Please enter a little feedback before sending."}));return;}setFeedbackBusy(v=>({...v,[order.id]:true}));setFeedbackErrors(v=>({...v,[order.id]:""}));const target_type=order.service_type==="live"?"live_session":order.service_type==="recorded_video"?"recorded_video":"assignment";const {error}=await supabase.from("mc_customer_feedback").upsert({customer_user_id:me.id,target_type,target_key:order.id,feedback_text:value},{onConflict:"customer_user_id,target_type,target_key"});if(error)setFeedbackErrors(v=>({...v,[order.id]:"Your feedback could not be sent. Please try again."}));else{setFeedbackSent(v=>({...v,[order.id]:true}));setFeedbackDrafts(v=>({...v,[order.id]:""}));}setFeedbackBusy(v=>({...v,[order.id]:false}));};
  const loadDelivery=async(orderId:string)=>{if(!supabase)return;setDeliveryBusy(v=>({...v,[orderId]:true}));setDeliveryErrors(v=>({...v,[orderId]:""}));try{const {data,error}=await supabase.functions.invoke("assignment-orders",{body:{action:"get_solution",order_id:orderId}});if(error)throw error;if(data?.error)throw new Error(data.error);setDeliveries(v=>({...v,[orderId]:data.solution as Delivery}));}catch(e){setDeliveryErrors(v=>({...v,[orderId]:e instanceof Error?e.message:"Approved solution could not be loaded."}));}finally{setDeliveryBusy(v=>({...v,[orderId]:false}));}};
  useEffect(() => { void refresh(); }, [refresh]);

  if (!me || !["student", "parent"].includes(me.role)) return null;
  return (
    <div className="space-y-3">
      <div>
        <p className="text-xs font-semibold uppercase tracking-wide text-clinic">Student and parent service</p>
        <h2 className="font-display text-3xl text-navy">Assignment solutions</h2>
        <p className="mt-1 text-sm text-muted">Track picture, recorded-video and live-solution requests associated with this account.</p>
      </div>
      <Card>
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2"><BookOpen className="size-5 text-clinic"/><h3 className="font-semibold">My solution requests</h3></div>
          <Btn tone="ghost" disabled={busy} onClick={() => void refresh()}><RefreshCw className="mr-1 size-4"/>{busy ? "Loading…" : "Refresh"}</Btn>
        </div>
        {message ? <p role="status" className="mt-3 text-sm text-miss">{message}</p> : null}
        {!busy && !message && orders.length === 0 ? <p className="mt-3 text-sm text-muted">No solution requests are linked to this account yet. Orders associated with this Clinic account will appear here.</p> : null}
        <div className="mt-2 space-y-2">
          {orders.map((order) => (
            <article key={order.id} className="rounded-xl border border-line p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-semibold">{serviceNames[order.service_type]}</p>
                <span className="rounded-full bg-mist px-2 py-1 text-xs font-semibold">{order.service_status === "delivered" ? "Delivered" : order.payment_status === "paid" ? "Pending" : (statusNames[order.status] ?? "Status update pending")}</span>
              </div>
              <p className="mt-1 text-xs text-muted">₦{(order.amount_kobo / 100).toLocaleString("en-NG")} · {new Date(order.created_at).toLocaleString("en-NG")}</p>
              <p className="mt-1 text-xs text-muted">Payment: {order.payment_status === "paid" ? "Confirmed" : order.payment_status === "refunded" ? "Refunded" : order.payment_status === "failed" ? "Failed" : "Awaiting confirmation"} · Service: {order.service_status === "delivered" ? "Delivered" : "Pending"}</p>
              {order.service_status === "delivered" ? <div className="mt-2"><p className="text-sm text-clinic">Your solution has been approved and is ready.</p><button type="button" className="mt-2 min-h-10 rounded-xl border border-line px-3 text-sm font-semibold" disabled={Boolean(deliveryBusy[order.id])} onClick={()=>void loadDelivery(order.id)}>{deliveryBusy[order.id]?"Loading secure solution…":deliveries[order.id]?"Refresh secure solution":"Open approved solution"}</button>{deliveryErrors[order.id]?<p role="alert" className="mt-2 text-xs text-miss">{deliveryErrors[order.id]}</p>:null}{deliveries[order.id]?<div className="mt-3 rounded-xl bg-mist p-3"><p className="text-xs font-semibold">Approved worked solution · #{deliveries[order.id].submission_number}</p><p className="mt-2 whitespace-pre-wrap text-sm">{deliveries[order.id].solution_text}</p>{deliveries[order.id].attachments.map((a,i)=>{if(!a.preview_url)return null;const path=a.path.toLowerCase();if(path.endsWith(".mp4"))return <div key={a.path} className="mt-3"><p className="mb-1 text-xs font-semibold">Recorded solution {i+1}</p><video controls playsInline preload="metadata" className="max-h-80 w-full rounded-xl" src={a.preview_url}/></div>;if(/\\.(jpg|jpeg|png|webp)$/.test(path))return <img key={a.path} src={a.preview_url} alt={"Worked solution "+(i+1)} className="mt-3 max-h-96 w-full rounded-xl object-contain"/>;return <a key={a.path} href={a.preview_url} target="_blank" rel="noreferrer" className="mt-2 block text-sm font-semibold text-clinic underline">Open solution document {i+1}</a>})}</div>:null}</div> : null}
              {order.service_status === "delivered" ? <div className="mt-3 rounded-xl border border-line p-3"><p className="text-sm font-semibold">Your feedback</p><p className="mt-1 text-xs text-muted">Save your delivered solution to your phone before sending feedback. Tell Mathematics Clinic how this solution or session went.</p>{feedbackSent[order.id]?<p role="status" className="mt-2 text-sm text-clinic">Thank you. Your feedback has been received.</p>:<><textarea className="mt-2 min-h-24 w-full rounded-xl border border-line bg-card p-3 text-sm" value={feedbackDrafts[order.id]??""} onChange={e=>setFeedbackDrafts(v=>({...v,[order.id]:e.target.value}))} placeholder="Type your feedback here…"/><button type="button" className="mt-2 min-h-10 rounded-xl bg-clinic px-4 text-sm font-semibold text-white" disabled={Boolean(feedbackBusy[order.id])||(feedbackDrafts[order.id]??"").trim().length<3} onClick={()=>void sendFeedback(order)}>{feedbackBusy[order.id]?"Sending…":"Send feedback"}</button>{feedbackErrors[order.id]?<p role="alert" className="mt-2 text-xs text-miss">{feedbackErrors[order.id]}</p>:null}</>}</div>:null}
              <p className="mt-1 text-xs text-muted">Reference: {order.id.slice(0, 8).toUpperCase()}</p>
            </article>
          ))}
        </div>
      </Card>
    </div>
  );
}
