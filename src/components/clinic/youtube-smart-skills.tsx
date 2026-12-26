import { useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/auth/supabase-client";

type SmartVideo={id:string;title:string;description:string|null;youtube_video_id:string;thumbnail_url:string|null;scheduled_publish_at:string|null};

export function YouTubeSmartSkills(){
  const [videos,setVideos]=useState<SmartVideo[]>([]);
  const [active,setActive]=useState(0);
  const host=useRef<HTMLDivElement|null>(null);
  const player=useRef<any>(null);
  const videosRef=useRef<SmartVideo[]>([]);
  const activeRef=useRef(0);
  useEffect(()=>{videosRef.current=videos;},[videos]);
  useEffect(()=>{activeRef.current=active;},[active]);
  useEffect(()=>{
    const client=supabase;
    if(!client)return;
    let live=true;
    const load=async()=>{
      const now=new Date().toISOString();
      const {data,error}=await client.from("mc_lesson_videos").select("id,title,description,youtube_video_id,thumbnail_url,scheduled_publish_at").eq("is_smart_skill",true).or("is_published.eq.true,scheduled_publish_at.lte."+now).order("created_at",{ascending:false}).limit(30);
      if(live&&!error){setVideos((data??[]) as SmartVideo[]);setActive(0);}
    };
    void load();
    const refreshTimer=window.setInterval(()=>void load(),45000);
    const channel=client.channel("mc-smart-skills-feed").on("postgres_changes",{event:"*",schema:"public",table:"mc_lesson_videos"},()=>void load()).subscribe();
    return()=>{live=false;window.clearInterval(refreshTimer);void client.removeChannel(channel);};
  },[]);
  useEffect(()=>{
    if(!videos.length||!host.current)return;
    let cancelled=false;
    let timer=0;
    const boot=()=>{
      if(cancelled)return;
      const YT=(window as any).YT;
      if(!YT?.Player){timer=window.setTimeout(boot,150);return;}
      if(player.current){player.current.destroy();player.current=null;}
      player.current=new YT.Player(host.current,{
        width:"100%",height:"100%",videoId:videos[active]?.youtube_video_id,
        playerVars:{autoplay:1,mute:1,playsinline:1,rel:0,modestbranding:1},
        events:{onStateChange:(event:any)=>{if(event.data===0){if(videosRef.current.length<2){player.current?.seekTo?.(0,true);player.current?.playVideo?.();return;}const next=(activeRef.current+1)%videosRef.current.length;setActive(next);}}}
      });
    };
    if(!(window as any).YT?.Player&&!document.querySelector('script[src="https://www.youtube.com/iframe_api"]')){
      const script=document.createElement("script");script.src="https://www.youtube.com/iframe_api";document.head.appendChild(script);
    }
    boot();
    return()=>{cancelled=true;window.clearTimeout(timer);player.current?.destroy?.();player.current=null;};
  },[videos.length,active===0?videos[0]?.youtube_video_id:videos[active]?.youtube_video_id]);
  const choose=(index:number)=>{setActive(index);const id=videos[index]?.youtube_video_id;if(id&&player.current?.loadVideoById)player.current.loadVideoById(id);};
  if(!videos.length)return null;
  const current=videos[active];
  return <section className="space-y-2" aria-label="YouTube Smart Skills">
    <div className="flex items-center justify-between gap-2"><div><p className="text-xs font-extrabold uppercase tracking-wide text-clinic">Learn by watching</p><h2 className="font-display text-xl font-extrabold text-navy">YouTube Smart Skills</h2></div><span className="rounded-full bg-mist px-2 py-1 text-[10px] font-bold text-muted">{videos.length} videos</span></div>
    <div className="aspect-video overflow-hidden rounded-2xl bg-black"><div ref={host} className="h-full w-full"/></div>
    <div><p className="text-sm font-bold text-navy">{current?.title}</p>{current?.description?<p className="mt-1 line-clamp-2 text-xs text-muted">{current.description}</p>:null}</div>
    <div className="flex snap-x snap-mandatory gap-3 overflow-x-auto pb-2">{videos.map((video,index)=><button type="button" key={video.id} onClick={()=>choose(index)} aria-pressed={active===index} className={"w-44 shrink-0 snap-start overflow-hidden rounded-xl border text-left "+(active===index?"border-clinic bg-clinic/5":"border-line bg-card")}><div className="aspect-video bg-mist">{video.thumbnail_url?<img src={video.thumbnail_url} alt="" className="h-full w-full object-cover"/>:<img src={"https://i.ytimg.com/vi/"+video.youtube_video_id+"/hqdefault.jpg"} alt="" className="h-full w-full object-cover"/>}</div><p className="line-clamp-2 p-2 text-xs font-semibold">{video.title}</p></button>)}</div>
  </section>;
}
