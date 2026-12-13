import { useCallback, useEffect, useState } from "react";
import { Pencil, Save, X } from "lucide-react";
import { Btn, Card, Area } from "@/components/clinic/chrome";
import { useClinic } from "@/lib/clinic/store";
import { supabase } from "@/lib/auth/supabase-client";

type Message = { id: string; message: string; active: boolean; starts_at: string | null; ends_at: string | null; created_at: string };

export function MotivationalBoard() {
  const me = useClinic((state) => state.me());
  const [items, setItems] = useState<Message[]>([]);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const refresh = useCallback(async () => {
    if (!supabase) return;
    const { data, error } = await supabase.from("mc_motivational_messages").select("id,message,active,starts_at,ends_at,created_at").eq("active",true).order("created_at",{ascending:false}).limit(12);
    if (error) { setNote("The motivational board could not be loaded."); return; }
    setItems((data ?? []) as Message[]);
    setNote("");
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);
  const add = async () => {
    if (!supabase || !draft.trim()) return;
    setBusy(true); setNote("");
    try {
      const { data: auth } = await supabase.auth.getUser();
      if (!auth.user) throw new Error("Sign in again before editing the board.");
      const result = editingId
        ? await supabase.from("mc_motivational_messages").update({ message:draft.trim(), updated_at:new Date().toISOString(), active:true }).eq("id",editingId)
        : await supabase.from("mc_motivational_messages").insert({ message:draft.trim(), created_by:auth.user.id, active:true });
      if (result.error) throw result.error;
      setDraft(""); setEditingId(null); setEditing(false); await refresh(); setNote(editingId ? "Motivational message updated." : "Motivational message published.");
    } catch (error) { setNote(error instanceof Error ? error.message : "The message could not be saved."); }
    finally { setBusy(false); }
  };
  const deactivate = async (id: string) => {
    if (!supabase) return;
    setBusy(true);
    try {
      const { error } = await supabase.from("mc_motivational_messages").update({ active:false, updated_at:new Date().toISOString() }).eq("id",id);
      if (error) throw error;
      await refresh();
    } catch (error) { setNote(error instanceof Error ? error.message : "The message could not be updated."); }
    finally { setBusy(false); }
  };
  return (
    <Card>
      <div className="flex items-center justify-between gap-2">
        <div><p className="text-xs font-bold uppercase tracking-wide text-clinic">Motivational board</p><h3 className="mt-1 font-semibold">A little encouragement for today</h3></div>
        {me?.role === "lead" ? <Btn tone="ghost" className="min-h-9 px-3 text-xs" onClick={() => setEditing((value)=>!value)}><Pencil className="size-3.5"/> Edit</Btn> : null}
      </div>
      <div className="mt-3 space-y-2">
        {items.length ? items.map((item) => <div key={item.id} className="rounded-xl border border-line bg-card px-3 py-3"><p className="text-sm font-semibold leading-relaxed text-ink">{item.message}</p>{me?.role === "lead" ? <div className="mt-2 flex gap-3"><button disabled={busy} onClick={()=>{setDraft(item.message);setEditingId(item.id);setEditing(true);}} className="text-xs font-semibold text-clinic underline">Edit message</button><button disabled={busy} onClick={()=>void deactivate(item.id)} className="text-xs font-semibold text-muted underline">Remove from board</button></div> : null}</div>) : <p className="rounded-xl bg-card px-3 py-4 text-sm text-muted">Let inspiration find expression. Keep learning, keep growing.</p>}
      </div>
      {editing && me?.role === "lead" ? <div className="mt-3 space-y-2 border-t border-line pt-3">
        <Area value={draft} onChange={(event)=>setDraft(event.target.value)} rows={3} placeholder="Write a motivational message for students, parents and teachers." aria-label="Motivational message"/>
        <div className="flex gap-2"><Btn disabled={busy || !draft.trim()} onClick={()=>void add()}><Save className="size-4"/> {editingId ? "Save changes" : "Publish"}</Btn><Btn tone="ghost" disabled={busy} onClick={()=>{setEditing(false);setDraft("");setEditingId(null);}}><X className="size-4"/> Close</Btn></div>
      </div> : null}
      {note ? <p role="status" className="mt-2 text-xs text-muted">{note}</p> : null}
    </Card>
  );
}
