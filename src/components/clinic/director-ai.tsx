import { useState } from "react";
import { Area, Btn, Card } from "@/components/clinic/chrome";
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
      <p className="text-xs text-muted">For now, Gemini advises and drafts; it does not independently send customer messages or change settings. Those controlled actions will be connected to Director permissions and approval workflows.</p>
    </div>
  );
}
