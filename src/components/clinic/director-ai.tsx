import { useCallback, useEffect, useState } from "react";
import { Area, Btn, Card, Field } from "@/components/clinic/chrome";
import { supabase } from "@/lib/auth/supabase-client";

type Turn = { role: "user" | "assistant"; text: string };

export function DirectorAiAssistant() {
  const [prompt, setPrompt] = useState("");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const ask = async () => {
    const question = prompt.trim();
    if (!question || busy) return;
    if (!supabase) {
      setError("Secure Director AI is unavailable. Sign in again.");
      return;
    }
    const nextTurns = [...turns, { role: "user" as const, text: question }];
    setTurns(nextTurns);
    setPrompt("");
    setBusy(true);
    setError("");
    try {
      const context = nextTurns.slice(-10).map((turn) => `${turn.role === "user" ? "Director" : "Assistant"}: ${turn.text}`).join("\n\n");
      const { data, error: invokeError } = await supabase.functions.invoke("clinic-gemini", {
        body: {
          prompt: context,
          systemInstruction: [
            "You are the private Mathematics Clinic Director AI assistant.",
            "Help the Director understand requests, plan work, draft customer-care replies, prepare instructions for managers, and explain app operations.",
            "Do not claim to have changed app settings, assigned staff, sent messages, published content, or modified records. You can only provide advice and drafts in this chat.",
            "Never ask for passwords, PINs, API keys, payment-card details, or private authentication secrets.",
            "When preparing a customer-care reply, be respectful, concise, accurate, and do not invent account facts.",
            "If an action requires account access or an authorised workflow, explain that it needs the relevant app action and approval."
          ].join(" "),
        },
      });
      if (invokeError) throw new Error(invokeError.message || "Gemini request failed.");
      if (data?.error) throw new Error(String(data.error));
      const answer = typeof data?.text === "string" ? data.text.trim() : "";
      if (!answer) throw new Error("Gemini returned an empty response.");
      setTurns((current) => [...current, { role: "assistant", text: answer }]);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Director AI could not respond.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3">
      <div>
        <h3 className="font-semibold">Director AI Assistant</h3>
        <p className="mt-1 text-xs text-muted">Private Gemini assistance for planning, understanding customer messages, drafting replies, and preparing manager instructions.</p>
      </div>
      <Card>
        <p className="text-xs text-muted">You can paste a customer message or describe a task. Do not paste passwords, PINs, payment details, or private authentication information.</p>
        <Area
          className="mt-3"
          value={prompt}
          onChange={(event) => setPrompt(event.target.value)}
          placeholder="Ask Gemini for help…"
          aria-label="Ask Director AI"
        />
        {error ? <p role="alert" className="mt-2 text-sm text-miss">{error}</p> : null}
        <Btn className="mt-2 w-full" disabled={busy || !prompt.trim()} onClick={() => void ask()}>
          {busy ? "Gemini is thinking…" : "Ask Gemini"}
        </Btn>
      </Card>
      {turns.map((turn, index) => (
        <Card key={index}>
          <p className="text-xs font-semibold uppercase text-muted">{turn.role === "user" ? "You" : "Gemini"}</p>
          <p className="mt-2 whitespace-pre-wrap break-words text-sm">{turn.text}</p>
          {turn.role === "assistant" ? (
            <Btn className="mt-2" tone="ghost" onClick={() => void navigator.clipboard?.writeText(turn.text)}>Copy response</Btn>
          ) : null}
        </Card>
      ))}
      <DirectorTaskAssignment />
      <p className="text-xs text-muted">Gemini drafts and advises. Assigning a manager task is a separate Director-confirmed action, and the assignee must update its progress.</p>
    </div>
  );
}


type TaskAssignee = { user_id: string; full_name: string; role: string; branch_id: string | null };
type DirectorTask = { id: string; title: string; description: string; status: string; due_at: string | null; assignee_name: string; created_at: string };

function DirectorTaskAssignment() {
  const [assignees, setAssignees] = useState<TaskAssignee[]>([]);
  const [tasks, setTasks] = useState<DirectorTask[]>([]);
  const [selected, setSelected] = useState("");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [dueAt, setDueAt] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const refresh = useCallback(async () => {
    if (!supabase) return;
    const [taskResult, assigneeResult] = await Promise.all([
      supabase.functions.invoke("director-control", { body: { action: "my_tasks" } }),
      supabase.functions.invoke("director-control", { body: { action: "task_assignees" } }),
    ]);
    if (!taskResult.error && !taskResult.data?.error) setTasks((taskResult.data?.tasks ?? []) as DirectorTask[]);
    if (!assigneeResult.error && !assigneeResult.data?.error) {
      const list = (assigneeResult.data?.assignees ?? []) as TaskAssignee[];
      setAssignees(list);
      if (!selected && list.length) setSelected(list[0].user_id);
    }
  }, [selected]);

  useEffect(() => {
    void refresh().catch((cause) => setError(cause instanceof Error ? cause.message : "Task assignments could not be loaded."));
  }, [refresh]);

  const assign = async () => {
    if (!supabase || !selected || !title.trim() || !description.trim() || busy) return;
    setBusy(true); setError(""); setMessage("");
    try {
      const due = dueAt ? new Date(dueAt + ":00+01:00").toISOString() : undefined;
      const { data, error: invokeError } = await supabase.functions.invoke("director-control", {
        body: { action: "task_create", assigned_to: selected, title: title.trim(), description: description.trim(), due_at: due },
      });
      if (invokeError) throw new Error(invokeError.message || "The task could not be assigned.");
      if (data?.error) throw new Error(String(data.error));
      setMessage(data?.notification_sent === true ? "Task assigned and staff notification created." : "Task assigned. The notification could not be created, so ask the staff member to check My assigned tasks.");
      setTitle(""); setDescription(""); setDueAt("");
      await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Task assignment failed.");
    } finally { setBusy(false); }
  };

  return (
    <Card>
      <h3 className="font-semibold">Assign a task to a manager</h3>
      <p className="mt-1 text-xs text-muted">Choose an authorised staff member, describe the work, and optionally set a deadline. The Director must confirm by pressing Assign task.</p>
      {assignees.length ? <>
        <select className="mt-3 min-h-11 w-full rounded-xl border border-line bg-card px-3 text-sm" value={selected} onChange={(event) => setSelected(event.target.value)} aria-label="Assign task to manager">
          {assignees.map((person) => <option key={person.user_id} value={person.user_id}>{person.full_name} · {person.role}{person.branch_id ? " · branch staff" : ""}</option>)}
        </select>
        <Field className="mt-2" value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Task title" aria-label="Task title" />
        <Area className="mt-2" rows={4} value={description} onChange={(event) => setDescription(event.target.value)} placeholder="What should this manager do? Include the expected result." aria-label="Task instructions" />
        <label className="mt-2 block text-xs text-muted">Optional deadline (Nigeria time)</label>
        <input className="mt-1 min-h-11 w-full rounded-xl border border-line bg-card px-3 text-sm" type="datetime-local" value={dueAt} onChange={(event) => setDueAt(event.target.value)} />
        <Btn className="mt-3 w-full" disabled={busy || !title.trim() || !description.trim()} onClick={() => void assign()}>{busy ? "Assigning…" : "Assign task"}</Btn>
      </> : <p className="mt-3 text-sm text-muted">No active managers or authorised staff accounts are available to receive tasks yet. Assign staff roles first in the Director control panel.</p>}
      {error ? <p role="alert" className="mt-2 text-sm text-miss">{error}</p> : null}
      {message ? <p role="status" className="mt-2 text-sm text-clinic">{message}</p> : null}
      {tasks.length ? <div className="mt-4 border-t border-line pt-3">
        <p className="font-semibold text-sm">Recent assigned tasks</p>
        {tasks.slice(0, 8).map((task) => <div key={task.id} className="mt-2 rounded-xl border border-line p-3">
          <p className="text-sm font-semibold">{task.title}</p>
          <p className="mt-1 text-xs text-muted">{task.assignee_name} · {task.status.replace("_", " ")}</p>
          {task.due_at ? <p className="text-xs text-muted">Due {new Intl.DateTimeFormat("en-NG", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Lagos" }).format(new Date(task.due_at))} WAT</p> : null}
        </div>)}
      </div> : null}
    </Card>
  );
}
