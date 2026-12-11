import { createClient } from "npm:@supabase/supabase-js@2";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
});
function hex(bytes: Uint8Array) { return [...bytes].map((value) => value.toString(16).padStart(2, "0")).join(""); }
function constantTimeEqual(a: string, b: string) { if (a.length !== b.length) return false; let diff = 0; for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i); return diff === 0; }
async function signatureFor(raw: string, secret: string) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-512" }, false, ["sign"]);
  return hex(new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(raw))));
}
Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const secret = Deno.env.get("PAYSTACK_SECRET_KEY"), url = Deno.env.get("SUPABASE_URL"), service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!secret || !url || !service) return json({ error: "Webhook configuration is incomplete" }, 503);
  try {
    const raw = await req.text(), supplied = req.headers.get("x-paystack-signature") ?? "", expected = await signatureFor(raw, secret);
    if (!/^[a-f0-9]{128}$/i.test(supplied) || !constantTimeEqual(supplied.toLowerCase(), expected)) return json({ error: "Invalid webhook signature" }, 401);
    const event = JSON.parse(raw) as { event?: string; data?: { reference?: string; status?: string; amount?: number; currency?: string; id?: number; paid_at?: string } };
    if (["transfer.success","transfer.failed","transfer.reversed"].includes(String(event.event))) {
      const transferReference = event.data?.reference;
      if (!transferReference || event.data?.currency !== "NGN" || !Number.isSafeInteger(event.data.amount)) return json({ error: "Malformed transfer event" }, 400);
      const vr = await fetch(`https://api.paystack.co/transfer/verify/${encodeURIComponent(transferReference)}`, { headers: { Authorization: `Bearer ${secret}` } });
      const v = await vr.json().catch(() => null);
      if (!vr.ok || v?.status !== true || v?.data?.reference !== transferReference || v?.data?.currency !== "NGN" || v?.data?.amount !== event.data.amount) return json({ error: "Paystack transfer verification failed" }, 400);
      const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
      const status = event.event === "transfer.success" ? "success" : event.event === "transfer.reversed" ? "reversed" : "failed";
      const { data: item, error: ie } = await admin.from("mc_payroll_items").update({
        status, paystack_transfer_code: v.data.transfer_code ?? null,
        failure_reason: status === "failed" ? "Paystack reported that this salary transfer failed." : status === "reversed" ? "Paystack reversed this salary transfer." : null,
        paid_at: status === "success" ? new Date().toISOString() : null, updated_at: new Date().toISOString()
      }).eq("paystack_reference", transferReference).select("id,payroll_run_id").maybeSingle();
      if (ie) throw ie;
      if (item) {
        const { data: items, error: le } = await admin.from("mc_payroll_items").select("status").eq("payroll_run_id", item.payroll_run_id);
        if (le) throw le;
        const states = (items ?? []).map((x: {status:string}) => x.status), successes = states.filter((x:string)=>x==="success").length, queued = states.filter((x:string)=>x==="queued"||x==="pending").length, failed = states.filter((x:string)=>x==="failed"||x==="reversed").length;
        const runStatus = queued > 0 ? "processing" : successes === states.length ? "paid" : successes > 0 ? "partial" : failed > 0 ? "failed" : "partial";
        await admin.from("mc_payroll_runs").update({ status: runStatus, completed_at: queued ? null : new Date().toISOString(), updated_at: new Date().toISOString() }).eq("id", item.payroll_run_id);
      }
      return json({ received: true, transfer_status: status, payroll_item_updated: Boolean(item) });
    }
    if (event.event !== "charge.success") return json({ received: true, ignored: true });
    const ref = event.data?.reference;
    if (!ref || event.data?.status !== "success" || !Number.isSafeInteger(event.data.amount) || typeof event.data.id !== "number" || event.data.currency !== "NGN") return json({ error: "Malformed successful charge event" }, 400);
    const vr = await fetch(`https://api.paystack.co/transaction/verify/${encodeURIComponent(ref)}`, { headers: { Authorization: `Bearer ${secret}` } });
    const v = await vr.json().catch(() => null);
    if (!vr.ok || v?.status !== true || v?.data?.status !== "success" || v.data.reference !== ref || v.data.currency !== "NGN" || v.data.amount !== event.data.amount || v.data.id !== event.data.id) return json({ error: "Paystack transaction verification failed" }, 400);
    const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: assignment, error: assignmentError } = await admin.from("mc_assignment_orders").select("id,amount_kobo,status").eq("payment_reference", ref).maybeSingle();
    if (assignmentError) throw assignmentError;
    if (assignment) {
      if (assignment.amount_kobo !== v.data.amount) return json({ error: "Assignment payment amount mismatch" }, 409);
      if (["paid","queued","assigned","in_progress","review","completed"].includes(assignment.status)) return json({ received: true, assignment_already_processed: true });
      if (assignment.status !== "payment_pending") return json({ error: "Assignment order is not awaiting payment" }, 409);
      const { data: updated, error: updateError } = await admin.from("mc_assignment_orders").update({
        status: "paid", gateway_transaction_id: String(v.data.id), paid_at: v.data.paid_at ?? new Date().toISOString(), updated_at: new Date().toISOString()
      }).eq("id", assignment.id).eq("status", "payment_pending").select("id,status").maybeSingle();
      if (updateError) throw updateError;
      return json({ received: true, assignment_order: updated ?? { id: assignment.id, status: "paid" } });
    }
    const { data, error } = await admin.rpc("mc_complete_paystack_payment", {
      p_reference: ref, p_amount_kobo: v.data.amount, p_currency: v.data.currency,
      p_gateway_transaction_id: String(v.data.id), p_gateway_paid_at: v.data.paid_at ?? null,
    });
    if (error) throw error;
    return json({ received: true, result: data });
  } catch (error) { console.error("paystack webhook:", error); return json({ error: "Webhook processing failed; Paystack may retry." }, 500); }
});
