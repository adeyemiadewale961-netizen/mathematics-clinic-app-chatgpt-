import { createClient } from "npm:@supabase/supabase-js@2";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
});
function hex(bytes: Uint8Array) {
  return [...bytes].map((value) => value.toString(16).padStart(2, "0")).join("");
}
function constantTimeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
async function signatureFor(raw: string, secret: string) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-512" }, false, ["sign"]);
  return hex(new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(raw))));
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const secret = Deno.env.get("PAYSTACK_SECRET_KEY");
  const url = Deno.env.get("SUPABASE_URL");
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!secret || !url || !service) return json({ error: "Webhook configuration is incomplete" }, 503);
  try {
    const raw = await req.text();
    const supplied = req.headers.get("x-paystack-signature") ?? "";
    const expected = await signatureFor(raw, secret);
    if (!/^[a-f0-9]{128}$/i.test(supplied) || !constantTimeEqual(supplied.toLowerCase(), expected)) {
      return json({ error: "Invalid webhook signature" }, 401);
    }
    const event = JSON.parse(raw) as { event?: string; data?: { reference?: string; status?: string; amount?: number; currency?: string; id?: number; paid_at?: string } };
    if (event.event !== "charge.success") return json({ received: true, ignored: true });
    const reference = event.data?.reference;
    if (!reference || event.data?.status !== "success" || !Number.isSafeInteger(event.data.amount) ||
        typeof event.data.id !== "number" || event.data.currency !== "NGN") {
      return json({ error: "Malformed successful charge event" }, 400);
    }
    const verification = await fetch(`https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`, {
      headers: { Authorization: `Bearer ${secret}` },
    });
    const verified = await verification.json().catch(() => null);
    if (!verification.ok || verified?.status !== true || verified?.data?.status !== "success" ||
        verified.data.reference !== reference || verified.data.currency !== "NGN" ||
        verified.data.amount !== event.data.amount || verified.data.id !== event.data.id) {
      return json({ error: "Paystack transaction verification failed" }, 400);
    }
    const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data, error } = await admin.rpc("mc_complete_paystack_payment", {
      p_reference: reference,
      p_amount_kobo: verified.data.amount,
      p_currency: verified.data.currency,
      p_gateway_transaction_id: String(verified.data.id),
      p_gateway_paid_at: verified.data.paid_at ?? null,
    });
    if (error) throw error;
    return json({ received: true, result: data });
  } catch (error) {
    console.error("paystack webhook:", error);
    return json({ error: "Webhook processing failed; Paystack may retry." }, 500);
  }
});