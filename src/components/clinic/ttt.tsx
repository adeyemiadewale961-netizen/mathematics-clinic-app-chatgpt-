import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CalendarDays, Check, ChevronDown, ChevronLeft, ChevronRight, Plus, Trash2, Volume2 } from "lucide-react";
import { supabase } from "@/lib/auth/supabase-client";
import { useClinic } from "@/lib/clinic/store";

type Slot = {
  id: string;
  user_id: string;
  day_of_week: number;
  hour_of_day: number;
  activity: string;
  subject: string | null;
  color: string;
  notes: string;
  completed_at: string | null;
  enabled: boolean;
  timezone: string;
};
type Child = { child_user_id: string; clinic_id: string; full_name: string; academic_level: number; academic_track: "Science" | "Commercial" | "Arts" | null };
type Prefs = { custom_activities: string[]; custom_subjects: Record<string, string[]> };
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const BASE_ACTIVITIES = ["Study", "Read", "Rest", "Sleep", "Wash", "School", "Work", "Exercise", "Eat", "Pray", "Chores", "Travel", "Class", "Break", "Practice", "Family time", "Free time"];
// Federal Ministry of Education / NERDC revised subject offerings, September 2025.
const PRIMARY_SUBJECTS = ["English Studies", "Mathematics", "Nigerian Languages", "Basic Science", "Basic Science and Technology", "Physical & Health Education", "Christian Religious Studies", "Islamic Studies", "Nigerian History", "Social and Citizenship Studies", "Cultural & Creative Arts", "Basic Digital Literacy", "Pre-vocational Studies", "French", "Arabic Language"];
const JUNIOR_SUBJECTS = ["English Studies", "Mathematics", "Nigerian Languages", "Intermediate Science", "Physical & Health Education", "Digital Technologies", "Christian Religious Studies", "Islamic Studies", "Nigerian History", "Social and Citizenship Studies", "Cultural & Creative Arts", "Trade Subject", "Solar Photovoltaic Installation and Maintenance", "Fashion Design and Garment Making", "Livestock Farming", "Beauty and Cosmetology", "Computer Hardware and GSM Repairs", "Horticulture and Crop Production", "Business Studies", "French", "Arabic Language"];
const SENIOR_CORE = ["English Language", "General Mathematics", "One Trade Subject", "Citizenship and Heritage Studies", "Digital Technologies"];
const SUBJECTS: Record<string, string[]> = {
  Science: [...SENIOR_CORE, "Biology", "Chemistry", "Physics", "Agriculture", "Further Mathematics", "Physical Education", "Health Education", "Foods & Nutrition", "Geography", "Technical Drawing"],
  Commercial: [...SENIOR_CORE, "Accounting", "Commerce", "Marketing", "Economics"],
  Arts: [...SENIOR_CORE, "Nigerian History", "Government", "Christian Religious Studies", "Islamic Studies", "One Nigerian Language", "French", "Arabic", "Visual Arts", "Music", "Literature in English", "Home Management", "Catering Craft"],
};
const COLORS = ["#2563eb", "#16a34a", "#9333ea", "#ea580c", "#db2777", "#0891b2", "#64748b", "#ca8a04"];
const EMPTY_PREFS: Prefs = { custom_activities: [], custom_subjects: { Basic: [], Science: [], Commercial: [], Arts: [] } };
const TTT_CACHE_PREFIX = "mc-ttt-cache:";
const TTT_QUEUE_PREFIX = "mc-ttt-pending:";
type TTTOfflineQueueItem = { kind: "slot"; action: "upsert" | "delete" | "done"; ownerId: string | null; values: { day_of_week: number; hour_of_day: number; activity?: string; subject?: string | null; color?: string; notes?: string; enabled?: boolean; timezone?: string; completed_at?: string | null } } | { kind: "prefs"; values: Prefs } | { kind: "response"; values: { day_of_week:number; hour_of_day:number; due_date:string; response:"yes"|"no"|"snooze" } };
type NativeAlarmBridge = {
  getAlarmSupport?: () => "ready" | "not_enabled" | "needs_exact_alarm" | "needs_notification_permission";
  requestExactAlarms?: () => unknown;
  requestNotificationPermission?: () => unknown;
  scheduleNotificationEx?: (id: string, optionsJson: string) => boolean;
  prepareNotificationSound?: (spec: string) => boolean;
  getScheduledNotifications?: () => string;
  cancelNotification?: (id: string) => boolean;
  stopAlarm?: (id: string) => boolean;
  snoozeAlarm?: (id: string, minutes: number) => boolean;
  canOpenAppAtTime?: () => "allowed" | "denied" | "unknown";
  requestOpenAppPermission?: () => unknown;
};
function nativeAlarmBridge() {
  return (window as Window & { WebToApk?: NativeAlarmBridge }).WebToApk;
}
function isTTTQuietSchoolHour(day:number,hour:number) {
  return (day>=1&&day<=3&&hour>=8&&hour<=14)||(day===5&&hour>=8&&hour<=12);
}
function syncNativeTTTAlarms(userId: string, slots: Slot[], learnerName?: string) {
  if (typeof window === "undefined") return;
  const bridge = nativeAlarmBridge();
  if (!bridge?.getAlarmSupport || !bridge.scheduleNotificationEx) return;
  if (bridge.getAlarmSupport() !== "ready") return;
  const prefix = "mc-ttt-" + userId + "-";
  const now = new Date();
  const activeSlots = slots.filter((slot) =>
    slot.enabled && slot.activity.trim() && slot.activity.toLowerCase() !== "free time"
  ).sort((a, b) => a.day_of_week - b.day_of_week || a.hour_of_day - b.hour_of_day);
  const dateKey=(date:Date)=>new Intl.DateTimeFormat("en-CA",{timeZone:"Africa/Lagos",year:"numeric",month:"2-digit",day:"2-digit"}).format(date);
  const validIds=new Set<string>();
  const validRingIds=new Set<string>();
  const actions=[{id:"yes",label:"Yes"},{id:"no",label:"No"},{id:"snooze",label:"Snooze"}];
  for(const slot of activeSlots){
    const first=new Date(now);
    const daysUntil=(slot.day_of_week-now.getDay()+7)%7;
    first.setDate(now.getDate()+daysUntil);
    first.setHours(slot.hour_of_day,0,0,0);
    if(first.getTime()<=now.getTime())first.setDate(first.getDate()+7);
    const task=slot.activity+(slot.subject?" · "+slot.subject:"");
    const sound=(slot.day_of_week+slot.hour_of_day)%2===0?"/audio/ttt/multiplication-a.mp3":"/audio/ttt/multiplication-b.mp3";
    for(let week=0;week<4;week++){
      const dueAt=new Date(first.getTime()+week*7*24*60*60*1000);
      const dueDate=dateKey(dueAt);
      if(slot.completed_at&&dateKey(new Date(slot.completed_at))===dueDate)continue;
      const id=prefix+slot.day_of_week+"-"+slot.hour_of_day+"-"+dueDate;
      validIds.add(id);
      const title=learnerName?"Mathematics Clinic · "+learnerName+" TTT":"Mathematics Clinic · TTT";
      const body=(learnerName?learnerName+", ":"")+"It is time for "+task+"."
        +(slot.notes?" Target: "+slot.notes+".":"")
        +" Were you able to complete this task? Choose Yes, No or Snooze.";
      const quietSchoolHours=isTTTQuietSchoolHour(slot.day_of_week,slot.hour_of_day);
      bridge.scheduleNotificationEx(id,JSON.stringify({
        at:dueAt.getTime(),title,body,sound:"silent",vibrate:false,openApp:!quietSchoolHours,quiet:quietSchoolHours,actions
      }));
      if(!quietSchoolHours){
        validRingIds.add(id);
        bridge.scheduleNotificationEx(id+"#ring",JSON.stringify({
          at:dueAt.getTime()+2*60*1000,title:"TTT reminder · "+task,
          body:"Two minutes have passed. It is still time for "+task+". Choose Yes, No or Snooze.",
          alarm:true,sound,vibrate:false,ringSeconds:120,openApp:true,actions
        }));
      }
    }
  }
  try {
    const scheduled=JSON.parse(bridge.getScheduledNotifications?.()||"[]") as {id?:string}[];
    scheduled.map((item)=>item.id??"").filter((id)=>id.startsWith(prefix)).forEach((id)=>{
      const base=id.replace(/#(?:ring|snooze)$/,"");
      if(!validIds.has(base)||(id.endsWith("#ring")&&!validRingIds.has(base)))bridge.cancelNotification?.(id);
    });
  } catch { /* The next sync will retry cleanup. */ }
}
function readTTTCache(userId: string, childId: string) {
  try { const raw = localStorage.getItem(TTT_CACHE_PREFIX + userId + ":" + childId); return raw ? JSON.parse(raw) as { slots: Slot[]; children: Child[]; prefs: Prefs } : null; } catch { return null; }
}
function writeTTTCache(userId: string, childId: string, value: { slots: Slot[]; children: Child[]; prefs: Prefs }) {
  try { localStorage.setItem(TTT_CACHE_PREFIX + userId + ":" + childId, JSON.stringify(value)); } catch { /* Keep current session usable if storage is full. */ }
  // Remote student alarms are scheduled on the student's own phone, not on the guardian's device.
}
function queueTTT(userId: string, item: TTTOfflineQueueItem) {
  const key = TTT_QUEUE_PREFIX + userId;
  try { const current = JSON.parse(localStorage.getItem(key) || "[]") as TTTOfflineQueueItem[]; current.push(item); localStorage.setItem(key, JSON.stringify(current)); } catch { /* Local timetable remains visible for this session. */ }
}
async function syncTTTQueue(userId: string) {
  if (!supabase || !navigator.onLine) return;
  const key = TTT_QUEUE_PREFIX + userId;
  let queue: TTTOfflineQueueItem[];
  try { queue = JSON.parse(localStorage.getItem(key) || "[]") as TTTOfflineQueueItem[]; } catch { return; }
  const remaining: TTTOfflineQueueItem[] = [];
  for (const item of queue) {
    try {
      if (item.kind === "response") {
        const { error } = item.values.response === "snooze"
          ? await supabase.rpc("mc_ttt_snooze_alarm", { p_day:item.values.day_of_week, p_hour:item.values.hour_of_day, p_due_date:item.values.due_date })
          : await supabase.rpc("mc_ttt_respond_to_alarm", { p_day:item.values.day_of_week, p_hour:item.values.hour_of_day, p_due_date:item.values.due_date, p_response:item.values.response });
        if (error && !/already submitted your answer/i.test(error.message) && !/all three snoozes/i.test(error.message)) throw error;
        continue;
      }
      if (item.kind === "prefs") {
        const auth = await supabase.auth.getUser(); if (!auth.data.user) throw new Error("Sign-in required");
        const { error } = await supabase.from("mc_ttt_preferences").upsert({ user_id: auth.data.user.id, custom_activities: item.values.custom_activities, custom_subjects: item.values.custom_subjects, updated_at: new Date().toISOString() });
        if (error) throw error;
        continue;
      }
      if (item.action === "upsert") {
        if (item.ownerId) {
          const v = item.values;
          const { error } = await supabase.rpc("mc_ttt_upsert_child_slot", { p_child_user_id: item.ownerId, p_day: v.day_of_week, p_hour: v.hour_of_day, p_activity: v.activity, p_subject: v.subject ?? null, p_color: v.color, p_notes: v.notes ?? "", p_enabled: v.enabled ?? true, p_timezone: v.timezone ?? "Africa/Lagos" });
          if (error) throw error;
        } else {
          const auth = await supabase.auth.getUser(); if (!auth.data.user) throw new Error("Sign-in required");
          const { error } = await supabase.from("mc_ttt_slots").upsert({ ...item.values, user_id: auth.data.user.id, updated_at: new Date().toISOString() }, { onConflict: "user_id,day_of_week,hour_of_day" });
          if (error) throw error;
        }
      } else if (item.action === "delete") {
        if (item.ownerId) {
          const { error } = await supabase.rpc("mc_ttt_delete_child_slot", { p_child_user_id: item.ownerId, p_day: item.values.day_of_week, p_hour: item.values.hour_of_day });
          if (error) throw error;
        } else {
          const auth = await supabase.auth.getUser(); if (!auth.data.user) throw new Error("Sign-in required");
          const { error } = await supabase.from("mc_ttt_slots").delete().eq("user_id", auth.data.user.id).eq("day_of_week", item.values.day_of_week).eq("hour_of_day", item.values.hour_of_day);
          if (error) throw error;
        }
      } else {
        const done = Boolean(item.values.completed_at);
        if (item.ownerId) {
          const { error } = await supabase.rpc("mc_ttt_mark_child_done", { p_child_user_id: item.ownerId, p_day: item.values.day_of_week, p_hour: item.values.hour_of_day, p_done: done });
          if (error) throw error;
        } else {
          const auth = await supabase.auth.getUser(); if (!auth.data.user) throw new Error("Sign-in required");
          const { error } = await supabase.from("mc_ttt_slots").update({ completed_at: item.values.completed_at ?? null, updated_at: new Date().toISOString() }).eq("user_id", auth.data.user.id).eq("day_of_week", item.values.day_of_week).eq("hour_of_day", item.values.hour_of_day);
          if (error) throw error;
        }
      }
    } catch { remaining.push(item); }
  }
  try { if (remaining.length) localStorage.setItem(key, JSON.stringify(remaining)); else localStorage.removeItem(key); } catch { /* Retry on next app launch. */ }
}

const hourLabel = (hour: number) => {
  const h = hour % 12 || 12;
  return h + (hour < 12 ? " AM" : " PM");
};
const isStudyLike = (activity: string) => ["Study", "Class", "Practice"].includes(activity);
function slotDone(slot: Slot) {
  if (!slot.completed_at) return false;
  const sunday = new Date();
  sunday.setDate(sunday.getDate() - sunday.getDay());
  sunday.setHours(0, 0, 0, 0);
  sunday.setDate(sunday.getDate() + slot.day_of_week);
  return new Date(slot.completed_at).toDateString() === sunday.toDateString();
}
const defaultActivity = (role: string, day: number, hour: number) => {
  if (day >= 1 && day <= 5 && hour >= 7 && hour < 15) return role === "parent" ? "Work" : "School";
  return "";
};

export function TTTScreen() {
  const me = useClinic((s) => s.me());
  const [day, setDay] = useState(new Date().getDay());
  const [slots, setSlots] = useState<Slot[]>([]);
  const [children, setChildren] = useState<Child[]>([]);
  const [childId, setChildId] = useState("");
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");
  const [prefs, setPrefs] = useState<Prefs>(EMPTY_PREFS);
  const [editing, setEditing] = useState<{ day: number; hour: number } | null>(null);
  const [activity, setActivity] = useState("");
  const [subject, setSubject] = useState("");
  const [subjectGroup, setSubjectGroup] = useState("Science");
  const [color, setColor] = useState(COLORS[0]);
  const [notes, setNotes] = useState("");
  const [customActivity, setCustomActivity] = useState("");
  const [customSubject, setCustomSubject] = useState("");
  const [alarmPermission, setAlarmPermission] = useState(typeof Notification !== "undefined" ? Notification.permission : "unsupported");
  const [saving, setSaving] = useState(false);
  const touchStartX = useRef<number | null>(null);
  const isParent = me?.role === "parent" || me?.role === "teacher";
  const selectedChild = children.find((child) => child.child_user_id === childId) ?? null;
  const ownerId = selectedChild?.child_user_id ?? null;
  const isChildView = Boolean(isParent && ownerId);
  const visibleSlots = useMemo(() => slots.filter((slot) => slot.day_of_week === day), [slots, day]);
  const activityOptions = useMemo(() => [...BASE_ACTIVITIES, ...prefs.custom_activities].filter((value, index, all) => all.indexOf(value) === index), [prefs.custom_activities]);
  const selectedAcademicLevel = isChildView ? selectedChild?.academic_level : me?.level;
  const selectedAcademicTrack = isChildView ? selectedChild?.academic_track : me?.academicTrack ?? null;
  const isBasicStudent = isChildView
    ? Boolean(selectedChild && selectedChild.academic_level < 3)
    : me?.role === "student" && Boolean(me.level < 3);
  const activeSubjectGroup = isBasicStudent ? "Basic" : (selectedAcademicTrack ?? subjectGroup);
  const subjectOptions = useMemo(() => {
    const curriculumSubjects = isBasicStudent
      ? (selectedAcademicLevel === 2 ? JUNIOR_SUBJECTS : PRIMARY_SUBJECTS)
      : (SUBJECTS[activeSubjectGroup] ?? []);
    return [...new Set([...curriculumSubjects, ...(prefs.custom_subjects[activeSubjectGroup] ?? [])])];
  }, [prefs.custom_subjects, activeSubjectGroup, isBasicStudent, selectedAcademicLevel]);

  const load = useCallback(async () => {
    if (!me) { setLoading(false); return; }
    const cached = readTTTCache(me.id, childId);
    if (cached) { setSlots(cached.slots); setChildren(cached.children); setPrefs(cached.prefs); setLoading(false); }
    if (!navigator.onLine || !supabase) { setLoading(false); return; }
    try {
      await syncTTTQueue(me.id);
      const auth = await supabase.auth.getUser();
      if (auth.error || !auth.data.user) throw new Error("Please sign in again to open your timetable.");
      await supabase.rpc("mc_ttt_ensure_defaults");
      let linked: Child[] = cached?.children ?? [];
      let guardianMessage = "";
      if (isParent) {
        let linkedResult: Child[] = [];
        let linkedError: string | null = null;
        if (me.role === "teacher") {
          const result = await supabase.functions.invoke("clinic-mentor-links", { body: { action: "list_mentees" } });
          if (result.error || result.data?.error) linkedError = result.data?.error || result.error?.message || "Your mentees could not be loaded.";
          else linkedResult = (result.data?.mentees ?? []).filter((item: Record<string, unknown>) => typeof item.other_user_id === "string").map((item: Record<string, unknown>) => ({
            child_user_id: String(item.other_user_id), clinic_id: String(item.clinic_id), full_name: String(item.full_name),
            academic_level: typeof item.academic_level === "number" ? item.academic_level : null,
            academic_track: typeof item.academic_track === "string" ? item.academic_track : null,
          })) as Child[];
        } else {
          const result = await supabase.rpc("mc_ttt_list_children");
          if (result.error) linkedError = result.error.message || "Your linked students could not be loaded.";
          else linkedResult = (result.data ?? []) as Child[];
        }
        if (linkedError) {
          linked = [];
          setChildren([]);
          guardianMessage = linkedError;
          if (childId) setChildId("");
        } else {
          linked = linkedResult;
          setChildren(linked);
          // A parent or approved teacher can jump directly from a student's dashboard into that student's TTT.
          // Resolve the Clinic ID to the verified linked student user ID before loading slots.
          const requestedClinicId = localStorage.getItem("mc-ttt-open-child-clinic");
          const requestedChild = requestedClinicId ? linked.find((child) => child.clinic_id === requestedClinicId) : undefined;
          if (requestedChild) {
            localStorage.removeItem("mc-ttt-open-child-clinic");
            if (requestedChild.child_user_id !== childId) setChildId(requestedChild.child_user_id);
          } else if (requestedClinicId) {
            localStorage.removeItem("mc-ttt-open-child-clinic");
            guardianMessage = "That student is not linked to your parent or approved teacher account. Link the account first.";
          }
          if (childId && !linked.some((child) => child.child_user_id === childId)) setChildId("");
        }
      }
      let nextPrefs = cached?.prefs ?? EMPTY_PREFS;
      const prefResult = await supabase.from("mc_ttt_preferences").select("custom_activities,custom_subjects").eq("user_id", auth.data.user.id).maybeSingle();
      if (!prefResult.error && prefResult.data) {
        nextPrefs = { custom_activities: prefResult.data.custom_activities ?? [], custom_subjects: { ...EMPTY_PREFS.custom_subjects, ...(prefResult.data.custom_subjects ?? {}) } };
        setPrefs(nextPrefs);
      }
      let nextSlots: Slot[] = [];
      if (isParent && childId && linked.some((child) => child.child_user_id === childId)) {
        await supabase.rpc("mc_ttt_ensure_child_defaults", { p_child_user_id: childId });
        const result = await supabase.rpc("mc_ttt_get_child_slots", { p_child_user_id: childId });
        if (result.error) throw result.error;
        nextSlots = (result.data ?? []) as Slot[];
      } else {
        const result = await supabase.from("mc_ttt_slots").select("*").eq("user_id", auth.data.user.id).order("day_of_week").order("hour_of_day");
        if (result.error) throw result.error;
        nextSlots = (result.data ?? []) as Slot[];
      }
      setSlots(nextSlots);
      writeTTTCache(me.id, childId, { slots: nextSlots, children: linked, prefs: nextPrefs });
      setMessage(guardianMessage);
    } catch {
      // Keep the locally saved timetable; reconnect and refresh quietly.
      if (!cached) setSlots((current) => current);
    } finally { setLoading(false); }
  }, [me?.id, me?.role, isParent, childId]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => { if (!me) return; const sync = () => { if (navigator.onLine) void load(); }; window.addEventListener("online", sync); return () => window.removeEventListener("online", sync); }, [me?.id, load]);

  const savePrefs = async (next: Prefs) => {
    setPrefs(next);
    if (me) writeTTTCache(me.id, childId, { slots, children, prefs: next });
    if (!supabase || !me || !navigator.onLine) { if (me) queueTTT(me.id, { kind: "prefs", values: next }); return; }
    const auth = await supabase.auth.getUser();
    if (!auth.data.user) return;
    const { error } = await supabase.from("mc_ttt_preferences").upsert({
      user_id: auth.data.user.id,
      custom_activities: next.custom_activities,
      custom_subjects: next.custom_subjects,
      updated_at: new Date().toISOString(),
    });
    if (error) queueTTT(me.id, { kind: "prefs", values: next });
  };

  const openEditor = (slotDay: number, slotHour: number) => {
    const current = slots.find((slot) => slot.day_of_week === slotDay && slot.hour_of_day === slotHour);
    setEditing({ day: slotDay, hour: slotHour });
    setActivity(current?.activity ?? defaultActivity(me?.role ?? "student", slotDay, slotHour));
    setSubject(current?.subject ?? "");
    setColor(current?.color ?? COLORS[0]);
    setNotes(current?.notes ?? "");
  };

  const saveSlot = async () => {
    if (!me || !editing) return;
    if (!activity.trim()) { setMessage(`You have not added a task for ${hourLabel(editing.hour)}. Choose a task before saving.`); return; }
    if ((activity === "Study" || activity === "Read") && !subject.trim()) { setMessage(activity === "Read" ? "What exactly do you want to read? Enter the title or topic before saving." : "Choose the subject you want to study before saving."); return; }
    if (isStudyLike(activity) && !notes.trim()) { setMessage("Add a clear target: what should the student achieve during this task?"); return; }
    setSaving(true);
    setMessage("");
    const values = {
      day_of_week: editing.day, hour_of_day: editing.hour, activity: activity.trim(),
      subject: (isStudyLike(activity) || activity === "Read") ? (subject.trim() || null) : null,
      color, notes: notes.trim(), enabled: true, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "Africa/Lagos", updated_at: new Date().toISOString(),
    };
    if (!navigator.onLine || !supabase) {
      const current = slots.filter((slot) => !(slot.day_of_week === editing.day && slot.hour_of_day === editing.hour));
      const localSlot: Slot = { id: "offline-" + editing.day + "-" + editing.hour, user_id: ownerId ?? me.id, ...values, completed_at: null };
      const nextSlots = [...current, localSlot]; setSlots(nextSlots);
      writeTTTCache(me.id, childId, { slots: nextSlots, children, prefs });
      queueTTT(me.id, { kind: "slot", action: "upsert", ownerId, values });
      setEditing(null); setSaving(false); return;
    }
    try {
      const auth = await supabase.auth.getUser();
      if (auth.error || !auth.data.user) throw new Error("Please sign in again.");
      if (isChildView && ownerId) {
        const { error } = await supabase.rpc("mc_ttt_upsert_child_slot", {
          p_child_user_id: ownerId, p_day: values.day_of_week, p_hour: values.hour_of_day,
          p_activity: values.activity, p_subject: values.subject, p_color: values.color,
          p_notes: values.notes, p_enabled: true, p_timezone: values.timezone,
        });
        if (error) throw error;
      } else {
        const { error } = await supabase.from("mc_ttt_slots").upsert({ ...values, user_id: auth.data.user.id }, { onConflict: "user_id,day_of_week,hour_of_day" });
        if (error) throw error;
      }
      setEditing(null);
      await load();
    } catch (error) {
      const networkFailure = !navigator.onLine || error instanceof TypeError || /network|fetch|connection|timeout/i.test(error instanceof Error ? error.message : "");
      if (networkFailure) {
        const nextSlots = [...slots.filter((slot) => !(slot.day_of_week === editing.day && slot.hour_of_day === editing.hour)), { id: "offline-" + editing.day + "-" + editing.hour, user_id: ownerId ?? me.id, ...values, completed_at: null }];
        setSlots(nextSlots); writeTTTCache(me.id, childId, { slots: nextSlots, children, prefs }); queueTTT(me.id, { kind: "slot", action: "upsert", ownerId, values }); setEditing(null);
      } else setMessage(error instanceof Error ? error.message : "The task could not be saved.");
    } finally { setSaving(false); }
  };

  const deleteSlot = async (slotDay: number, slotHour: number) => {
    if (!me) return;
    if (!navigator.onLine || !supabase) {
      const nextSlots = slots.filter((slot) => !(slot.day_of_week === slotDay && slot.hour_of_day === slotHour)); setSlots(nextSlots);
      writeTTTCache(me.id, childId, { slots: nextSlots, children, prefs }); queueTTT(me.id, { kind: "slot", action: "delete", ownerId, values: { day_of_week: slotDay, hour_of_day: slotHour } }); return;
    }
    try {
      if (isChildView && ownerId) {
        const { error } = await supabase.rpc("mc_ttt_delete_child_slot", { p_child_user_id: ownerId, p_day: slotDay, p_hour: slotHour });
        if (error) throw error;
      } else {
        const auth = await supabase.auth.getUser();
        if (!auth.data.user) throw new Error("Please sign in again.");
        const { error } = await supabase.from("mc_ttt_slots").delete().eq("user_id", auth.data.user.id).eq("day_of_week", slotDay).eq("hour_of_day", slotHour);
        if (error) throw error;
      }
      await load();
    } catch (error) {
      const networkFailure = !navigator.onLine || error instanceof TypeError || /network|fetch|connection|timeout/i.test(error instanceof Error ? error.message : "");
      if (networkFailure) { const nextSlots = slots.filter((slot) => !(slot.day_of_week === slotDay && slot.hour_of_day === slotHour)); setSlots(nextSlots); writeTTTCache(me.id, childId, { slots: nextSlots, children, prefs }); queueTTT(me.id, { kind: "slot", action: "delete", ownerId, values: { day_of_week: slotDay, hour_of_day: slotHour } }); }
      else setMessage(error instanceof Error ? error.message : "Could not remove the task.");
    }
  };

  const markDone = async (slot: Slot) => {
    if (!me || slotDone(slot)) return;
    const done = true;
    const completedAt = new Date().toISOString();
    if (!navigator.onLine || !supabase) {
      const nextSlots = slots.map((item) => item.day_of_week === slot.day_of_week && item.hour_of_day === slot.hour_of_day ? { ...item, completed_at: completedAt } : item); setSlots(nextSlots);
      writeTTTCache(me.id, childId, { slots: nextSlots, children, prefs }); queueTTT(me.id, { kind: "slot", action: "done", ownerId, values: { day_of_week: slot.day_of_week, hour_of_day: slot.hour_of_day, completed_at: completedAt } }); return;
    }
    try {
      if (isChildView && ownerId) {
        const { error } = await supabase.rpc("mc_ttt_mark_child_done", { p_child_user_id: ownerId, p_day: slot.day_of_week, p_hour: slot.hour_of_day, p_done: done });
        if (error) throw error;
      } else {
        const { error } = await supabase.from("mc_ttt_slots").update({ completed_at: completedAt, updated_at: new Date().toISOString() }).eq("id", slot.id);
        if (error) throw error;
      }
      await load();
    } catch (error) {
      const networkFailure = !navigator.onLine || error instanceof TypeError || /network|fetch|connection|timeout/i.test(error instanceof Error ? error.message : "");
      if (networkFailure) { const nextSlots = slots.map((item) => item.day_of_week === slot.day_of_week && item.hour_of_day === slot.hour_of_day ? { ...item, completed_at: completedAt } : item); setSlots(nextSlots); writeTTTCache(me.id, childId, { slots: nextSlots, children, prefs }); queueTTT(me.id, { kind: "slot", action: "done", ownerId, values: { day_of_week: slot.day_of_week, hour_of_day: slot.hour_of_day, completed_at: completedAt } }); }
      else setMessage(error instanceof Error ? error.message : "Could not update completion.");
    }
  };

  const requestAlarmPermission = async () => {
    if (isChildView) { setMessage("This timetable belongs to the student. Their own phone schedules the alarms when they open Mathematics Clinic and refresh the timetable."); return; }
    const bridge = nativeAlarmBridge();
    if (bridge?.getAlarmSupport) {
      const support = bridge.getAlarmSupport();
      if (support === "needs_exact_alarm") { bridge.requestExactAlarms?.(); setMessage("Allow Mathematics Clinic to use Alarms & reminders, then return here."); return; }
      if (support === "needs_notification_permission") { bridge.requestNotificationPermission?.(); setMessage("Allow notifications for Mathematics Clinic, then return here."); return; }
      if (support === "ready") {
        if (bridge.canOpenAppAtTime?.() === "denied") {
          bridge.requestOpenAppPermission?.();
          setMessage("Allow Mathematics Clinic to show the TTT task over your lock screen, then return here. The alarm sound can still ring without this permission.");
          return;
        }
        if (me) syncNativeTTTAlarms(ownerId ?? me.id, slots, selectedChild?.full_name);
        setAlarmPermission("granted");
        setMessage("Your personal TTT alarms are scheduled on this phone. They do not need internet or the app to be open.");
        return;
      }
      setMessage("This installed app does not currently expose the native Alarm clock permission. The alarm feature must be enabled in the AppMint build.");
      return;
    }
    if (typeof Notification !== "undefined") {
      const permission = await Notification.requestPermission();
      setAlarmPermission(permission);
      if (permission === "granted") setMessage("Browser notifications are enabled. Reliable alarms while the app is closed require the installed Mathematics Clinic app.");
      return;
    }
    setMessage("Native alarms are available in the installed Mathematics Clinic app.");
  };



  const addCustomActivity = async () => {
    const value = customActivity.trim();
    if (!value || activityOptions.includes(value)) return;
    await savePrefs({ ...prefs, custom_activities: [...prefs.custom_activities, value] });
    setCustomActivity("");
  };
  const addCustomSubject = async () => {
    const value = customSubject.trim();
    if (!value || subjectOptions.includes(value)) return;
    await savePrefs({ ...prefs, custom_subjects: { ...prefs.custom_subjects, [activeSubjectGroup]: [...(prefs.custom_subjects[activeSubjectGroup] ?? []), value] } });
    setSubject(value);
    setCustomSubject("");
  };

  const dayChange = (direction: number) => setDay((current) => Math.min(6, Math.max(0, current + direction)));
  const currentSlots = visibleSlots;
  const todayLabel = DAYS[day];
  const missingHours = Array.from({ length: 24 }, (_, hour) => hour).filter((hour) => !currentSlots.some((slot) => slot.hour_of_day === hour && slot.enabled && slot.activity.trim()));
  const restSlots = currentSlots.filter((slot) => slot.enabled && ["rest", "sleep", "nap"].includes(slot.activity.trim().toLowerCase()));
  const dayRestHours = restSlots.filter((slot) => slot.hour_of_day >= 6 && slot.hour_of_day < 18).length;
  const nightRestHours = restSlots.filter((slot) => slot.hour_of_day >= 18 || slot.hour_of_day < 6).length;

  return (
    <main className="space-y-4 pb-8" onTouchStart={(event) => { touchStartX.current = event.touches[0]?.clientX ?? null; }} onTouchEnd={(event) => { const end = event.changedTouches[0]?.clientX; if (touchStartX.current !== null && end !== undefined) { const delta = end - touchStartX.current; if (Math.abs(delta) > 60) setDay((current) => Math.min(6, Math.max(0, current + (delta < 0 ? 1 : -1)))); } touchStartX.current = null; }}>
      <header className="rounded-3xl bg-[#102b62] p-4 text-white shadow-lg">
        <div className="flex items-center gap-2"><CalendarDays className="size-5" /><span className="text-sm font-semibold">Time, Task and Target (TTT)</span></div>
        <h1 className="mt-2 font-display text-3xl font-extrabold text-white">Your week, organised.</h1>
        <p className="mt-1 text-sm font-medium text-white/95">Choose a day and time, set the task, and define the target to achieve. Your timetable is saved on this phone and syncs to your Clinic account when connected.</p>
        {isParent ? (
          <label className="mt-4 block text-sm font-semibold">Student account to manage
            <select className="mt-1 min-h-11 w-full rounded-xl bg-card px-3 text-ink text-ink" value={childId} onChange={(event) => setChildId(event.target.value)}>
              <option value="">My personal timetable</option>
              {children.map((child) => <option key={child.child_user_id} value={child.child_user_id}>{child.full_name} · {child.clinic_id}</option>)}
            </select>
          </label>
        ) : null}
        {isParent && isChildView && selectedChild ? (
          <p className="mt-3 rounded-xl bg-white/10 p-3 text-sm font-semibold text-white">
            Editing {selectedChild.full_name}'s student TTT · {selectedChild.clinic_id}. Changes are saved to the student's account. Their phone refreshes the alarm schedule when connected and the app next opens.
          </p>
        ) : null}
      </header>

      <section className="rounded-2xl border border-line bg-card p-3">
        <div className="flex items-center justify-between gap-2">
          <button className="rounded-xl border border-line p-2 disabled:opacity-30" onClick={() => dayChange(-1)} disabled={day === 0} aria-label="Previous day"><ChevronLeft className="size-5" /></button>
          <div className="text-center"><p className="font-semibold">{todayLabel}</p><p className="text-xs text-muted">Day {day + 1} of 7</p></div>
          <button className="rounded-xl border border-line p-2 disabled:opacity-30" onClick={() => dayChange(1)} disabled={day === 6} aria-label="Next day"><ChevronRight className="size-5" /></button>
        </div>
        <div className="mt-3 flex snap-x gap-2 overflow-x-auto pb-1">
          {DAYS.map((name, index) => <button key={name} onClick={() => setDay(index)} className={`min-w-20 snap-start rounded-xl px-3 py-2 text-sm font-semibold ${day === index ? "bg-clinic text-white" : "bg-paper text-ink"}`}>{name.slice(0, 3)}</button>)}
        </div>
      </section>

      {isParent && !childId && children.length === 0 ? <section className="rounded-2xl border border-line bg-card p-4 text-sm text-muted">No linked students were found. Your own timetable is ready. A student must first confirm a parent or approved teacher connection request.</section> : null}
      {message && navigator.onLine ? <p role="status" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">{message}</p> : null}
      {loading ? <p className="p-6 text-center text-sm text-muted">Loading your timetable…</p> : null}
      {!loading && missingHours.length > 0 ? <section className="rounded-2xl border border-amber-300 bg-amber-50 p-3 text-amber-950">
        <h2 className="font-semibold">This day's timetable is not complete</h2>
        <p className="mt-1 text-sm">You have not saved a task for {hourLabel(missingHours[0])}{missingHours.length > 1 ? ` and ${missingHours.length - 1} other hourly slot(s)` : ""}. Every hour needs a task.</p>
        <button onClick={() => openEditor(day, missingHours[0])} className="mt-2 min-h-10 rounded-xl bg-amber-900 px-3 text-sm font-semibold text-white">Add task for {hourLabel(missingHours[0])}</button>
      </section> : null}
      <section className="rounded-2xl border border-line bg-card p-3">
        <h2 className="font-semibold text-ink">Rest-time summary · {todayLabel}</h2>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <div className="rounded-xl bg-paper p-3"><p className="text-xs text-muted">Day rest (6 a.m.–6 p.m.)</p><p className="text-2xl font-bold tabular-nums">{dayRestHours} {dayRestHours === 1 ? "hour" : "hours"}</p></div>
          <div className="rounded-xl bg-paper p-3"><p className="text-xs text-muted">Night rest (6 p.m.–6 a.m.)</p><p className="text-2xl font-bold tabular-nums">{nightRestHours} {nightRestHours === 1 ? "hour" : "hours"}</p></div>
        </div>
        <p className="mt-2 text-xs text-muted">Hours are calculated from saved Rest, Sleep and Nap slots. Add these activities to the relevant hours to build a daily rest record.</p>
      </section>

      <section className="space-y-2">
        <div className="flex items-center justify-between"><h2 className="font-semibold text-ink">{todayLabel} schedule</h2><span className="text-xs text-muted">{currentSlots.length} saved tasks</span></div>
        {Array.from({ length: 24 }, (_, hour) => {
          const slot = currentSlots.find((item) => item.hour_of_day === hour);
          const fallback = !slot ? defaultActivity(isChildView ? "student" : (me?.role ?? "student"), day, hour) : "";
          const title = slot ? slot.activity + (slot.subject ? " · " + slot.subject : "") : fallback;
          return <div key={hour} className="flex min-h-[68px] items-center gap-2 rounded-2xl border border-line bg-card p-2" style={{ borderLeft: `6px solid ${slot?.color ?? (fallback ? "#64748b" : "#e2e8f0")}` }}>
            <button onClick={() => openEditor(day, hour)} className="flex min-w-0 flex-1 items-center gap-3 p-1 text-left">
              <span className="w-16 shrink-0 text-sm font-bold tabular-nums text-ink">{hourLabel(hour)}</span>
              <span className="min-w-0 flex-1"><span className="block font-semibold">{title || "＋ Add an activity"}</span><span className="text-xs text-muted">{slot?.notes ? "Target: " + slot.notes : (fallback ? "Default schedule · tap to edit" : "Tap to choose a task")}</span></span>
              <ChevronDown className="size-4 shrink-0 text-muted" />
            </button>
            {slot ? <button onClick={() => void markDone(slot)} disabled={slotDone(slot)} className={`min-h-10 shrink-0 rounded-xl px-3 text-xs font-semibold ${slotDone(slot) ? "bg-green-100 text-green-800" : "bg-paper text-ink"}`} aria-label={slotDone(slot) ? "Task completed" : "Mark task complete"}>{slotDone(slot) ? <Check className="size-4" /> : "Done"}</button> : null}
          </div>;
        })}
      </section>

      <section className="rounded-2xl border border-line bg-card p-4">
        <h2 className="font-semibold text-ink">Task reminders</h2>
        <p className="mt-1 text-sm text-muted">Your own tasks use this phone's native alarm service. A parent or approved teacher can edit your timetable remotely; your phone refreshes those alarms when your account next opens while connected.</p>
        <button disabled={isChildView} onClick={() => void requestAlarmPermission()} className="mt-3 inline-flex min-h-11 items-center gap-2 rounded-xl bg-clinic px-4 text-sm font-semibold text-white disabled:opacity-50"><Volume2 className="size-4" />{isChildView ? "Student phone schedules alarms" : alarmPermission === "granted" ? "Native alarms enabled" : "Enable phone alarms"}</button>
        <p className="mt-2 text-xs text-muted">For a task that has passed, mark it complete from its timetable entry. The app will ask about completion in its spoken reminder.</p>
      </section>

      {editing ? (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-3 sm:items-center">
          <section className="max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-3xl bg-card p-4">
            <div className="mb-3 flex items-center justify-between"><h2 className="font-display text-2xl text-ink">Edit {DAYS[editing.day]} · {hourLabel(editing.hour)}</h2><button onClick={() => setEditing(null)} className="rounded-xl border border-line px-3 py-2">Close</button></div>
            <label className="block text-sm font-semibold">Activity
              <select className="mt-1 min-h-11 w-full rounded-xl border border-line bg-card px-3 text-ink" value={activity} onChange={(event) => { setActivity(event.target.value); if (!isStudyLike(event.target.value)) setSubject(""); }}>
                <option value="">Choose an activity</option>{activityOptions.map((item) => <option key={item}>{item}</option>)}
              </select>
            </label>
            <div className="mt-3 flex gap-2"><input className="min-h-11 min-w-0 flex-1 rounded-xl border border-line px-3" value={customActivity} onChange={(event) => setCustomActivity(event.target.value)} placeholder="Add your own activity" /><button onClick={() => void addCustomActivity()} className="rounded-xl bg-navy px-3 text-white"><Plus className="size-5" /></button></div>
            {activity === "Read" ? <label className="mt-3 block text-sm font-semibold">What exactly do you want to read?<input required className="mt-1 min-h-11 w-full rounded-xl border border-line px-3" value={subject} onChange={(event) => setSubject(event.target.value)} placeholder="Enter the book, chapter or topic" /></label> : null}
            {isStudyLike(activity) ? <div className="mt-3 space-y-2">
              {!isBasicStudent && !selectedAcademicTrack ? <label className="block text-sm font-semibold">Subject group<select className="mt-1 min-h-11 w-full rounded-xl border border-line bg-card px-3 text-ink" value={subjectGroup} onChange={(event) => { setSubjectGroup(event.target.value); setSubject(""); }}><option>Science</option><option>Commercial</option><option>Arts</option></select></label> : <p className="text-sm font-semibold">Subject list: {activeSubjectGroup === "Basic" ? (selectedAcademicLevel === 2 ? "Junior Secondary" : "Primary") : activeSubjectGroup}</p>}
              <label className="block text-sm font-semibold">Subject<select required={activity === "Study"} className="mt-1 min-h-11 w-full rounded-xl border border-line bg-card px-3 text-ink" value={subject} onChange={(event) => setSubject(event.target.value)}><option value="">Choose subject</option>{subjectOptions.map((item) => <option key={item}>{item}</option>)}</select></label>
              <div className="flex gap-2"><input className="min-h-11 min-w-0 flex-1 rounded-xl border border-line px-3" value={customSubject} onChange={(event) => setCustomSubject(event.target.value)} placeholder="Add a subject to this group" /><button onClick={() => void addCustomSubject()} className="rounded-xl bg-navy px-3 text-white"><Plus className="size-5" /></button></div>
            </div> : null}
            <label className="mt-3 block text-sm font-semibold">Task colour<div className="mt-2 flex flex-wrap gap-3">{COLORS.map((swatch) => <button key={swatch} onClick={() => setColor(swatch)} aria-label={`Choose ${swatch}`} className={`size-9 rounded-full border-4 ${color === swatch ? "border-navy" : "border-transparent"}`} style={{ backgroundColor: swatch }} />)}</div></label>
            <label className="mt-3 block text-sm font-semibold">Target (what should be achieved?)<textarea className="mt-1 min-h-20 w-full rounded-xl border border-line p-3" value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="e.g. Solve 10 algebra questions correctly" /></label>
            <div className="mt-4 flex gap-2"><button disabled={saving} onClick={() => void saveSlot()} className="min-h-12 flex-1 rounded-xl bg-clinic px-4 font-semibold text-white disabled:opacity-50">{saving ? "Saving…" : "Save task"}</button><button onClick={() => { void deleteSlot(editing.day, editing.hour); setEditing(null); }} className="min-h-12 rounded-xl border border-line px-3 text-red-600"><Trash2 className="size-5" /></button></div>
          </section>
        </div>
      ) : null}
    </main>
  );
}


/** Keeps reminders active while the user is on any Clinic screen. */
export function TTTAlarmWatcher() {
  const me = useClinic((state) => state.me());
  const [alarmPrompt, setAlarmPrompt] = useState<{id:string;day:number;hour:number;dueDate:string;task:string;target:string;quietSchoolHours:boolean;busy:boolean;message:string}|null>(null);
  const [nativeAction,setNativeAction]=useState<{id:string;action:string}|null>(null);
  useEffect(() => {
    const client = supabase;
    if (!me) return;
    let active = true;
    let slots: Slot[] = [];
    const alarmOwners = new Map<string, { name: string; slots: Slot[] }>();
    try {
      const cached = localStorage.getItem(TTT_CACHE_PREFIX + me.id + ":");
      if (cached) {
        const value = JSON.parse(cached) as { slots: Slot[]; children?: Child[] };
        slots = value.slots ?? [];
        alarmOwners.set(me.id, { name: "", slots });
        // Never schedule another account's remote alarms on this phone. Each student schedules their own local alarms.
      }
    } catch { /* No saved TTT yet. */ }
    alarmOwners.set(me.id, { name: "", slots });
    syncNativeTTTAlarms(me.id, slots);
    const onOpenPrompt = (event: Event) => {
      const detail = (event as CustomEvent<{id?:string;day?:number;hour?:number;dueDate?:string;task?:string;target?:string;quietSchoolHours?:boolean}>).detail;
      if (!detail || !detail.id || !Number.isInteger(detail.day) || !Number.isInteger(detail.hour)) return;
      setAlarmPrompt({ id:detail.id, day:Number(detail.day), hour:Number(detail.hour), dueDate:detail.dueDate || new Date().toLocaleDateString("en-CA",{timeZone:"Africa/Lagos"}), task:detail.task || "your scheduled task", target:detail.target || "", quietSchoolHours:Boolean(detail.quietSchoolHours), busy:false, message:"" });
    };
    window.addEventListener("mc-ttt-open-prompt", onOpenPrompt);
    const onNativeReminder = (event: Event) => {
      const detail=(event as CustomEvent<{id?:string;action?:string;alarm?:boolean;ringing?:boolean;overLockScreen?:boolean;task?:string;target?:string;dueDate?:string}>).detail;
      if(!detail?.id?.startsWith("mc-ttt-"))return;
      const baseId=detail.id.replace(/#(?:ring|snooze)$/,"");
      const owner=[...alarmOwners.entries()].find(([userId])=>baseId.startsWith("mc-ttt-"+userId+"-"));
      if(!owner)return;
      const [ownerId,schedule]=owner;
      const suffix=baseId.slice(("mc-ttt-"+ownerId+"-").length).split("-");
      const day=Number(suffix[0]),hour=Number(suffix[1]);
      if(!Number.isInteger(day)||day<0||day>6||!Number.isInteger(hour)||hour<0||hour>23)return;
      const taskSlot=schedule.slots.find((slot)=>slot.day_of_week===day&&slot.hour_of_day===hour);
      const task=taskSlot?taskSlot.activity+(taskSlot.subject?" · "+taskSlot.subject:""):(detail.task||"your scheduled task");
      const todayKey=new Intl.DateTimeFormat("en-CA",{timeZone:"Africa/Lagos",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
      const idDate=suffix.slice(2).join("-");
      const dueDate=detail.dueDate&&/^\d{4}-\d{2}-\d{2}$/.test(detail.dueDate)
        ? detail.dueDate
        : /^\d{4}-\d{2}-\d{2}$/.test(idDate) ? idDate : todayKey;
      const quietSchoolHours=isTTTQuietSchoolHour(day,hour);
      const isAlarmTrigger=detail.alarm===true||detail.ringing===true||detail.overLockScreen===true||
        ["open","alarm","triggered","ring","ringing"].includes(detail.action??"");
      if(isAlarmTrigger){
        // Native alarm callbacks can arrive as "ringing" rather than "open".
        // Always show the answer prompt, even if the timetable cache is temporarily unavailable.
        setAlarmPrompt({id:baseId,day,hour,dueDate,task,target:taskSlot?.notes||detail.target||"",quietSchoolHours,busy:false,message:""});
        if(detail.action==="open"&&!detail.ringing&&!quietSchoolHours&&taskSlot&&"speechSynthesis" in window){
          window.speechSynthesis.cancel();
          const utterance=new SpeechSynthesisUtterance("It is time for "+taskSlot.activity+(taskSlot.subject?" "+taskSlot.subject:"")+". "+(taskSlot.notes?"Your target is "+taskSlot.notes+". ":"")+"Were you able to complete this task? Choose Yes, No or Snooze.");
          utterance.rate=0.9;window.speechSynthesis.speak(utterance);
        }
      }
      const announcementKey="mc-ttt-alarm:"+ownerId+":"+day+":"+hour+":"+dueDate;
      if(detail.action==="open"&&!detail.ringing){
        try{localStorage.setItem(announcementKey,"1");}catch { /* local storage may be unavailable in restricted webviews */ }
      }
      const snoozeKey="mc-ttt-snoozes:"+baseId+":"+dueDate;
      if(detail.action==="snooze"){
        let count=0;try{count=Number(localStorage.getItem(snoozeKey)||"0");}catch { /* local storage may be unavailable in restricted webviews */ }
        if(count>=3){
          nativeAlarmBridge()?.stopAlarm?.(baseId+"#snooze");
          nativeAlarmBridge()?.cancelNotification?.(baseId+"#snooze");
          setAlarmPrompt({id:baseId,day,hour,dueDate,task,target:taskSlot?.notes||"",quietSchoolHours,busy:false,message:"You have used all three snoozes for this task."});
          return;
        }
        try{localStorage.setItem(snoozeKey,String(count+1));}catch { /* local storage may be unavailable in restricted webviews */ }
        if(client&&navigator.onLine)void client.rpc("mc_ttt_snooze_alarm",{p_day:day,p_hour:hour,p_due_date:dueDate});
        else queueTTT(ownerId,{kind:"response",values:{day_of_week:day,hour_of_day:hour,due_date:dueDate,response:"snooze"}});
        return;
      }
      if(detail.action==="dismiss")return;
      if(detail.action!=="missed")return;
      const key="mc-ttt-missed:"+baseId+":"+dueDate;
      try{
        if(localStorage.getItem(key))return;
        localStorage.setItem(key,"1");
        if(typeof Notification!=="undefined"&&Notification.permission==="granted")new Notification(schedule.name?"Missed Mathematics Clinic alarm · "+schedule.name:"Missed Mathematics Clinic alarm",{body:"Missed TTT reminder: "+task+".",tag:key});
      }catch { /* local storage may be unavailable in restricted webviews */ }
    };
    const onNativeNotificationAction=(event:Event)=>{
      const detail=(event as CustomEvent<{actionId?:string;tag?:string}>).detail;
      if(!detail?.tag?.startsWith("mc-ttt-")||!detail.actionId)return;
      const baseId=detail.tag.replace(/#(?:ring|snooze)$/,"");
      const owner=[...alarmOwners.entries()].find(([userId])=>baseId.startsWith("mc-ttt-"+userId+"-"));
      if(!owner)return;
      const [ownerId,schedule]=owner;
      const suffix=baseId.slice(("mc-ttt-"+ownerId+"-").length).split("-");
      const day=Number(suffix[0]),hour=Number(suffix[1]);
      const slot=schedule.slots.find((item)=>item.day_of_week===day&&item.hour_of_day===hour);
      if(!slot)return;
      const todayKey=new Intl.DateTimeFormat("en-CA",{timeZone:"Africa/Lagos",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
      const dueDate=/^\d{4}-\d{2}-\d{2}$/.test(suffix.slice(2).join("-"))?suffix.slice(2).join("-"):todayKey;
      setAlarmPrompt({id:baseId,day,hour,dueDate,task:slot.activity+(slot.subject?" · "+slot.subject:""),target:slot.notes||"",quietSchoolHours:isTTTQuietSchoolHour(day,hour),busy:false,message:""});
      setNativeAction({id:baseId,action:detail.actionId});
    };
    let channel: ReturnType<NonNullable<typeof client>["channel"]> | null = null;
    const load = async () => {
      if (!navigator.onLine || !client) return;
      const auth = await client.auth.getUser();
      if (!active || !auth.data.user) return;
      const result = await client.from("mc_ttt_slots").select("*").eq("user_id", auth.data.user.id);
      if (!active || result.error) return;
      slots = (result.data ?? []) as Slot[];
      alarmOwners.set(me.id, { name: "", slots });
      syncNativeTTTAlarms(me.id, slots);
      let prefs = EMPTY_PREFS;
      const children: Child[] = [];
      try {
        const prefResult = await client.from("mc_ttt_preferences").select("custom_activities,custom_subjects").eq("user_id", auth.data.user.id).maybeSingle();
        if (prefResult.data) prefs = { custom_activities: prefResult.data.custom_activities ?? [], custom_subjects: { ...EMPTY_PREFS.custom_subjects, ...(prefResult.data.custom_subjects ?? {}) } };
        // Remote student schedules are managed in the TTT screen but never installed as alarms on the guardian's phone.
        localStorage.setItem(TTT_CACHE_PREFIX + me.id + ":", JSON.stringify({ slots, children, prefs }));
      } catch { /* Keep in-memory alarm schedule. */ }
      if (!channel && client) {
        channel = client.channel("mc-ttt-alarm-" + auth.data.user.id)
          .on("postgres_changes", { event: "*", schema: "public", table: "mc_ttt_slots", filter: "user_id=eq." + auth.data.user.id }, () => { void load(); })
          .subscribe();
      }
    };
    const announce = () => {
      const now = new Date();
      if (now.getMinutes() !== 0) return;
      const today = now.getDay();
      const hour = now.getHours();
      if (isTTTQuietSchoolHour(today,hour)) return;
      const due = slots.find((slot) => slot.day_of_week === today && slot.hour_of_day === hour && slot.enabled && slot.activity.toLowerCase() !== "free time");
      if (!due || slotDone(due)) return;
      const localDate = new Intl.DateTimeFormat("en-CA",{timeZone:"Africa/Lagos",year:"numeric",month:"2-digit",day:"2-digit"}).format(now);
      const key = `mc-ttt-alarm:${due.user_id}:${today}:${hour}:${localDate}`;
      try { if (localStorage.getItem(key)) return; localStorage.setItem(key, "1"); } catch { /* Continue with this reminder. */ }
      const nextTask = slots.filter((item) => item.day_of_week === today && item.hour_of_day > hour && item.enabled).sort((a, b) => a.hour_of_day - b.hour_of_day)[0];
      const nextText = nextTask ? ` Next, ${nextTask.activity}${nextTask.subject ? " " + nextTask.subject : ""} is scheduled for ${hourLabel(nextTask.hour_of_day)}.` : "";
      const spoken = `It is time for ${due.activity}${due.subject ? " " + due.subject : ""}.${due.notes ? " Your target is " + due.notes + "." : ""} Were you able to complete this task? Choose Yes, No or Snooze.${nextText}`;
      window.dispatchEvent(new CustomEvent("mc-ttt-open-prompt", { detail: { id: "mc-ttt-" + me.id + "-" + today + "-" + hour + "-" + localDate, day: today, hour, dueDate: localDate, task: due.activity + (due.subject ? " · " + due.subject : ""), target: due.notes || "", quietSchoolHours:false } }));
      if ("speechSynthesis" in window) {
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(spoken);
        utterance.rate = 0.9;
        window.speechSynthesis.speak(utterance);
      }
      // The native scheduled notification already appears in the Android notification shade.
    };
    let lastResumeAt = Date.now();
    void load();
    const online = () => { syncNativeTTTAlarms(me.id, slots); void load(); };
    window.addEventListener("online", online);
    const timer = window.setInterval(announce, 15000);
    const resume = () => {
      // Android commonly fires both visibilitychange and focus when returning
      // from the background. Ignore hidden transitions and coalesce the pair
      // so the same timetable is not fetched twice on every app resume.
      if (document.visibilityState !== "visible") return;
      const now = Date.now();
      if (now - lastResumeAt < 5000) return;
      lastResumeAt = now;
      syncNativeTTTAlarms(me.id, slots);
      void load();
      announce();
    };
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("focus", resume);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener("online", online);
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("focus", resume);
      window.removeEventListener("appmint:reminder", onNativeReminder);
      window.removeEventListener("appmint:notification-action",onNativeNotificationAction);
      window.removeEventListener("mc-ttt-open-prompt", onOpenPrompt);
      if (channel && client) void client.removeChannel(channel);
    };
  }, [me?.id]);
  const answerAlarm = async (response: "yes" | "no") => {
    if (!me || !alarmPrompt || alarmPrompt.busy) return;
    window.speechSynthesis?.cancel();
    setAlarmPrompt((current) => current ? { ...current, busy:true, message:"Saving your answer…" } : current);
    const values = { day_of_week:alarmPrompt.day, hour_of_day:alarmPrompt.hour, due_date:alarmPrompt.dueDate, response };
    if (!navigator.onLine || !supabase) {
      queueTTT(me.id,{kind:"response",values});
      try { localStorage.setItem("mc-ttt-response:"+alarmPrompt.id+":"+alarmPrompt.dueDate,response); } catch { /* local storage may be unavailable in restricted webviews */ }
      if (response==="yes") {
        try {
          const key=TTT_CACHE_PREFIX+me.id+":";
          const cached=JSON.parse(localStorage.getItem(key)||"{}") as {slots?:Slot[]};
          const slots=(cached.slots??[]).map((slot)=>slot.day_of_week===alarmPrompt.day&&slot.hour_of_day===alarmPrompt.hour?{...slot,completed_at:new Date().toISOString()}:slot);
          localStorage.setItem(key,JSON.stringify({...cached,slots}));
        } catch { /* local storage may be unavailable in restricted webviews */ }
      }
      nativeAlarmBridge()?.stopAlarm?.(alarmPrompt.id+"#ring");
      nativeAlarmBridge()?.stopAlarm?.(alarmPrompt.id+"#snooze");
      nativeAlarmBridge()?.cancelNotification?.(alarmPrompt.id+"#ring");
      nativeAlarmBridge()?.cancelNotification?.(alarmPrompt.id+"#snooze");
      setAlarmPrompt(null);
      return;
    }
    const { data,error } = await supabase.rpc("mc_ttt_respond_to_alarm",{p_day:values.day_of_week,p_hour:values.hour_of_day,p_due_date:values.due_date,p_response:values.response});
    if (error) {
      setAlarmPrompt((current)=>current?{...current,busy:false,message:/already submitted your answer/i.test(error.message)?"You have already answered this task.":error.message}:current);
      return;
    }
    nativeAlarmBridge()?.stopAlarm?.(alarmPrompt.id+"#ring");
    nativeAlarmBridge()?.stopAlarm?.(alarmPrompt.id+"#snooze");
    nativeAlarmBridge()?.cancelNotification?.(alarmPrompt.id+"#ring");
    nativeAlarmBridge()?.cancelNotification?.(alarmPrompt.id+"#snooze");
    setAlarmPrompt(null);
    window.dispatchEvent(new Event("mc-notifications-updated"));
    void data;
  };
  useEffect(()=>{
    const onSnoozeFromNotification=(event:Event)=>{
      const detail=(event as CustomEvent<{day?:number;hour?:number;dueDate?:string;task?:string;target?:string}>).detail;
      if(!me||!Number.isInteger(detail?.day)||!Number.isInteger(detail?.hour)||!detail?.dueDate)return;
      const day=Number(detail.day),hour=Number(detail.hour);
      const id="mc-ttt-"+me.id+"-"+day+"-"+hour+"-"+detail.dueDate;
      setAlarmPrompt({id,day,hour,dueDate:detail.dueDate,task:detail.task||"your scheduled task",target:detail.target||"",quietSchoolHours:isTTTQuietSchoolHour(day,hour),busy:false,message:""});
      setNativeAction({id,action:"snooze"});
    };
    window.addEventListener("mc-ttt-snooze-from-notification",onSnoozeFromNotification);
    return ()=>window.removeEventListener("mc-ttt-snooze-from-notification",onSnoozeFromNotification);
  },[me?.id]);
  const snoozeAlarm = () => {
    if (!alarmPrompt || !me) return;
    window.speechSynthesis?.cancel();
    const key="mc-ttt-snoozes:"+alarmPrompt.id+":"+alarmPrompt.dueDate;
    let count=0;
    try { count=Number(localStorage.getItem(key)||"0"); } catch { /* local storage may be unavailable in restricted webviews */ }
    if(count>=3){setAlarmPrompt((current)=>current?{...current,message:"You have used all three snoozes for this task."}:current);return;}
    try { localStorage.setItem(key,String(count+1)); } catch { /* local storage may be unavailable in restricted webviews */ }
    const values={day_of_week:alarmPrompt.day,hour_of_day:alarmPrompt.hour,due_date:alarmPrompt.dueDate,response:"snooze" as const};
    if(!navigator.onLine || !supabase) queueTTT(me.id,{kind:"response",values});
    else void supabase.rpc("mc_ttt_snooze_alarm",{p_day:values.day_of_week,p_hour:values.hour_of_day,p_due_date:values.due_date}).then(({error})=>{
      if(error) setAlarmPrompt((current)=>current?{...current,message:error.message}:null);
    });
    const bridge=nativeAlarmBridge();
    bridge?.stopAlarm?.(alarmPrompt.id+"#ring");
    bridge?.cancelNotification?.(alarmPrompt.id+"#ring");
    const sound=(alarmPrompt.day+alarmPrompt.hour)%2===0?"/audio/ttt/multiplication-a.mp3":"/audio/ttt/multiplication-b.mp3";
    bridge?.scheduleNotificationEx?.(alarmPrompt.id+"#snooze",JSON.stringify({
      at:Date.now()+5*60*1000,repeat:"none",alarm:!alarmPrompt.quietSchoolHours,title:"TTT alarm snoozed",
      body:"Your task is still due: "+alarmPrompt.task+". Choose Yes or No when you are ready.",
      sound:alarmPrompt.quietSchoolHours?"silent":sound,vibrate:false,ringSeconds:alarmPrompt.quietSchoolHours?0:120,openApp:!alarmPrompt.quietSchoolHours,
      actions:[{id:"yes",label:"Yes"},{id:"no",label:"No"},{id:"snooze",label:"Snooze"}]
    }));
    try { localStorage.setItem("mc-ttt-snoozed-label:"+alarmPrompt.id+":"+alarmPrompt.dueDate,"Alarm snoozed"); } catch { /* local storage may be unavailable in restricted webviews */ }
    setAlarmPrompt(null);
  };
  useEffect(()=>{
    if(!nativeAction||!alarmPrompt||nativeAction.id!==alarmPrompt.id)return;
    const action=nativeAction.action;
    setNativeAction(null);
    if(action==="yes"||action==="no")void answerAlarm(action);
    else if(action==="snooze")snoozeAlarm();
  },[nativeAction,alarmPrompt?.id]);
  return <>
    {alarmPrompt ? <div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/75 p-4" role="dialog" aria-modal="true" aria-labelledby="ttt-alarm-title">
      <section className="w-full max-w-md rounded-3xl border-2 border-amber-400 bg-[#fff8e7] p-5 text-[#241b0b] shadow-2xl">
        <p className="text-xs font-black uppercase tracking-widest text-amber-900">Time, Task and Target</p>
        <h2 id="ttt-alarm-title" className="mt-2 text-2xl font-extrabold">It is time for {alarmPrompt.task}.</h2>
        {alarmPrompt.target ? <p className="mt-2 text-sm font-semibold">Target: {alarmPrompt.target}</p> : null}
        <p className="mt-3 text-base font-semibold">Were you able to complete this task?</p>
        <div className="mt-4 grid grid-cols-3 gap-2">
          <button disabled={alarmPrompt.busy} onClick={()=>void answerAlarm("yes")} className="min-h-14 rounded-xl bg-green-700 px-2 font-extrabold text-white">Yes</button>
          <button disabled={alarmPrompt.busy} onClick={()=>void answerAlarm("no")} className="min-h-14 rounded-xl bg-red-700 px-2 font-extrabold text-white">No</button>
          <button disabled={alarmPrompt.busy} onClick={snoozeAlarm} className="min-h-14 rounded-xl border-2 border-amber-800 bg-amber-100 px-2 font-extrabold text-amber-950">Snooze</button>
        </div>
        {alarmPrompt.message ? <p role="status" className="mt-3 text-xs font-semibold">{alarmPrompt.message}</p> : null}
      </section>
    </div> : null}
  </>;
}
