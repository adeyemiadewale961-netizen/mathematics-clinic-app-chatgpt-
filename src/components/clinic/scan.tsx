import { useEffect, useRef, useState } from "react";
import { Btn, Card, Field, Area } from "@/components/clinic/chrome";
import { archiveQuestionScan, detectQuestions } from "@/lib/clinic/scan";
import { SAMPLE_PAGE, splitPageText, type SplitQuestion } from "@/lib/clinic/split-page";
import { createCloudQuestion, saveCloudWrittenSolution, submitCloudQuestion, updateCloudQuestion } from "@/lib/clinic/question-bank";
import { useClinic } from "@/lib/clinic/store";
import { CHOICES, LEVELS, type Choice, type Level, type ScanBox, type LessonTopic } from "@/lib/clinic/types";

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
        if (!ctx) { resolve(String(reader.result)); return; }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/jpeg", 0.62));
      };
      img.onerror = () => reject(new Error("That image could not be opened."));
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}


function PinchZoomPreview({ file }: { file: File }) {
  const [src, setSrc] = useState("");
  const [zoom, setZoom] = useState(1);
  const lastDistance = useRef(0);
  useEffect(() => {
    const reader = new FileReader();
    reader.onload = () => setSrc(String(reader.result ?? ""));
    reader.readAsDataURL(file);
    return () => reader.abort();
  }, [file]);
  const distance = (touches: { item(index: number): { clientX: number; clientY: number } | null }) => {
    const first = touches.item(0);
    const second = touches.item(1);
    if (!first || !second) return 0;
    return Math.hypot(first.clientX - second.clientX, first.clientY - second.clientY);
  };
  return <div className="rounded-2xl border border-line p-2">
    <div className="flex items-center justify-between gap-2 text-xs">
      <span className="font-semibold">Scanned page · pinch with two fingers to zoom</span>
      <button type="button" className="underline" onClick={()=>setZoom(1)}>Reset</button>
    </div>
    <div className="mt-2 h-64 overflow-hidden rounded-xl bg-mist" style={{touchAction:"none"}}
      onTouchStart={(e)=>{if(e.touches.length===2)lastDistance.current=distance(e.touches);}}
      onTouchMove={(e)=>{if(e.touches.length===2){const next=distance(e.touches);if(lastDistance.current>0)setZoom((z)=>Math.min(4,Math.max(1,z*next/lastDistance.current)));lastDistance.current=next;}}}
      onTouchEnd={()=>{lastDistance.current=0;}}>
      {src ? <img src={src} alt="Original scanned question page" draggable={false} className="h-full w-full object-contain" style={{transform:`scale(${zoom})`,transformOrigin:"center",transition:"transform 60ms linear"}}/> : null}
    </div>
    <label className="mt-2 flex items-center gap-2 text-xs">Zoom
      <input aria-label="Zoom scanned page" type="range" min="1" max="4" step="0.1" value={zoom} onChange={(e)=>setZoom(Number(e.target.value))} className="flex-1"/>
      <span>{zoom.toFixed(1)}×</span>
    </label>
  </div>;
}

function announceBankChange() {
  window.dispatchEvent(new Event("mc-question-bank-updated"));
}

function toBoxes(found: SplitQuestion[], level: Level, topic: string, subtopic: string): ScanBox[] {
  return found.map((q, i) => ({
    id: "scan-" + Date.now() + "-" + i,
    examType: q.examType,
    year: q.year,
    sourceQuestionNumber: q.sourceQuestionNumber,
    sourcePart: q.sourcePart,
    prompt: q.prompt,
    options: q.options,
    correct: q.correct,
    writtenSolution: q.writtenSolution,
    level,
    crossLevels: [],
    difficulty: null,
    topic,
    subtopic,
    kept: true,
    checked: false,
    status: "inbox",
  }));
}

function questionInput(box: ScanBox) {
  if (!box.topic.trim()) throw new Error("Select the textbook topic before saving.");
  if (!box.prompt.trim() || box.options.length < 2 || box.options.some((option) => !option.trim())) {
    throw new Error("Complete the question and all displayed options before saving.");
  }
  if (box.correct && (!["A", "B", "C", "D", "E"].includes(box.correct) || CHOICES.indexOf(box.correct) >= box.options.length)) {
    throw new Error("Choose a valid correct-answer letter.");
  }
  return {
    level: box.level,
    topic: box.topic,
    subtopic: box.subtopic.trim() || undefined,
    tags: box.topic === "Not sure" ? ["topic-not-sure"] : [],
    prompt: box.prompt.trim(),
    options: box.options.map((option) => option.trim()),
    ...(box.correct ? { correct_answer: box.correct } : {}),
    exam_type: box.examType || undefined,
    exam_year: box.year || undefined,
    source_question_number: box.sourceQuestionNumber || undefined,
    source_part: box.sourcePart || undefined,
    difficulty: box.difficulty ?? undefined,
    source_kind: "multi_scan" as const,
  };
}

