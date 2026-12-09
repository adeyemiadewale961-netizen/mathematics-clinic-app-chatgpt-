import { useCallback, useEffect, useState } from "react";
import { Area, Btn, Card } from "@/components/clinic/chrome";
import { supabase } from "@/lib/auth/supabase-client";
import { ManagerMonthlyReports } from "@/components/clinic/staff-reports";

type Task = {
  id: string; title: string; description: string; status: string; due_at: string | null;
  staff_response: string; assignee_name: string; assigned_to: string; created_at: string;
};

export function StaffTasksScreen() {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [responses, setResponses] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const refresh = useCallback(async () => {
    if (!supabase) throw new Error("Staff task service is unavailable.");
    const { data, error: invokeError } = await supabase.functions.invoke("director-control", { body: { action: "my_tasks" } });
    if (invokeError) throw new Error(invokeError.message || "Tasks could not be loaded.");
    if (data?.error) throw new Error(String(data.error));
    setTasks((data?.tasks ?? []) as Task[]);
  }, []);
  useEffect(() => {
    void refresh().catch((cause) => setError(cause instanceof Error ? cause.message : "Tasks could not be loaded."));
  }, [refresh]);
  const update = async (taskId: string, status: "in_progress" | "blocked" | "completed") => {
    if (!supabase) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const { data, error: invokeError } = await supabase.functions.invoke("director-control", {
        body: { action: "task_update", task_id: taskId, status, staff_response: responses[taskId] },
      });
      if (invokeError) throw new Error(invokeError.message || "Task update failed.");
      if (data?.error) throw new Error(String(data.error));
      setNotice(status === "completed" ? "Task marked as completed." : status === "blocked" ? "Task marked as blocked." : "Task marked as in progress.");
      await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Task update failed.");
    } finally { setBusy(false); }
  };
  return (
    <div className="space-y-3">\n      <ManagerMonthlyReports/>
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-display text-3xl text-navy">My assigned tasks</h2>
        <Btn tone="ghost" disabled={busy} onClick={() => void refresh()}>Refresh</Btn>
      </div>
      <p className="text-sm text-muted">Tasks sent by the Director appear here. Update progress so the Director can follow your work.</p>
      {error ? <p role="alert" className="text-sm text-miss">{error}</p> : null}
      {notice ? <p role="status" className="text-sm text-clinic">{notice}</p> : null}
      {tasks.filter((task) => task.status !== "cancelled").map((task) => (
        <Card key={task.id}>
          <div className="flex items-start justify-between gap-2">
            <h3 className="font-semibold">{task.title}</h3>
            <span className="rounded-full border border-line px-2 py-1 text-xs">{task.status.replace("_", " ")}</span>
          </div>
          <p className="mt-2 whitespace-pre-wrap text-sm">{task.description}</p>
          {task.due_at ? <p className="mt-2 text-xs text-muted">Due: {new Intl.DateTimeFormat("en-NG", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Lagos" }).format(new Date(task.due_at))} WAT</p> : null}
          <Area className="mt-3" rows={2} value={responses[task.id] ?? task.staff_response ?? ""} onChange={(event) => setResponses((current) => ({ ...current, [task.id]: event.target.value }))} placeholder="Add a progress note or completion report" aria-label="Task progress note" />
          <div className="mt-2 flex flex-wrap gap-2">
            <Btn tone="paper" disabled={busy || task.status === "in_progress"} onClick={() => void update(task.id, "in_progress")}>In progress</Btn>
            <Btn tone="ghost" disabled={busy || task.status === "blocked"} onClick={() => void update(task.id, "blocked")}>Blocked</Btn>
            <Btn disabled={busy || task.status === "completed"} onClick={() => void update(task.id, "completed")}>Complete</Btn>
          </div>
        </Card>
      ))}
      {!tasks.length ? <Card><p className="text-sm text-muted">You have no assigned tasks at the moment.</p></Card> : null}
    </div>
  );
}
