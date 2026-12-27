import { useEffect, useState } from "react";
import { GraduationCap, Lock, CalendarClock } from "lucide-react";
import { Btn, Card, Field, Area } from "@/components/clinic/chrome";
import { useClinic } from "@/lib/clinic/store";
import { supabase } from "@/lib/auth/supabase-client";

type Price = { amount_minor: number; currency_code: string; country_code: string | null; active: boolean; minor_unit: number };
type CurrencyOption = { currency_code: string; currency_name: string; minor_unit: number };
type Child = { clinic_id: string; user_id: string; full_name: string; academic_level: number | null };
type StudentPreview = { clinic_id: string; academic_level: number };

export function LivePrivateTutorialScreen() {
  const me = useClinic((state) => state.me());
  const [question, setQuestion] = useState("");
  const [lessonType, setLessonType] = useState<"online" | "home">("online");
  const [student, setStudent] = useState<StudentPreview | null>(null);
  const [lookingUp, setLookingUp] = useState(false);
  const [prices, setPrices] = useState<Price[]>([]);
  const [currencies, setCurrencies] = useState<CurrencyOption[]>([]);
  const [currencyCode, setCurrencyCode] = useState("NGN");
  const [children, setChildren] = useState<Child[]>([]);
  const [learnerClinicId, setLearnerClinicId] = useState("");
  const [consent, setConsent] = useState(false);
  const [slotOne, setSlotOne] = useState("");
  const [slotTwo, setSlotTwo] = useState("");
  const [ordersOpen, setOrdersOpen] = useState(false);
  const [busy, setBusy] = useState(true);
  const [message, setMessage] = useState("");

  useEffect(() => {
    let active = true;
    void (async () => {
      if (!supabase) { if (active) setBusy(false); return; }
      try {
        const [{ data: currencyRows }, status, linked] = await Promise.all([
          supabase.from("mc_currency_catalog").select("currency_code,currency_name,minor_unit").eq("enabled", true).eq("provider_supported", true).order("currency_name"),
          supabase.functions.invoke("assignment-orders", { body: { action: "portal_status" } }),
          me?.role === "parent" ? supabase.functions.invoke("assignment-orders", { body: { action: "list_linked_children" } }) : Promise.resolve({ data: { children: [] }, error: null }),
        ]);
        if (!active) return;
        const currencyList = (currencyRows ?? []) as CurrencyOption[];
        setCurrencies(currencyList);
        const codes = currencyList.map((item) => item.currency_code);
        const { data: priceRows, error: priceError } = codes.length ? await supabase.from("mc_service_prices")
          .select("amount_minor,currency_code,country_code,active").eq("service_key", "private_lesson_half_hour")
          .in("currency_code", codes).eq("active", true).is("effective_until", null) : { data: [], error: null };
        if (priceError) throw priceError;
        const priceList = (priceRows ?? []).map((item) => ({ ...item, minor_unit: currencyList.find((currency) => currency.currency_code === item.currency_code)?.minor_unit ?? 2 })) as Price[];
        setPrices(priceList);
        const preferredCurrency = currencyList.find((item) => item.currency_code === "NGN") ?? currencyList[0];
        if (preferredCurrency) setCurrencyCode(preferredCurrency.currency_code);
        setOrdersOpen(Boolean(status.data?.orders_open));
        if (linked.error) throw linked.error;
        const list = (linked.data?.children ?? []) as Child[];
        setChildren(list);
        if (list.length) {
          const first = list[0]!;
          setLearnerClinicId(first.clinic_id);
          if (first.academic_level && [1, 2, 3].includes(first.academic_level)) {
            setStudent({ clinic_id: first.clinic_id, academic_level: first.academic_level });
          }
        }
      } catch (error) {
        if (active) setMessage(error instanceof Error ? error.message : "Live tutorial information could not be loaded.");
      } finally {
        if (active) setBusy(false);
      }
    })();
    return () => { active = false; };
  }, [me?.id, me?.role]);

  const price = prices.find((item) => item.currency_code === currencyCode && item.country_code === "NG") ?? prices.find((item) => item.currency_code === currencyCode && item.country_code === null) ?? null;
  const amount = price ? new Intl.NumberFormat(undefined, { style: "currency", currency: price.currency_code, minimumFractionDigits: price.minor_unit, maximumFractionDigits: price.minor_unit }).format(price.amount_minor / Math.pow(10, price.minor_unit)) : "Price unavailable";
  const lookupStudent = async () => {
    if (!supabase || !learnerClinicId.trim()) return;
    setLookingUp(true); setStudent(null); setMessage("");
    try {
      const { data, error } = await supabase.functions.invoke("assignment-orders", {
        body: { action: "lookup_student", learner_clinic_id: learnerClinicId.trim() },
      });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      const found = data?.student as StudentPreview | undefined;
      if (!found || !found.academic_level || ![1, 2, 3].includes(found.academic_level)) {
        throw new Error("This student account needs a valid academic level before a lesson can be requested. Please contact Mathematics Clinic.");
      }
      setStudent(found);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "The student could not be verified.");
    } finally {
      setLookingUp(false);
    }
  };

  const submit = async () => {
    if (!supabase || !question.trim() || !student) return;
    if (lessonType !== "online") { setMessage("Home lessons are temporarily unavailable. Please select an online lesson."); return; }
    if (!ordersOpen) { setMessage("Live Private Tutorial booking and checkout are not open yet. No booking or payment has been created."); return; }
    if (!consent) { setMessage("Confirm that you are an adult or have parent/guardian permission before continuing."); return; }
    if (!slotOne || !slotTwo || slotOne === slotTwo) { setMessage("Choose two different preferred time slots."); return; }
    setBusy(true); setMessage("");
    try {
      const { data, error } = await supabase.functions.invoke("assignment-orders", {
        body: {
          action: "create_order",
          service_type: "live",
          currency_code: currencyCode,
          country_code: "NG",
          question_text: question.trim(),
          level: student.academic_level,
          preferred_slots: [slotOne, slotTwo],
          submitter_attested: true,
          learner_clinic_id: student.clinic_id,
          minor_consent_confirmed: true,
        },
      });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      const payment = await supabase.functions.invoke("assignment-orders", { body: { action: "initialize_payment", order_id: data.order.id } });
      if (payment.error) throw payment.error;
      if (payment.data?.error) throw new Error(payment.data.error);
      if (payment.data?.authorization_url) window.location.assign(payment.data.authorization_url);
      else setMessage("Your request was created, but the checkout provider did not return a payment link. No payment has been confirmed. Please contact support with your request reference.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "The live tutorial booking could not be submitted.");
    } finally {
      setBusy(false);
    }
  };

  if (!me || (me.role !== "parent" && me.role !== "teacher")) return null;
  return (
    <div className="space-y-3">
      <div className="flex items-start gap-3">
        <div className="grid size-12 shrink-0 place-items-center rounded-2xl bg-clinic/10 text-clinic"><GraduationCap className="size-7" /></div>
        <div><h2 className="font-display text-3xl text-navy">Book an Online Private Lesson</h2><p className="mt-1 text-sm text-muted">{me.role === "teacher" ? "Sponsor an online lesson for any registered student using their Clinic ID." : "Book an online lesson for your child or sponsor a lesson for another registered student using their Clinic ID."} Choose two preferred times so the Clinic can arrange the session.</p></div>
      </div>
      <Card>
        <div className="flex items-center gap-2"><CalendarClock className="size-5 text-clinic"/><h3 className="font-semibold">Request a private session</h3></div>
        <p className="mt-1 text-xs text-muted">Describe the topic or question you need help with. A tutor will use it to prepare for your session.</p>
        <Area className="mt-3" rows={5} value={question} onChange={(event) => setQuestion(event.target.value)} placeholder="Enter the mathematics topic or question you want the tutor to teach…" aria-label="Live tutorial topic or question"/>
        <label className="mt-3 block text-sm font-semibold">Lesson type<select className="mt-1 min-h-11 w-full rounded-xl border border-line bg-card px-3" value={lessonType} onChange={(event) => setLessonType(event.target.value as "online" | "home")} aria-label="Choose lesson type"><option value="online">Online lesson · Available</option><option value="home" disabled>Home lesson · Temporarily unavailable</option></select><span className="mt-1 block text-xs font-normal text-muted">Home lessons are switched off for now. Online lessons are the only option currently available.</span></label>
        <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
          <label className="text-xs font-semibold">First preferred date and time<Field type="datetime-local" value={slotOne} onChange={(event) => setSlotOne(event.target.value)} aria-label="First preferred tutorial time"/></label>
          <label className="text-xs font-semibold">Second preferred date and time<Field type="datetime-local" value={slotTwo} onChange={(event) => setSlotTwo(event.target.value)} aria-label="Second preferred tutorial time"/></label>
        </div>
        {me.role === "parent" && children.length ? <label className="mt-3 block text-sm font-semibold">Or choose one of your linked children<select className="mt-1 min-h-11 w-full rounded-xl border border-line bg-card px-3" value={learnerClinicId} onChange={(event) => { setLearnerClinicId(event.target.value); const selected = children.find((child) => child.clinic_id === event.target.value); setStudent(selected && selected.academic_level ? { clinic_id: selected.clinic_id, academic_level: selected.academic_level } : null); }}><option value="">Choose linked child</option>{children.map((child) => <option key={child.clinic_id} value={child.clinic_id}>{child.full_name} · {child.clinic_id}</option>)}</select></label> : null}
        <label className="mt-3 block text-sm font-semibold">Student Clinic ID<Field className="mt-1" value={learnerClinicId} onChange={(event) => { setLearnerClinicId(event.target.value.toUpperCase()); setStudent(null); }} placeholder="Enter the student's MCS number" aria-label="Student Clinic ID"/></label>
        <Btn className="mt-2 w-full" tone="ghost" disabled={lookingUp || !learnerClinicId.trim()} onClick={() => void lookupStudent()}>{lookingUp ? "Verifying student…" : "Verify student"}</Btn>
        {student ? <div className="mt-2 rounded-xl border border-line bg-mist p-3"><p className="text-sm font-semibold">Student ID verified</p><p className="text-xs text-muted">{student.clinic_id} · {student.academic_level === 1 ? "Primary School" : student.academic_level === 2 ? "Junior Secondary" : "Senior Secondary"}</p></div> : null}
        <label className="mt-3 flex items-start gap-2 text-xs text-muted"><input className="mt-0.5" type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)}/><span>I confirm that I am the student's parent/guardian or have permission from the student's parent/guardian to request this lesson.</span></label>
        {currencies.length > 1 ? <label className="mt-3 block text-sm font-semibold">Currency
          <select className="mt-1 w-full rounded-xl border border-line bg-card p-3 text-sm" value={currencyCode} onChange={(event) => setCurrencyCode(event.target.value)}>
            {currencies.map((item) => <option key={item.currency_code} value={item.currency_code}>{item.currency_code} — {item.currency_name}</option>)}
          </select>
        </label> : null}
        <div className="mt-3 rounded-xl border border-line bg-mist p-3">
          <p className="flex items-center gap-2 text-sm font-semibold"><Lock className="size-4"/> Booking and payment status</p>
          <p className="mt-1 text-xs text-muted">`Configured price per 30-minute session: ${amount}.`</p>
          <p className="mt-2 text-xs text-muted">The checkout is kept behind the server payment endpoint so Paystack or another approved payment provider can be connected without changing the tutorial booking screen. A successful redirect alone is not proof of payment; the server must confirm the transaction.</p>
        </div>
        {busy ? <p className="mt-3 text-xs text-muted">Checking tutorial availability…</p> : null}
        <Btn className="mt-3 w-full" disabled={busy || !ordersOpen || !price?.active || !question.trim() || !consent || !slotOne || !slotTwo || slotOne === slotTwo || !student} onClick={() => void submit()}>Request Online Private Lesson · {amount}</Btn>
      </Card>
      {message ? <p role="status" className="rounded-xl bg-mist p-3 text-sm">{message}</p> : null}
    </div>
  );
}
