import { useEffect, useMemo, useRef, useState, type ReactNode, type PointerEvent as ReactPointerEvent } from "react";
import { GripVertical, ArrowUp, ArrowDown } from "lucide-react";
import { supabase } from "@/lib/auth/supabase-client";

export type CustomerMenuItem = { id: string; label: string; content: ReactNode; visible?: boolean };

export function CustomerMenuGrid({ items, menuKey = "home_tiles", columns = 4 }: {
  items: CustomerMenuItem[];
  menuKey?: "home_tiles";
  columns?: number;
}) {
  const defaultIds = items.map((item) => item.id).join("|");
  const defaults = useMemo(() => defaultIds ? defaultIds.split("|") : [], [defaultIds]);
  const [order, setOrder] = useState<string[]>(defaults);
  const [canManage, setCanManage] = useState(false);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [note, setNote] = useState("");
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const dragRef = useRef<{ id: string; pointerId: number; timer: number | null; started: boolean } | null>(null);

  useEffect(() => {
    let active = true;
    const load = async () => {
      if (!supabase) return;
      const { data, error } = await supabase.functions.invoke("director-control", { body: { action: "customer_menu_layout_get", menu_key: menuKey } });
      if (!active || error || data?.error) return;
      if (Array.isArray(data?.item_order)) setOrder((data.item_order as string[]).filter((id) => defaults.includes(id)));
      setCanManage(Boolean(data?.can_manage));
    };
    void load();
    const channel = supabase?.channel("mc-customer-menu-" + menuKey)
      .on("postgres_changes", { event: "*", schema: "public", table: "mc_customer_menu_layout", filter: "menu_key=eq." + menuKey }, () => { void load(); })
      .subscribe();
    return () => { active = false; if (channel && supabase) void supabase.removeChannel(channel); };
  }, [defaults, menuKey]);

  const ordered = useMemo(() => {
    const byId = new Map(items.map((item) => [item.id, item]));
    const saved = order.map((id) => byId.get(id)).filter((item): item is CustomerMenuItem => Boolean(item));
    const missing = items.filter((item) => !order.includes(item.id));
    return [...saved, ...missing].filter((item) => item.visible !== false);
  }, [items, order]);

  const persistMove = async (fromId: string, toId: string) => {
    const from = order.indexOf(fromId);
    const to = order.indexOf(toId);
    if (from < 0 || to < 0 || from === to) return;
    const next = [...order];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved!);
    setOrder(next);
    setSaving(true); setNote("");
    try {
      if (!supabase) throw new Error("Secure menu service is unavailable.");
      const { data, error } = await supabase.functions.invoke("director-control", { body: { action: "customer_menu_layout_save", menu_key: menuKey, item_order: next } });
      if (error || data?.error) throw new Error(data?.error || error?.message || "Menu order could not be saved.");
      setNote("Customer menu order saved.");
    } catch (cause) {
      setOrder(order);
      setNote(cause instanceof Error ? cause.message : "Menu order could not be saved.");
    } finally { setSaving(false); }
  };

  const startDrag = (event: ReactPointerEvent<HTMLButtonElement>, id: string) => {
    if (!editing) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    const current = { id, pointerId: event.pointerId, timer: null as number | null, started: false };
    current.timer = window.setTimeout(() => { current.started = true; setDragging(id); }, 240);
    dragRef.current = current;
  };
  const moveDrag = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const current = dragRef.current;
    if (!current || current.pointerId !== event.pointerId || !current.started) return;
    const target = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>("[data-menu-order-id]");
    setOver(target?.dataset.menuOrderId ?? null);
  };
  const endDrag = (event: React.PointerEvent<HTMLButtonElement>) => {
    const current = dragRef.current;
    if (!current || current.pointerId !== event.pointerId) return;
    if (current.timer !== null) window.clearTimeout(current.timer);
    const target = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>("[data-menu-order-id]")?.dataset.menuOrderId;
    if (current.started && target && target !== current.id) void persistMove(current.id, target);
    dragRef.current = null; setDragging(null); setOver(null);
  };
  const moveBy = (id: string, delta: number) => {
    const index = order.indexOf(id);
    const target = order[index + delta];
    if (target) void persistMove(id, target);
  };

  return <section>
    {canManage ? <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
      <button type="button" onClick={() => setEditing((value) => !value)} className="min-h-9 rounded-xl border border-line bg-card px-3 text-xs font-semibold">
        {editing ? "Finish arranging" : "Arrange customer menu"}
      </button>
      {saving ? <span className="text-xs text-muted">Saving order…</span> : null}
    </div> : null}
    {editing ? <p className="mb-2 text-xs text-muted">Press and hold the grip, then drag a tile to its new position. Use the arrows as an alternative.</p> : null}
    <div className="grid gap-2" style={{ gridTemplateColumns: columns === 4 ? "repeat(auto-fit, minmax(min(100%, 104px), 1fr))" : `repeat(${columns}, minmax(0, 1fr))` }}>
      {ordered.map((item) => <div key={item.id} data-menu-order-id={item.id} className={`relative min-w-0 rounded-2xl ${item.id === "nav.difficult" ? "col-span-full w-full" : ""} ${dragging === item.id ? "opacity-50 ring-2 ring-clinic" : ""} ${over === item.id ? "ring-2 ring-clinic" : ""}`}>
        {editing ? <div className="absolute right-1 top-1 z-10 flex items-center gap-1 rounded-lg bg-card/95 p-1 shadow">
          <button type="button" aria-label={`Drag ${item.label}`} className="touch-none rounded-md p-1 text-clinic" onPointerDown={(event) => startDrag(event, item.id)} onPointerMove={moveDrag} onPointerUp={endDrag} onPointerCancel={endDrag}><GripVertical className="size-5"/></button>
          <button type="button" aria-label={`Move ${item.label} up`} className="rounded-md p-1" onClick={() => moveBy(item.id, -1)}><ArrowUp className="size-3"/></button>
          <button type="button" aria-label={`Move ${item.label} down`} className="rounded-md p-1" onClick={() => moveBy(item.id, 1)}><ArrowDown className="size-3"/></button>
        </div> : null}
        {item.content}
      </div>)}
    </div>
    {note ? <p role="status" className="mt-2 text-xs text-muted">{note}</p> : null}
  </section>;
}
