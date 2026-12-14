import { useCallback, useEffect, useState } from "react";
import { ArrowDown, ArrowUp, ChevronRight, LayoutGrid } from "lucide-react";
import { Btn, Card } from "@/components/clinic/chrome";
import { useClinic } from "@/lib/clinic/store";
import { DEFAULT_HIDDEN_TABS, DEFAULT_MAIN_TABS, DEFAULT_MORE_TABS, TABS, type TabId } from "@/lib/clinic/types";
import { supabase } from "@/lib/auth/supabase-client";

type Layout = { main: TabId[]; more: TabId[]; hidden: TabId[] };
const uniqueTabs = (items: string[], allowed: TabId[]) => [...new Set(items.filter((id): id is TabId => allowed.includes(id as TabId)))];

async function readLayout(): Promise<Layout> {
  if (!supabase) return { main: DEFAULT_MAIN_TABS, more: DEFAULT_MORE_TABS, hidden: DEFAULT_HIDDEN_TABS };
  const { data, error } = await supabase.from("mc_customer_menu_layout").select("menu_key,item_order").in("menu_key", ["main", "more", "hidden"]);
  if (error) throw error;
  const mainRow = data?.find((row) => row.menu_key === "main");
  const moreRow = data?.find((row) => row.menu_key === "more");
  const hiddenRow = data?.find((row) => row.menu_key === "hidden");
  const allowed = TABS.map((tab) => tab.id).filter((id) => id !== "more");
  const main = mainRow ? uniqueTabs(mainRow.item_order ?? [], allowed) : DEFAULT_MAIN_TABS;
  const more = moreRow ? uniqueTabs(moreRow.item_order ?? [], allowed) : DEFAULT_MORE_TABS;
  const hidden = hiddenRow ? uniqueTabs(hiddenRow.item_order ?? [], allowed) : DEFAULT_HIDDEN_TABS;
  const safeMain = [...(main.length ? main : DEFAULT_MAIN_TABS)];
  if (!safeMain.includes("home")) safeMain.unshift("home");
  if (!safeMain.includes("ttt")) safeMain.push("ttt");
  const safeHidden = hidden.filter((id) => id !== "home" && !safeMain.includes(id));
  const safeMore = [...more.filter((id) => !safeMain.includes(id) && !safeHidden.includes(id)), ...allowed.filter((id) => !safeMain.includes(id) && !safeHidden.includes(id) && !more.includes(id))];
  return { main: safeMain, more: safeMore, hidden: safeHidden };
}
export function MoreScreen() {
  const me = useClinic((state) => state.me());
  const setTab = useClinic((state) => state.setTab);
  const push = useClinic((state) => state.push);
  const hidden = useClinic((state) => state.hidden);
  const weekday = new Intl.DateTimeFormat("en-NG", { timeZone: "Africa/Lagos", weekday: "short" }).format(new Date());
  const progressReminder = (me?.role === "teacher" && weekday === "Mon") || ((me?.role === "student" || me?.role === "parent") && weekday === "Sun");
  const [layout, setLayout] = useState<Layout>({ main: DEFAULT_MAIN_TABS, more: DEFAULT_MORE_TABS, hidden: DEFAULT_HIDDEN_TABS });
  useEffect(() => {
    let live = true;
    void readLayout().then((value) => { if (live) setLayout(value); }).catch(() => {});
    const update = () => { void readLayout().then((value) => { if (live) setLayout(value); }).catch(() => {}); };
    window.addEventListener("mc-menu-layout-updated", update);
    return () => { live = false; window.removeEventListener("mc-menu-layout-updated", update); };
  }, []);
  const entries = layout.more
    .map((id) => TABS.find((tab) => tab.id === id))
    .filter((tab): tab is (typeof TABS)[number] => Boolean(tab && !layout.hidden.includes(tab.id) && !hidden.includes(tab.feature) && (tab.id !== "sponsor" || me?.role !== "student")));
  const shortcuts = [
    { id:"videos", label:"Vote on solution videos", feature:"assign.vote" as const, screen:{name:"videos" as const} },
    { id:"associations", label:"Associations", feature:"assoc" as const, screen:{name:"associations" as const} },
    { id:"coins", label:"Coin wallet", feature:"coins.desk" as const, screen:{name:"coins" as const} },
    { id:"directory", label:"People directory", feature:"directory" as const, screen:{name:"directory" as const} },
    { id:"teacher", label:"Teacher studio", feature:"role.teacher" as const, screen:{name:"teacher" as const}, role:"teacher" },
    { id:"parent", label:"Parent desk", feature:"role.parent" as const, screen:{name:"parent" as const}, role:"parent" },
    { id:"settings", label:"Display and app settings", feature:"nav.settings" as const, screen:{name:"settings" as const} },
  ].filter((item) => !hidden.includes(item.feature) && (!("role" in item) || item.role === me?.role));
  const moreItems = [
    ...entries.map((tab) => ({ id: tab.id, label: tab.label, open: () => setTab(tab.id), highlight: tab.id === "progress" && progressReminder })),
    ...shortcuts.map((item) => ({ id: item.id, label: item.label, open: () => push(item.screen), highlight: false })),
  ].sort((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: "base" }));
  return (
    <div className="space-y-3">
      <h2 className="font-display text-3xl text-navy">More</h2>
      <p className="text-sm text-muted">Additional Clinic services and sections.</p>
      <div className="grid grid-cols-2 gap-2">
        {moreItems.map((item) => (
          <button key={item.id} onClick={item.open} className={`flex min-h-16 items-center justify-between gap-2 rounded-2xl border border-line bg-card px-3 py-3 text-left text-sm font-semibold text-ink ${item.highlight ? "mc-progress-blink" : ""}`}>
            <span>{item.label}</span><ChevronRight className="size-4 shrink-0 text-clinic" />
          </button>
        ))}
      </div>
      {!moreItems.length ? <Card>No additional sections are currently available.</Card> : null}
    </div>
  );
}