async function saveBoxToCloud(box: ScanBox, onId: (id: string) => void) {
  const input = questionInput(box);
  let questionId = box.cloudQuestionId;
  if (questionId) await updateCloudQuestion(questionId, input);
  else {
    const created = await createCloudQuestion(input);
    questionId = created.question.id;
    onId(questionId);
  }
  if ((box.writtenSolution || "").trim()) await saveCloudWrittenSolution(questionId, box.writtenSolution.trim());
  return questionId;
}

export function SingleScan({ level, topic, subtopic, curriculumTopics }: { level: Level; topic: string; subtopic: string; curriculumTopics: LessonTopic[] }) {
  const [item, setItem] = useState<SplitQuestion | null>(null);
  const [cloudId, setCloudId] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [itemLevel, setItemLevel] = useState<Level>(level);
  const [itemTopic, setItemTopic] = useState(topic);
  const [itemSubtopic, setItemSubtopic] = useState(subtopic);
  const [originalFile, setOriginalFile] = useState<File | null>(null);
  const [archiveOriginal, setArchiveOriginal] = useState(false);
  const [archiveDone, setArchiveDone] = useState(false);
  const [scanBatchId, setScanBatchId] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");

  async function onFile(file: File | undefined) {
    if (!file) return;
    setBusy(true); setNote(""); setItem(null); setCloudId(""); setSubmitted(false);
    setOriginalFile(file); setArchiveDone(false); setScanBatchId(crypto.randomUUID());
    try {
      const image = await shrink(file);
      const found = await detectQuestions({ data: { image } });
      if (found.questions.length !== 1) {
        setNote(found.questions.length
          ? "This photo contains " + found.questions.length + " questions. Use Multi detector for a page with more than one question."
          : "No readable question was found. Try a clearer, closer photo.");
        return;
      }
      setItem(found.questions[0]);
      setItemLevel(level);
      setItemTopic(topic);
      setItemSubtopic(subtopic);
      setNote("Check the extracted question, answer and separate working before saving a draft.");
    } catch (error) {
      setNote(error instanceof Error ? error.message : "The question could not be scanned.");
    } finally { setBusy(false); }
  }

  const saveDraft = async () => {
    if (!item || submitted) return;
    if (!itemTopic.trim()) { setNote("Select the textbook topic before saving."); return; }
    if (!item.prompt.trim() || item.options.length < 2 || item.options.some((option) => !option.trim())) {
      setNote("Complete the question and at least two options before saving."); return;
    }
    setBusy(true); setNote("");
    try {
      const input = {
        level: itemLevel, topic: itemTopic.trim(), subtopic: itemSubtopic.trim() || undefined,
        tags: itemTopic === "Not sure" ? ["topic-not-sure"] : [], prompt: item.prompt.trim(),
        options: item.options.map((option) => option.trim()),
        ...(item.correct ? { correct_answer: item.correct } : {}),
        exam_type: item.examType || undefined, exam_year: item.year || undefined,
        source_question_number: item.sourceQuestionNumber || undefined,
        source_part: item.sourcePart || undefined,
        source_kind: "single_scan" as const,
      };
      let id = cloudId;
      if (id) await updateCloudQuestion(id, input);
      else { const created = await createCloudQuestion(input); id = created.question.id; setCloudId(id); }
      if (item.writtenSolution.trim()) await saveCloudWrittenSolution(id, item.writtenSolution.trim());
      if (archiveOriginal && originalFile && !archiveDone) {
        await archiveQuestionScan(originalFile, scanBatchId, [id]);
        setArchiveDone(true);
      }
      announceBankChange();
      setNote(archiveOriginal ? "Draft saved and original page archived in Google Drive." : "Saved securely as a draft. It is not live and students cannot see it.");
    } catch (error) { setNote(error instanceof Error ? error.message : "The draft could not be saved."); }
    finally { setBusy(false); }
  };

  const submitForReview = async () => {
    if (!item || submitted || !cloudId) { setNote("Save the question draft first."); return; }
    if (!item.correct || CHOICES.indexOf(item.correct) >= item.options.length || item.options.length < 2 || item.options.some((option) => !option.trim())) {
      setNote("Complete the options and confirm the correct answer before submitting for review."); return;
    }
    setBusy(true); setNote("");
    try {
      await updateCloudQuestion(cloudId, {
        level: itemLevel, topic: itemTopic.trim(), subtopic: itemSubtopic.trim() || undefined,
        tags: itemTopic === "Not sure" ? ["topic-not-sure"] : [], prompt: item.prompt.trim(),
        options: item.options.map((option) => option.trim()), correct_answer: item.correct,
        exam_type: item.examType || undefined, exam_year: item.year || undefined,
        source_question_number: item.sourceQuestionNumber || undefined, source_part: item.sourcePart || undefined, source_kind: "single_scan",
      });
      if (item.writtenSolution.trim()) await saveCloudWrittenSolution(cloudId, item.writtenSolution.trim());
      await submitCloudQuestion(cloudId);
      setSubmitted(true);
      announceBankChange();
      setNote("Submitted for staff review. It is not live until an authorised reviewer approves it.");
    } catch (error) { setNote(error instanceof Error ? error.message : "The question could not be submitted."); }
    finally { setBusy(false); }
  };

  return (
    <Card>
      <p className="font-semibold">Single-question scan</p>
      <p className="mt-1 text-sm text-muted">Photograph one question. Gemini 2.5 Flash-Lite extracts the question and keeps printed working in a separate staff-only solution draft.</p>
      {originalFile ? <PinchZoomPreview file={originalFile}/> : null}
      <label className="mt-3 flex min-h-11 cursor-pointer items-center justify-center rounded-2xl bg-navy px-4 font-semibold text-paper">
        {busy ? "Reading question…" : "Snap or upload one question"}
        <input className="sr-only" type="file" accept="image/*" capture="environment" disabled={busy}
          onChange={(e) => { const file=e.target.files?.[0]; e.target.value=""; void onFile(file); }}/>
      </label>
      {originalFile ? <PinchZoomPreview file={originalFile}/> : null}
      {item ? <div className="mt-3 space-y-2">
        <p className="text-xs font-semibold text-clinic">{[item.examType,item.year,item.sourceQuestionNumber ? "Original No. "+item.sourceQuestionNumber : ""].filter(Boolean).join(" · ") || "No examination details"} · {item.options.length} options · answer {item.correct || "not read"}</p>
        <div className="grid grid-cols-3 gap-2">
          <label className="text-xs">Exam type<select className="mt-1 min-h-10 w-full rounded-xl border border-line bg-card px-2" value={item.examType} disabled={submitted} onChange={(e)=>setItem((old)=>old?{...old,examType:e.target.value}:old)}><option value="">Not specified</option>{["WAEC","NECO","NABTEB","JAMB","OTHER"].map((x)=><option key={x} value={x}>{x}</option>)}</select></label>
          <label className="text-xs">Exam year<input className="mt-1 min-h-10 w-full rounded-xl border border-line bg-card px-2" value={item.year} disabled={submitted} onChange={(e)=>setItem((old)=>old?{...old,year:e.target.value}:old)} placeholder="Optional"/></label>
          <label className="text-xs">Original No.<input className="mt-1 min-h-10 w-full rounded-xl border border-line bg-card px-2" value={item.sourceQuestionNumber} disabled={submitted} onChange={(e)=>setItem((old)=>old?{...old,sourceQuestionNumber:e.target.value}:old)} placeholder="e.g. 35"/></label>
        </div>
        <Field value={item.sourcePart} disabled={submitted} onChange={(e)=>setItem((old)=>old?{...old,sourcePart:e.target.value}:old)} placeholder="Printed section / part (optional)"/>
        <Area value={item.prompt} disabled={submitted} onChange={(e)=>setItem((old)=>old?{...old,prompt:e.target.value}:old)} aria-label="Scanned question text"/>
        {item.options.map((option,index)=><Field key={index} value={option} disabled={submitted} onChange={(e)=>setItem((old)=>old?{...old,options:old.options.map((v,i)=>i===index?e.target.value:v)}:old)} placeholder={"Option " + CHOICES[index]} aria-label={"Option " + CHOICES[index]}/>)}
        <div className="flex flex-wrap gap-2">
          {item.options.length < 5 ? <Btn tone="ghost" disabled={submitted} onClick={()=>setItem((old)=>old?{...old,options:[...old.options,""]}:old)}>Add option</Btn> : null}
          {item.options.length > 2 ? <Btn tone="ghost" disabled={submitted} onClick={()=>setItem((old)=>old?{...old,options:old.options.slice(0,-1),correct:old.correct && CHOICES.indexOf(old.correct)<old.options.length-1?old.correct:""}:old)}>Remove last option</Btn> : null}
        </div>
        <label className="block text-sm">Correct answer
          <select className="mt-1 min-h-11 w-full rounded-xl border border-line bg-card px-3" value={item.correct} disabled={submitted} onChange={(e)=>setItem((old)=>old?{...old,correct:e.target.value as Choice | ""}:old)}>
            <option value="">Not confirmed</option>{item.options.map((_,i)=><option key={CHOICES[i]} value={CHOICES[i]}>{CHOICES[i]}</option>)}
          </select>
        </label>
        <div className="grid grid-cols-2 gap-2">
          <label className="text-sm">Level<select className="mt-1 min-h-11 w-full rounded-xl border border-line bg-card px-2" value={itemLevel} disabled={submitted} onChange={(e)=>setItemLevel(Number(e.target.value) as Level)}>{LEVELS.map((x)=><option key={x.id} value={x.id}>Level {x.id}</option>)}</select></label>
          <label className="text-sm">Topic<select className="mt-1 min-h-11 w-full rounded-xl border border-line bg-card px-2" value={itemTopic} disabled={submitted} onChange={(e)=>{setItemTopic(e.target.value);setItemSubtopic("");}}><option value="">Select topic</option><option value="Not sure">Not sure</option>{curriculumTopics.filter((x)=>x.level===itemLevel).map((x)=><option key={x.id} value={x.name}>{x.name}</option>)}</select></label>
        </div>
        <label className="block text-sm">Subtopic (optional)<select className="mt-1 min-h-11 w-full rounded-xl border border-line bg-card px-3" value={itemSubtopic} disabled={submitted} onChange={(e)=>setItemSubtopic(e.target.value)}><option value="">Not selected</option><option value="Not sure">Not sure</option>{curriculumTopics.find((x)=>x.level===itemLevel&&x.name===itemTopic)?.subs.map((x)=><option key={x.id} value={x.name}>{x.name}</option>)}</select></label>
        <details className="rounded-xl border border-line p-3">
          <summary className="cursor-pointer text-sm font-semibold">Separate written solution draft (staff only)</summary>
          <Area className="mt-2" value={item.writtenSolution} disabled={submitted} onChange={(e)=>setItem((old)=>old?{...old,writtenSolution:e.target.value}:old)} aria-label="Written solution draft"/>
          <p className="mt-1 text-xs text-muted">This working is stored separately and is not visible to students before approval and release.</p>
        </details>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={archiveOriginal} disabled={busy || archiveDone} onChange={(e)=>setArchiveOriginal(e.target.checked)}/>Save original scanned page to Google Drive</label>
        {archiveDone ? <p className="text-xs text-clinic">Original page archived automatically in Question Bank / Original Scans.</p> : null}
        <div className="flex flex-wrap gap-2">
          <Btn disabled={busy || submitted || !itemTopic.trim()} onClick={()=>void saveDraft()}>{busy?"Saving…":"Save secure draft"}</Btn>
          <Btn tone="paper" disabled={busy || submitted || !cloudId || !item.correct} onClick={()=>void submitForReview()}>Submit for review</Btn>
        </div>
      </div> : null}
      {note ? <p role="status" className="mt-2 text-sm font-semibold">{note}</p> : null}
    </Card>
  );
}

