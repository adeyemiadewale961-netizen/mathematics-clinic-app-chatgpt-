import { useState } from "react";
import { Btn } from "@/components/clinic/chrome";
import { useClinic } from "@/lib/clinic/store";
import { supabase } from "@/lib/auth/supabase-client";

type FeedbackTarget = "recorded_video" | "lesson" | "section";
export function CustomerContentFeedback({ targetType, targetKey, label = "Share your feedback" }: { targetType: FeedbackTarget; targetKey: string; label?: string }) {
  const me = useClinic((s) => s.me());
  const [value,setValue]=useState("");
  const [busy,setBusy]=useState(false);
  const [sent,setSent]=useState(false);
  const [error,setError]=useState("");
  if(!me||!targetKey)return null;
  const submit=async()=>{
    if(!supabase)return;
    const feedback=value.trim();
    if(feedback.length<3){setError("Please type a little feedback first.");return;}
    setBusy(true);setError("");
    const {error:saveError}=await supabase.from("mc_customer_feedback").upsert({
      customer_user_id:me.id,target_type:targetType,target_key:targetKey,feedback_text:feedback
    },{onConflict:"customer_user_id,target_type,target_key"});
    if(saveError)setError("Feedback could not be sent. Please try again.");
    else{setSent(true);setValue("");}
    setBusy(false);
  };
  return <div className="rounded-xl border border-line p-3">
    <p className="text-sm font-semibold">{label}</p>
    {sent?<p role="status" className="mt-1 text-sm text-clinic">Thank you. Your feedback has been received.</p>:<>
      <textarea className="mt-2 min-h-20 w-full rounded-xl border border-line bg-card p-3 text-sm" value={value} onChange={e=>setValue(e.target.value)} placeholder="Type your response here…"/>
      <Btn className="mt-2" disabled={busy||value.trim().length<3} onClick={()=>void submit()}>{busy?"Sending…":"Send feedback"}</Btn>
      {error?<p role="alert" className="mt-2 text-xs text-miss">{error}</p>:null}
    </>}
  </div>;
}