export function NavigationLayoutControls() {
  const [layout, setLayout] = useState<Layout>({ main: DEFAULT_MAIN_TABS, more: DEFAULT_MORE_TABS, hidden: DEFAULT_HIDDEN_TABS });
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const refresh = useCallback(async () => {
    try { setLayout(await readLayout()); } catch { setMessage("The saved menu layout could not be loaded."); }
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);
  const save = async (next: Layout) => {
    if (!supabase) { setMessage("The secure menu service is unavailable."); return; }
    setBusy(true); setMessage("");
    try {
      const { data: auth } = await supabase.auth.getUser();
      if (!auth.user) throw new Error("Sign in again to save the menu.");
      const { error } = await supabase.from("mc_customer_menu_layout").upsert([
        { menu_key: "main", item_order: next.main, updated_by: auth.user.id },
        { menu_key: "more", item_order: next.more, updated_by: auth.user.id },
        { menu_key: "hidden", item_order: next.hidden, updated_by: auth.user.id },
      ], { onConflict: "menu_key" });
      if (error) throw error;
      setLayout(next);
      window.dispatchEvent(new Event("mc-menu-layout-updated"));
      setMessage("Menu layout saved for everyone.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "The menu layout could not be saved.");
    } finally { setBusy(false); }
  };
  const move = (id: TabId, destination: "main" | "more" | "hidden") => {
    if (id === "home" && destination !== "main") return;
    const next: Layout = { main: layout.main.filter((item) => item !== id), more: layout.more.filter((item) => item !== id), hidden: layout.hidden.filter((item) => item !== id) };
    next[destination] = [...next[destination], id];
    if (!next.main.includes("home")) next.main.unshift("home");
    void save(next);
  };
  const shift = (list: "main" | "more", index: number, direction: -1 | 1) => {
    const next = { ...layout, main: [...layout.main], more: [...layout.more], hidden: [...layout.hidden] };
    const target = index + direction;
    if (target < 0 || target >= next[list].length || (list === "main" && (index === 0 || target === 0))) return;
    [next[list][index], next[list][target]] = [next[list][target]!, next[list][index]!];
    void save(next);
  };
  const renderList = (list: "main" | "more" | "hidden") => (
    <div className="mt-2 space-y-2">
      {layout[list].map((id, index) => {
        const tab = TABS.find((item) => item.id === id);
        if (!tab) return null;
        return (
          <div key={id} className="flex items-center gap-2 rounded-xl border border-line bg-card p-2">
            <div className="min-w-0 flex-1"><p className="text-sm font-semibold">{tab.label}</p><p className="text-[11px] text-muted">{list === "main" ? "Main navigation" : list === "more" ? "More menu" : "Hidden from users"}</p></div>
            {list !== "hidden" ? <><button aria-label="Move up" disabled={busy || index === 0 || (list === "main" && index === 1 && layout.main[0] === "home")} onClick={() => shift(list,index,-1)} className="rounded-lg p-2 disabled:opacity-30"><ArrowUp className="size-4"/></button><button aria-label="Move down" disabled={busy || index === layout[list].length-1} onClick={() => shift(list,index,1)} className="rounded-lg p-2 disabled:opacity-30"><ArrowDown className="size-4"/></button></> : null}
            {id !== "home" ? <Btn tone="ghost" className="min-h-9 px-2 text-xs" disabled={busy} onClick={() => move(id, list === "hidden" ? "more" : "hidden")}>{list === "hidden" ? "Show" : "Hide"}</Btn> : null}
            {list !== "hidden" && id !== "home" ? <Btn tone="ghost" className="min-h-9 px-2 text-xs" disabled={busy} onClick={() => move(id,list === "main" ? "more" : "main")}>{list === "main" ? "More" : "Main"}</Btn> : null}
          </div>
        );
      })}
    </div>
  );
  return (
    <Card>
      <h3 className="font-semibold">Arrange main menu and More</h3>
      <p className="mt-1 text-xs text-muted">Move sections between the main navigation and More, hide sections completely, or restore them. Use the arrows to change order. Home stays pinned first. Changes apply across the app.</p>
      <div className="mt-3"><h4 className="text-sm font-bold">Main navigation</h4>{renderList("main")}</div>
      <div className="mt-4"><h4 className="text-sm font-bold">More menu</h4>{renderList("more")}</div>
      <div className="mt-4"><h4 className="text-sm font-bold">Hidden sections</h4>{renderList("hidden")}</div>
      {message ? <p className="mt-3 text-xs text-muted" role="status">{message}</p> : null}
      <Btn className="mt-3 w-full" tone="ghost" disabled={busy} onClick={() => void refresh()}><LayoutGrid className="size-4"/> Refresh saved menu</Btn>
    </Card>
  );
}
