import { useCallback, useEffect, useState } from "react";
import { Area, Btn, Card } from "@/components/clinic/chrome";
import { supabase } from "@/lib/auth/supabase-client";

type Report = { id: string; department_key: string; period_start: string; period_end: string; auto_metrics: Record<string, number | boolean> };
export function ManagerMonthlyReports() {
  const [reports,setReports]=useState<Report[]>([]);
  const [available,setAvailable]=useState(false);
  const [notes,setNotes]=useState<Record<string,string>>({});
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [notice,setNotice]=useState("");
  const refresh=useCallback(async()=>{
    if(!supabase)return;
    const {data,error}=await supabase.functions.invoke("payroll-control",{body:{action:"reports_list"}});
    if(error||data?.error){setAvailable(false);return;}
    setAvailable(!data.is_director);
    setReports((data.reports??[]) as Report[]);
  },[]);
  useEffect(()=>{void refresh();},[refresh]);
  const groups=Array.from(new Map(reports.map(r=>[r.department_key+":"+r.period_start+":"+r.period_end,r])).values());
  const forward=async(r:Report)=>{
    if(!supabase)return;
    setBusy(true);setError("");setNotice("");
    try{
      const {data,error}=await supabase.functions.invoke("payroll-control",{body:{action:"forward_department_report",period_start:r.period_start,period_end:r.period_end,manager_notes:notes[r.department_key+":"+r.period_start]??""}});
      if(error)throw new Error(error.message||"Report could not be forwarded.");
      if(data?.error)throw new Error(String(data.error));
      setNotice("Gemini summarised the department report and sent it to the Director.");
      await refresh();
    }catch(e){setError(e instanceof Error?e.message:"Report could not be forwarded.");}
    finally{setBusy(false);}
  };
  if(!available)return null;
  return <div className="space-y-3">
    <div><h2 className="font-display text-2xl text-navy">Department reports</h2><p className="text-xs text-muted">Staff task reports are automatically collected. Review and forward your department summary.</p></div>
    {error?<p role="alert" className="text-sm text-miss">{error}</p>:null}
    {notice?<p role="status" className="text-sm text-clinic">{notice}</p>:null}
    {groups.map(r=>{
      const rows=reports.filter(x=>x.department_key===r.department_key&&x.period_start===r.period_start);
      const sum=(key:string)=>rows.reduce((n,x)=>n+Number(x.auto_metrics[key]??0),0);
      return <Card key={r.department_key+":"+r.period_start}>
        <b>{r.department_key.replaceAll("_"," ")}</b>
        <p className="text-xs text-muted">{r.period_start} to {r.period_end} · {rows.length} staff reports</p>
        <div className="mt-2 grid grid-cols-2 gap-2 text-xs">
          <span>Tasks assigned: {sum("tasks_assigned")}</span><span>Completed: {sum("tasks_completed")}</span>
          <span>Completed late: {sum("tasks_completed_late")}</span><span>Missed/overdue: {sum("tasks_overdue_or_missed")}</span>
        </div>
        <Area className="mt-2" rows={2} value={notes[r.department_key+":"+r.period_start]??""} onChange={e=>setNotes(v=>({...v,[r.department_key+":"+r.period_start]:e.target.value}))} placeholder="Manager notes (optional)" aria-label="Manager report notes"/>
        <Btn className="mt-2 w-full" disabled={busy} onClick={()=>void forward(r)}>Gemini summarise and send to Director</Btn>
      </Card>;
    })}
    {!groups.length?<Card><p className="text-sm text-muted">No staff reports are waiting for your review.</p></Card>:null}
  </div>;
}