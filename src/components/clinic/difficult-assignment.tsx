import { useEffect, useState } from "react";
import { BookOpen, Video, Radio, Lock } from "lucide-react";
import { Btn, Card, Field, Area } from "@/components/clinic/chrome";
import { useClinic } from "@/lib/clinic/store";
import { supabase } from "@/lib/auth/supabase-client";

type Service = "picture" | "recorded_video" | "live";
type Price = { service_type: Service; amount_kobo: number; currency: string; enabled: boolean };
type Child = { user_id: string; full_name: string; academic_level: number | null };

export function DifficultAssignmentScreen() {
  const me = useClinic((state) => state.me());
  const [service, setService] = useState<Service>("picture");
  const [question, setQuestion] = useState("");
  const [level, setLevel] = useState<1 | 2 | 3>(me?.level ?? 1);
  const [prices, setPrices] = useState<Price[]>([]);
  const [children, setChildren] = useState<Child[]>([]);
  const [learnerId, setLearnerId] = useState("");
  const [consent, setConsent] = useState(false);
  const [slotOne, setSlotOne] = useState("");
  const [slotTwo, setSlotTwo] = useState("");
  const [ordersOpen, setOrdersOpen] = useState(false);
  const [busy, setBusy] = useState(true);
  const [message, setMessage] = useState("");
  useEffect(() => {
    let live = true;
    void (async () => {
      if (!supabase) { if (live) setBusy(false); return; }
      try {
        const [{ data: priceRows }, status, linked] = await Promise.all([
          supabase.from("mc_assignment_service_prices").select("service_type,amount_kobo,currency,enabled"),
          supabase.functions.invoke("assignment-orders", { body: { action: "portal_status" } }),
          me?.role === "parent" ? supabase.functions.invoke("assignment-orders", { body: { action: "list_linked_children" } }) : Promise.resolve({ data: { children: [] }, error: null }),
        ]);
        if (!live) return;
        setPrices((priceRows ?? []) as Price[]);
        setOrdersOpen(Boolean(status.data?.orders_open));
        if (linked.error) throw linked.error;
        const list = (linked.data?.children ?? []) as Child[];
        setChildren(list);
        if (list.length) { setLearnerId(list[0]!.user_id); setLevel((list[0]!.academic_level ?? me?.level ?? 1) as 1 | 2 | 3); }
      } catch (error) { if (live) setMessage(error instanceof Error ? error.message : "The service information could not be loaded."); }
      finally { if (live) setBusy(false); }
    })();
    return () => { live = false; };
  }, [me?.id, me?.role]);
  const price = prices.find((row) => row.service_type === service);
  const amount = price ? `₦${(price.amount_kobo / 100).toLocaleString("en-NG")}` : "Price unavailable";
  const options = [
    { id: "picture" as const, title: "Written Solution", detail: "Submit your question and receive a written, step-by-step solution.", icon: BookOpen },
    { id: "recorded_video" as const, title: "Video Solution", detail: "Receive a recorded explanation of how to solve the question.", icon: Video },
    { id: "live" as const, title: "Interactive Live Solution", detail: "Book a one-on-one live teaching session with an approved teacher.", icon: Radio },
  ];
  const submit = async () => {
    if (!supabase || !question.trim()) return;
    if (!ordersOpen) { setMessage("The order and payment service has not been released yet. No order or payment has been created."); return; }
    if (!consent) { setMessage("Confirm that you are an adult or have parent/guardian permission before continuing."); return; }
    if (me?.role === "parent" && !learnerId) { setMessage("Link a child account before submitting on a child’s behalf."); return; }
    if (service === "live" && (!slotOne || !slotTwo || slotOne === slotTwo)) { setMessage("Choose two different preferred time slots for a live session."); return; }
    setBusy(true); setMessage("");
    try {
      const preferredSlots = service === "live" ? [slotOne, slotTwo] : [];
      const { data, error } = await supabase.functions.invoke("assignment-orders", { body: { action: "create_order", service_type: service, question_text: question.trim(), level, preferred_slots: preferredSlots, submitter_attested: true, learner_user_id: me?.role === "parent" ? learnerId : undefined, minor_consent_confirmed: me?.role === "parent" } });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      const payment = await supabase.functions.invoke("assignment-orders", { body: { action: "initialize_payment", order_id: data.order.id } });
      if (payment.error) throw payment.error;
      if (payment.data?.error) throw new Error(payment.data.error);
      if (payment.data?.authorization_url) window.location.assign(payment.data.authorization_url);
    } catch (error) { setMessage(error instanceof Error ? error.message : "The order could not be submitted."); }
    finally { setBusy(false); }
  };
  if (!me) return null;
  return (
    <div className="space-y-3">
      <div><h2 className="font-display text-3xl text-navy">Submit Difficult Assignment</h2><p className="mt-1 text-sm text-muted">Send a mathematics question and choose how you want a teacher to help you.</p></div>
      {options.map((option) => { const Icon = option.icon; const selected = service === option.id; const row = prices.find((item) => item.service_type === option.id); return <button key={option.id} type="button" onClick={() => setService(option.id)} className={`w-full rounded-2xl border p-3 text-left ${selected ? "border-clinic bg-clinic/10" : "border-line bg-card"}`}><div className="flex items-start gap-3"><Icon className="mt-1 size-6 shrink-0 text-clinic"/><div className="min-w-0 flex-1"><div className="flex items-center justify-between gap-2"><p className="font-semibold">{option.title}</p><span className="text-sm font-bold">{row ? `₦${(row.amount_kobo/100).toLocaleString("en-NG")}` : "Price unavailable"}</span></div><p className="mt-1 text-xs text-muted">{option.detail}</p><p className="mt-1 text-[11px] font-semibold text-muted">{row?.enabled ? "Listed price · service configured" : "Currently unavailable"}</p></div></div></button>; })}
      <Card>
        <h3 className="font-semibold">Your question</h3>
        <p className="mt-1 text-xs text-muted">Type or paste the mathematics question here. Photo submission will be enabled when the secure private Google Drive upload route is released.</p>
        <Area className="mt-3" rows={5} value={question} onChange={(event) => setQuestion(event.target.value)} placeholder="Type your question, including any values or diagrams described in words…" aria-label="Mathematics question"/>
        {service === "live" ? <div className="mt-3 grid grid-cols-2 gap-2"><label className="text-xs font-semibold">Preferred slot 1<Field type="datetime-local" value={slotOne} onChange={(event)=>setSlotOne(event.target.value)} aria-label="First preferred live session slot"/></label><label className="text-xs font-semibold">Preferred slot 2<Field type="datetime-local" value={slotTwo} onChange={(event)=>setSlotTwo(event.target.value)} aria-label="Second preferred live session slot"/></label></div> : null}
        <label className="mt-3 block text-sm font-semibold">Academic level<select className="mt-1 min-h-11 w-full rounded-xl border border-line bg-card px-3" value={level} onChange={(event) => setLevel(Number(event.target.value) as 1|2|3)}><option value={1}>Level 1 · Primary</option><option value={2}>Level 2 · Junior Secondary</option><option value={3}>Level 3 · Senior Secondary</option></select></label>
        {me.role === "parent" ? <label className="mt-3 block text-sm font-semibold">Child<select className="mt-1 min-h-11 w-full rounded-xl border border-line bg-card px-3" value={learnerId} onChange={(event) => setLearnerId(event.target.value)}><option value="">Choose linked child</option>{children.map((child) => <option key={child.user_id} value={child.user_id}>{child.full_name}</option>)}</select></label> : null}
        <label className="mt-3 flex items-start gap-2 text-xs text-muted"><input className="mt-0.5" type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)}/><span>I confirm that I am an adult or have parent/guardian permission to submit this question and request the selected service.</span></label>
        {busy ? <p className="mt-3 text-xs text-muted">Checking service availability…</p> : null}
        {!ordersOpen ? <div className="mt-3 rounded-xl border border-line bg-mist p-3"><p className="flex items-center gap-2 text-sm font-semibold"><Lock className="size-4"/> Order intake is not open yet</p><p className="mt-1 text-xs text-muted">The secure payment and file-intake workflow is still disabled. You can review the three services and prepare your question, but this screen will not take payment or create an order.</p></div> : null}
        <Btn className="mt-3 w-full" disabled={busy || !ordersOpen || !question.trim() || !consent || (me.role === "parent" && !learnerId) || (service === "live" && (!slotOne || !slotTwo || slotOne === slotTwo))} onClick={() => void submit()}>Submit question · {amount}</Btn>
      </Card>
      {message ? <p role="status" className="rounded-xl bg-mist p-3 text-sm">{message}</p> : null}
    </div>
  );
}