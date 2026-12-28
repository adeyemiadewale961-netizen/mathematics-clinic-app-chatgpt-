import { useEffect, useState } from "react";
import { BellRing, Coins, X } from "lucide-react";
import { supabase } from "@/lib/auth/supabase-client";
import { useClinic } from "@/lib/clinic/store";

type Campaign = {
  id: string; session_id: string; title: string; topic: string; academic_level: number;
  starts_at: string; ends_at: string; coin_price: number; teacher_display_name: string; teacher_clinic_id: string;
  public_link_slug: string;
};
export function StudentTutorialAdPopup() {
  const me=useClinic((state)=>state.me());
  const [campaign,setCampaign]=useState<Campaign|null>(null);
  const [photo,setPhoto]=useState("");
  const [busy,setBusy]=useState(false);
  useEffect(()=>{
    const client=supabase;
    if(me?.role!=="student"||!client){setCampaign(null);return;}
    let active=true;
    const load=async()=>{
      if(document.visibilityState!=="visible")return;
      try{
        const {data,error}=await client.functions.invoke("tutorial-ad-promotion",{body:{action:"active_for_student"}});
        if(!active||error||data?.ok!==true)return;
        setCampaign((data.campaign??null) as Campaign|null);
      }catch{/* Retry on the next app resume. */}
    };
    void load();
    const timer=window.setInterval(()=>void load(),30000);
    const resume=()=>void load();
    document.addEventListener("visibilitychange",resume);
    window.addEventListener("focus",resume);
    return()=>{active=false;window.clearInterval(timer);document.removeEventListener("visibilitychange",resume);window.removeEventListener("focus",resume);};
  },[me?.id,me?.role]);
  useEffect(()=>{
    if(!campaign?.public_link_slug||!supabase){setPhoto("");return;}
    let active=true;let objectUrl="";
    void supabase.functions.invoke("clinic-drive-media",{body:{action:"get_public_teacher_photo",public_link_slug:campaign.public_link_slug}})
      .then(({data,error})=>{if(!active||error||!(data instanceof Blob))return;objectUrl=URL.createObjectURL(data);setPhoto(objectUrl);})
      .catch(()=>undefined);
    return()=>{active=false;if(objectUrl)URL.revokeObjectURL(objectUrl);};
  },[campaign?.id,campaign?.public_link_slug]);
  const record=async(view_action:"clicked"|"dismissed")=>{
    if(!campaign||!supabase)return;
    setBusy(true);
    try{
      await supabase.functions.invoke("tutorial-ad-promotion",{body:{action:"dismiss",campaign_id:campaign.id,view_action}});
      if(view_action==="clicked"){
        const url=window.location.origin+window.location.pathname+"?tutorial_public="+encodeURIComponent(campaign.public_link_slug)+
          "&teacher="+encodeURIComponent(campaign.teacher_display_name)+"&title="+encodeURIComponent(campaign.title)+
          "&topic="+encodeURIComponent(campaign.topic)+"&at="+encodeURIComponent(campaign.starts_at);
        window.location.assign(url);
      }else setCampaign(null);
    }finally{setBusy(false);}
  };
  if(me?.role!=="student"||!campaign)return null;
  return <div className="fixed inset-0 z-[110] flex items-center justify-center bg-black/65 px-4 py-6" role="dialog" aria-modal="true" aria-label="Promoted teacher tutorial">
    <section className="w-full max-w-sm overflow-hidden rounded-3xl border-2 border-amber-400 bg-white text-slate-950 shadow-2xl">
      <div className="flex items-center justify-between bg-amber-300 px-4 py-3"><span className="inline-flex items-center gap-2 text-xs font-black uppercase tracking-wide"><BellRing className="size-4"/>Teacher tutorial promotion</span><button type="button" disabled={busy} onClick={()=>void record("dismissed")} aria-label="Dismiss promoted tutorial" className="rounded-full p-1 text-slate-900"><X className="size-5"/></button></div>
      <div className="p-4">
        <div className="flex items-center gap-3">
          {photo?<img src={photo} alt={campaign.teacher_display_name+" profile"} className="size-16 rounded-full border-2 border-amber-300 object-cover"/>:<div className="flex size-16 items-center justify-center rounded-full bg-slate-100 text-xl font-black">{campaign.teacher_display_name?.slice(0,1)??"T"}</div>}
          <div className="min-w-0"><p className="text-sm font-black">{campaign.teacher_display_name}</p><p className="text-xs font-semibold text-slate-600">{campaign.teacher_clinic_id} · Mathematics Clinic Teacher</p></div>
        </div>
        <h2 className="mt-4 text-xl font-black leading-tight">{campaign.title}</h2>
        <p className="mt-1 text-sm font-bold text-slate-700">{campaign.topic}</p>
        <p className="mt-3 text-xs font-semibold text-slate-600">Class starts: {new Date(campaign.starts_at).toLocaleString("en-NG")}</p>
        <p className="mt-3 flex items-center gap-2 rounded-xl bg-amber-50 p-3 text-sm font-black text-slate-950"><Coins className="size-5 text-amber-700"/>{Number(campaign.coin_price??0)===0?"Free tutorial":Number(campaign.coin_price)+" purchased coins to join"}</p>
        <p className="mt-2 text-[11px] leading-5 text-slate-600">This is a teacher-organised third-party tutorial. Review the class details before accepting. Earned competition coins cannot pay for this lesson.</p>
        <button type="button" disabled={busy} onClick={()=>void record("clicked")} className="mt-4 min-h-12 w-full rounded-xl bg-slate-950 px-4 text-sm font-black text-white disabled:opacity-50">View tutorial and decide</button>
        <button type="button" disabled={busy} onClick={()=>void record("dismissed")} className="mt-2 min-h-10 w-full rounded-xl border border-slate-300 px-4 text-xs font-bold text-slate-700 disabled:opacity-50">Not now</button>
      </div>
    </section>
  </div>;
}
