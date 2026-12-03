import { useState } from "react";
import { Btn, Card, Field, Area } from "@/components/clinic/chrome";
import { detectQuestions } from "@/lib/clinic/scan.fn";
import { SAMPLE_PAGE, splitPageText, type SplitQuestion } from "@/lib/clinic/split-page";
import { useClinic } from "@/lib/clinic/store";
import { CHOICES, LEVELS, type Choice, type Level, type ScanBox } from "@/lib/clinic/types";

function shrink(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read that photo."));
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, 1100 / Math.max(img.width, img.height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve(String(reader.result));
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/jpeg", 0.62));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

function toBoxes(found: SplitQuestion[], level: Level, topic: string): ScanBox[] {
  return found.map((q, i) => ({
    id: `scan-${Date.now()}-${i}`,
    examType: q.examType,
    year: q.year,
    prompt: q.prompt,
    options: q.options,
    correct: q.correct,
    level,
    crossLevels: [],
    difficulty: "medium",
    topic,
    kept: true,
    checked: false,
    status: "inbox",
  }));
}

export function MultiScan({ level, topic }: { level: Level; topic: string }) {
  const boxes = useClinic((s) => s.scanBoxes) ?? [];
  const loadScan = useClinic((s) => s.loadScan);
  const patchScan = useClinic((s) => s.patchScan);
  const saveScanDrafts = useClinic((s) => s.saveScanDrafts);
  const approveScan = useClinic((s) => s.approveScan);
  const flash = useClinic((s) => s.flash);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [paste, setPaste] = useState("");

  const keptDrafts = boxes.filter((b) => b.kept && b.status === "draft");
  const unchecked = keptDrafts.filter((b) => !b.checked).length;

  async function onFile(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setNote("");
    try {
      const image = await shrink(file);
      const found = await detectQuestions({ data: { image } });
      loadScan(toBoxes(found.questions, level, topic));
      setNote(`${found.questions.length} boxes. Solutions were left out. Unbox any you do not want, then bulk-save.`);
    } catch (err) {
      setNote(err instanceof Error ? err.message : "Could not read that page.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <p className="font-semibold">Multi detector</p>
      <p className="mt-1 text-sm text-muted">
        Snap a whole page. Each exam item becomes its own box: exam type, question, options, and the answer at the end of the solution. The solution itself is not kept. If an item has no option E, E is left out.
      </p>
      <p className="mt-2 text-sm">Working level {level} · {topic}. Difficulty starts on medium. You still confirm it on each box.</p>
      <label className="mt-3 flex min-h-11 cursor-pointer items-center justify-center rounded-2xl bg-navy px-4 font-semibold text-paper">
        {busy ? "Reading the page…" : "Snap or upload a page"}
        <input
          className="sr-only"
          type="file"
          accept="image/*"
          capture="environment"
          disabled={busy}
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            void onFile(file);
          }}
        />
      </label>
      <div className="mt-2 flex flex-wrap gap-2">
        <Btn
          tone="paper"
          onClick={() => {
            const found = splitPageText(SAMPLE_PAGE);
            loadScan(toBoxes(found, level, topic));
            setNote(`${found.length} boxes from the sample page. Nothing is live yet.`);
          }}
        >
          Try the sample page
        </Btn>
      </div>
      <Area className="mt-2" value={paste} onChange={(e) => setPaste(e.target.value)} placeholder="Or paste the page text if the photo is hard to read" aria-label="Pasted page" />
      <Btn
        className="mt-2"
        tone="ghost"
        onClick={() => {
          const found = splitPageText(paste);
          if (!found.length) {
            setNote("No numbered exam items were found in that text.");
            return;
          }
          loadScan(toBoxes(found, level, topic));
          setNote(`${found.length} boxes from the pasted text.`);
        }}
      >
        Split pasted text
      </Btn>
      {note ? <p className="mt-2 text-sm font-semibold">{note}</p> : null}

      {boxes.some((b) => b.status !== "approved") ? (
        <div className="mt-3 space-y-2">
          <p className="text-sm font-semibold">
            {boxes.filter((b) => b.kept && b.status !== "approved").length} kept
            {boxes.some((b) => b.status === "draft") ? " · bulk draft, not checked one by one yet" : ""}
          </p>
          {boxes.filter((b) => b.status !== "approved").map((box, index) => (
            <article key={box.id} className={`rounded-2xl border p-3 ${box.kept ? "border-line bg-paper" : "border-line opacity-50"}`}>
              <div className="flex items-start justify-between gap-2">
                <p className="text-xs font-semibold text-clinic">
                  Box {index + 1} · {box.examType} {box.year} · {box.options.length} options · answer {box.correct || "?"}
                  {box.checked ? " · checked" : ""}
                  {box.status === "draft" ? " · draft" : ""}
                </p>
                <button type="button" className="text-sm font-semibold underline" onClick={() => patchScan(box.id, { kept: !box.kept })}>
                  {box.kept ? "Unbox" : "Keep"}
                </button>
              </div>
              <p className="mt-1 font-semibold">{box.prompt}</p>
              <ul className="mt-1 text-sm">
                {box.options.map((option, i) => (
                  <li key={`${box.id}-${i}`}>{CHOICES[i]}. {option}</li>
                ))}
              </ul>
              <button type="button" className="mt-2 text-sm font-semibold text-navy underline" onClick={() => setOpen(open === box.id ? null : box.id)}>
                {open === box.id ? "Close check" : "Check this one"}
              </button>
              {open === box.id ? (
                <div className="mt-2 space-y-2">
                  <Area value={box.prompt} onChange={(e) => patchScan(box.id, { prompt: e.target.value, checked: false })} aria-label="Stem" />
                  {box.options.map((option, i) => (
                    <Field
                      key={`${box.id}-opt-${i}`}
                      value={option}
                      onChange={(e) => {
                        const options = [...box.options];
                        options[i] = e.target.value;
                        patchScan(box.id, { options, checked: false });
                      }}
                      aria-label={`Option ${CHOICES[i]}`}
                    />
                  ))}
                  <select
                    className="min-h-11 w-full rounded-2xl border border-line bg-card px-3"
                    value={box.correct}
                    aria-label="Correct letter"
                    onChange={(e) => patchScan(box.id, { correct: e.target.value as Choice, checked: false })}
                  >
                    <option value="">Answer not read</option>
                    {box.options.map((_, i) => (
                      <option key={CHOICES[i]} value={CHOICES[i]}>Answer {CHOICES[i]}</option>
                    ))}
                  </select>
                  <select
                    className="min-h-11 w-full rounded-2xl border border-line bg-card px-3"
                    value={box.level}
                    aria-label="Level"
                    onChange={(e) => patchScan(box.id, { level: Number(e.target.value) as Level })}
                  >
                    {LEVELS.map((item) => <option key={item.id} value={item.id}>Level {item.id}</option>)}
                  </select>
                  <p className="text-sm font-semibold">Also offer on</p>
                  <div className="flex flex-wrap gap-2">
                    {LEVELS.filter((item) => item.id !== box.level).map((item) => {
                      const on = box.crossLevels.includes(item.id);
                      return (
                        <Btn
                          key={item.id}
                          tone={on ? "navy" : "ghost"}
                          onClick={() =>
                            patchScan(box.id, {
                              crossLevels: on ? box.crossLevels.filter((n) => n !== item.id) : [...box.crossLevels, item.id],
                            })
                          }
                        >
                          Level {item.id}
                        </Btn>
                      );
                    })}
                  </div>
                  <select
                    className="min-h-11 w-full rounded-2xl border border-line bg-card px-3"
                    value={box.difficulty}
                    aria-label="Difficulty"
                    onChange={(e) => patchScan(box.id, { difficulty: e.target.value as ScanBox["difficulty"] })}
                  >
                    <option value="easy">Easy</option>
                    <option value="medium">Medium</option>
                    <option value="hard">Hard</option>
                  </select>
                  <Btn
                    onClick={() => {
                      patchScan(box.id, { checked: true });
                      setOpen(null);
                      flash("This box is marked checked. It is still not live.");
                    }}
                  >
                    Mark checked
                  </Btn>
                </div>
              ) : null}
            </article>
          ))}
          <Btn
            className="w-full"
            onClick={() => {
              const msg = saveScanDrafts();
              setNote(msg);
              flash(msg);
            }}
          >
            Bulk save drafts
          </Btn>
          <p className="text-sm text-muted">
            Bulk save does not approve. {unchecked ? `${unchecked} draft${unchecked === 1 ? "" : "s"} still unchecked.` : "Checked drafts can be approved one by one or together."}
          </p>
          <div className="flex flex-wrap gap-2">
            <Btn
              tone="paper"
              onClick={() => {
                const msg = approveScan(keptDrafts.filter((b) => b.checked).map((b) => b.id));
                setNote(msg);
                flash(msg);
              }}
            >
              Approve checked only
            </Btn>
          </div>
        </div>
      ) : null}
    </Card>
  );
}