export function MultiScan({ level, topic, subtopic, curriculumTopics }: { level: Level; topic: string; subtopic: string; curriculumTopics: LessonTopic[] }) {
  const boxes = useClinic((s) => s.scanBoxes) ?? [];
  const loadScan = useClinic((s) => s.loadScan);
  const patchScan = useClinic((s) => s.patchScan);
  const flash = useClinic((s) => s.flash);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [paste, setPaste] = useState("");
  const [originalFile, setOriginalFile] = useState<File | null>(null);
  const [archiveOriginal, setArchiveOriginal] = useState(false);
  const [archiveDone, setArchiveDone] = useState(false);
  const [scanBatchId, setScanBatchId] = useState("");

  const keptBoxes = boxes.filter((b) => b.kept && b.status !== "pending_review" && b.status !== "approved");
  const readyToSubmit = boxes.filter((b) => b.kept && b.checked && b.status === "draft" && Boolean(b.cloudQuestionId));
  const unchecked = keptBoxes.filter((b) => !b.checked).length;

  async function onFile(file: File | undefined) {
    if (!file) return;
    setBusy(true); setNote(""); setOriginalFile(file); setArchiveDone(false); setScanBatchId(crypto.randomUUID());
    try {
      const image = await shrink(file);
      const found = await detectQuestions({ data: { image } });
      if (!found.questions.length) { setNote("No readable questions were found. Try a clearer photo."); return; }
      loadScan(toBoxes(found.questions, level, topic, subtopic));
      setNote(found.questions.length + " question boxes. Printed working is separated from each question and will be saved as a staff-only draft.");
    } catch (err) { setNote(err instanceof Error ? err.message : "Could not read that page."); }
    finally { setBusy(false); }
  }

  const saveDrafts = async () => {
    if (!keptBoxes.length) { setNote("Keep at least one question box before saving."); return; }
    setBusy(true); setNote("");
    let saved = 0; const savedIds: string[] = []; const failures: string[] = [];
    for (const box of keptBoxes) {
      try {
        const id = await saveBoxToCloud(box, (createdId) => patchScan(box.id, { cloudQuestionId: createdId }));
        patchScan(box.id, { status: "draft", cloudQuestionId: id });
        savedIds.push(id);
        saved++;
      } catch (error) {
        failures.push("Box " + (boxes.findIndex((x)=>x.id===box.id)+1) + ": " + (error instanceof Error ? error.message : "save failed"));
      }
    }
    if (saved && archiveOriginal && originalFile && !archiveDone) {
      try { await archiveQuestionScan(originalFile, scanBatchId, savedIds); setArchiveDone(true); }
      catch (error) { failures.push("Original page archive: " + (error instanceof Error ? error.message : "Google Drive upload failed")); }
    }
    if (saved) announceBankChange();
    setNote(failures.length ? saved + " drafts saved. " + failures.join(" · ") : saved + (archiveOriginal ? " question drafts saved and original page archived in Google Drive." : " question drafts saved securely. None are live; students cannot see them."));
    setBusy(false);
  };

  const submitChecked = async () => {
    if (!readyToSubmit.length) { setNote("Save drafts and mark complete questions checked before submitting."); return; }
    setBusy(true); setNote("");
    let submitted = 0; const failures: string[] = [];
    for (const box of readyToSubmit) {
      try {
        if (!box.correct || CHOICES.indexOf(box.correct) >= box.options.length) throw new Error("Confirm the correct answer before review.");
        const savedId = await saveBoxToCloud(box, (createdId) => patchScan(box.id, { cloudQuestionId: createdId }));
        await submitCloudQuestion(savedId);
        patchScan(box.id, { status: "pending_review", cloudQuestionId: savedId });
        submitted++;
      } catch (error) {
        failures.push("Box " + (boxes.findIndex((x)=>x.id===box.id)+1) + ": " + (error instanceof Error ? error.message : "submit failed"));
      }
    }
    if (submitted) announceBankChange();
    setNote(failures.length ? submitted + " submitted. " + failures.join(" · ") : submitted + " questions submitted for staff review. They are not live until approved.");
    setBusy(false);
  };

  return (
    <Card>
      <p className="font-semibold">Multi detector</p>
      <p className="mt-1 text-sm text-muted">Snap a whole page. Each exam item becomes its own question draft. Printed working is kept separately from the question; the answer key remains private.</p>
      <p className="mt-2 text-sm">Working level {level} · {topic || "topic not selected"}. Examination details and difficulty are optional. Confirm each question and answer before review.</p>
      <label className="mt-3 flex min-h-11 cursor-pointer items-center justify-center rounded-2xl bg-navy px-4 font-semibold text-paper">
        {busy ? "Reading the page…" : "Snap or upload a page"}
        <input className="sr-only" type="file" accept="image/*" capture="environment" disabled={busy}
          onChange={(e)=>{const file=e.target.files?.[0];e.target.value="";void onFile(file);}}/>
      </label>
      <label className="mt-2 flex items-center gap-2 text-sm"><input type="checkbox" checked={archiveOriginal} disabled={busy || archiveDone} onChange={(e)=>setArchiveOriginal(e.target.checked)}/>Save original scanned page to Google Drive</label>
      {archiveDone ? <p className="text-xs text-clinic">Original page archived automatically in Question Bank / Original Scans.</p> : null}
      <div className="mt-2 flex flex-wrap gap-2">
        <Btn tone="paper" disabled={busy} onClick={()=>{const found=splitPageText(SAMPLE_PAGE);loadScan(toBoxes(found,level,topic,subtopic));setNote(found.length + " sample boxes. Save them as drafts to put them in the cloud bank.");}}>Try demo page</Btn>
      </div>
      <Area className="mt-2" value={paste} onChange={(e)=>setPaste(e.target.value)} placeholder="Or paste the page text if the photo is hard to read" aria-label="Pasted page"/>
      <Btn className="mt-2" tone="ghost" disabled={busy} onClick={()=>{const found=splitPageText(paste);if(!found.length){setNote("No numbered exam items were found in that text.");return;}loadScan(toBoxes(found,level,topic,subtopic));setNote(found.length + " question boxes from the pasted text.");}}>Split pasted text</Btn>
      {note ? <p role="status" className="mt-2 text-sm font-semibold">{note}</p> : null}
      {boxes.some((b)=>b.status!=="approved") ? <div className="mt-3 space-y-2">
        <p className="text-sm font-semibold">{boxes.filter((b)=>b.kept&&b.status!=="approved").length} kept · {boxes.filter((b)=>b.status==="pending_review").length} submitted for review</p>
        {boxes.filter((b)=>b.status!=="approved").map((box,index)=><article key={box.id} className={"rounded-2xl border p-3 " + (box.kept?"border-line bg-paper":"border-line opacity-50")}>
          <div className="flex items-start justify-between gap-2">
            <p className="text-xs font-semibold text-clinic">Box {index+1} · {[box.examType,box.year,box.sourceQuestionNumber ? "Original No. "+box.sourceQuestionNumber : "",box.sourcePart].filter(Boolean).join(" · ") || "No exam details"} · {box.options.length} options · answer {box.correct||"?"} · {(box.status || "inbox").replace("_"," ")}</p>
            {box.status!=="pending_review" ? <button type="button" className="text-sm font-semibold underline" onClick={()=>patchScan(box.id,{kept:!box.kept})}>{box.kept?"Unbox":"Keep"}</button> : null}
          </div>
          <p className="mt-1 font-semibold">{box.prompt}</p>
          <ul className="mt-1 text-sm">{box.options.map((option,i)=><li key={box.id+"-"+i}>{CHOICES[i]}. {option}</li>)}</ul>
          <p className="mt-1 text-xs text-muted">{(box.writtenSolution || "").trim() ? "Separate written working captured" : "No written working detected"}{box.cloudQuestionId ? " · Saved to cloud" : ""}</p>
          {box.status!=="pending_review" ? <button type="button" className="mt-2 text-sm font-semibold text-navy underline" onClick={()=>setOpen(open===box.id?null:box.id)}>{open===box.id?"Close check":"Check / edit this question"}</button> : null}
          {open===box.id ? <div className="mt-2 space-y-2">
            <div className="grid grid-cols-3 gap-2">
              <label className="text-xs">Exam<select className="mt-1 min-h-10 w-full rounded-xl border border-line bg-card px-2" value={box.examType} onChange={(e)=>patchScan(box.id,{examType:e.target.value,checked:false})}><option value="">Not specified</option>{["WAEC","NECO","NABTEB","JAMB","OTHER"].map((x)=><option key={x} value={x}>{x}</option>)}</select></label>
              <label className="text-xs">Year<input className="mt-1 min-h-10 w-full rounded-xl border border-line bg-card px-2" value={box.year} onChange={(e)=>patchScan(box.id,{year:e.target.value,checked:false})}/></label>
              <label className="text-xs">Original No.<input className="mt-1 min-h-10 w-full rounded-xl border border-line bg-card px-2" value={box.sourceQuestionNumber} onChange={(e)=>patchScan(box.id,{sourceQuestionNumber:e.target.value,checked:false})}/></label>
              <label className="text-xs col-span-3">Part / section<input className="mt-1 min-h-10 w-full rounded-xl border border-line bg-card px-2" value={box.sourcePart} onChange={(e)=>patchScan(box.id,{sourcePart:e.target.value,checked:false})} placeholder="Optional e.g. Section A"/></label>
            </div>
            <Area value={box.prompt} onChange={(e)=>patchScan(box.id,{prompt:e.target.value,checked:false})} aria-label="Question text"/>
            {box.options.map((option,i)=><Field key={box.id+"-opt-"+i} value={option} onChange={(e)=>{const options=[...box.options];options[i]=e.target.value;patchScan(box.id,{options,checked:false});}} placeholder={"Option "+CHOICES[i]} aria-label={"Option "+CHOICES[i]}/>)}
            <div className="flex flex-wrap gap-2">
              {box.options.length < 5 ? <Btn tone="ghost" onClick={()=>patchScan(box.id,{options:[...box.options,""],checked:false})}>Add option</Btn> : null}
              {box.options.length > 2 ? <Btn tone="ghost" onClick={()=>patchScan(box.id,{options:box.options.slice(0,-1),correct:box.correct && CHOICES.indexOf(box.correct)<box.options.length-1?box.correct:"",checked:false})}>Remove last option</Btn> : null}
            </div>
            <select className="min-h-11 w-full rounded-xl border border-line bg-card px-3" value={box.correct} aria-label="Correct letter" onChange={(e)=>patchScan(box.id,{correct:e.target.value as Choice | "",checked:false})}>
              <option value="">Answer not confirmed</option>{box.options.map((_,i)=><option key={CHOICES[i]} value={CHOICES[i]}>Answer {CHOICES[i]}</option>)}
            </select>
            <select className="min-h-11 w-full rounded-xl border border-line bg-card px-3" value={box.level} aria-label="Level" onChange={(e)=>patchScan(box.id,{level:Number(e.target.value) as Level,checked:false})}>{LEVELS.map((item)=><option key={item.id} value={item.id}>Level {item.id}</option>)}</select>
            <select className="min-h-11 w-full rounded-xl border border-line bg-card px-3" value={box.topic} aria-label="Topic" onChange={(e)=>patchScan(box.id,{topic:e.target.value,subtopic:"",checked:false})}><option value="">Select topic</option><option value="Not sure">Not sure</option>{curriculumTopics.filter((x)=>x.level===box.level).map((x)=><option key={x.id} value={x.name}>{x.name}</option>)}</select>
            <select className="min-h-11 w-full rounded-xl border border-line bg-card px-3" value={box.subtopic} aria-label="Subtopic" onChange={(e)=>patchScan(box.id,{subtopic:e.target.value,checked:false})}><option value="">Not selected</option><option value="Not sure">Not sure</option>{curriculumTopics.find((x)=>x.level===box.level&&x.name===box.topic)?.subs.map((x)=><option key={x.id} value={x.name}>{x.name}</option>)}</select>
            
            <details className="rounded-xl border border-line p-3"><summary className="cursor-pointer text-sm font-semibold">Separate written solution draft</summary><Area className="mt-2" value={box.writtenSolution || ""} onChange={(e)=>patchScan(box.id,{writtenSolution:e.target.value})} aria-label="Written solution draft"/><p className="mt-1 text-xs text-muted">Stored separately from the question; not student-visible before review and release.</p></details>
            <Btn disabled={busy || !box.prompt.trim() || box.options.some((x)=>!x.trim()) || box.options.length<2 || !box.correct || CHOICES.indexOf(box.correct)>=box.options.length} onClick={()=>{patchScan(box.id,{checked:true});setOpen(null);flash("Question checked. Save it as a cloud draft before submitting for review.");}}>Mark checked</Btn>
          </div> : null}
        </article>)}
        <Btn className="w-full" disabled={busy || keptBoxes.length===0} onClick={()=>void saveDrafts()}>{busy?"Saving…":"Bulk save kept questions as drafts"}</Btn>
        <p className="text-sm text-muted">Saving creates secure drafts only. {unchecked ? unchecked + " kept question(s) still need checking." : "Checked drafts can be submitted to staff review."}</p>
        <Btn tone="paper" disabled={busy || readyToSubmit.length===0} onClick={()=>void submitChecked()}>{busy?"Submitting…":"Submit " + readyToSubmit.length + " checked question(s) for review"}</Btn>
      </div> : null}
    </Card>
  );
}
