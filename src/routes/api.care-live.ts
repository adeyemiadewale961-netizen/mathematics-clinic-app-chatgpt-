import { createFileRoute } from "@tanstack/react-router";
import { randomUUID } from "node:crypto";
import { getSql } from "@/lib/db";
import { authConfigured, requireUserId } from "@/lib/auth/verify.server";
import { assertSameSiteRequest } from "@/lib/auth/isolation.server";
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "cache-control": "no-store" } });
function staff(userId: string) { return (process.env.CARE_STAFF_USER_IDS ?? "").split(",").map(x => x.trim()).filter(Boolean).includes(userId); }
async function identity() { assertSameSiteRequest(); if (!authConfigured) throw Object.assign(new Error("Secure sign-in is required"), { status: 503 }); return requireUserId(); }
export const Route = createFileRoute("/api/care-live")({ server: { handlers: {
 GET: async () => { try { const user = await identity(); const sql = await getSql();
   if (staff(user)) { const calls = await sql.query(`select id, caller_user_id as "callerUserId", status, created_at as "createdAt" from care_live_calls where status in ('ringing','answered') and created_at > now() - interval '30 minutes' order by created_at desc limit 30`); return json({ staff: true, calls }); }
   const calls = await sql.query(`select id, status, created_at as "createdAt", answered_at as "answeredAt" from care_live_calls where caller_user_id=$1 and status in ('ringing','answered') order by created_at desc limit 1`, [user]); return json({ staff: false, call: calls[0] ?? null });
 } catch (e) { const s=(e as {status?:number}).status??500; return json({error:s===401?"Please sign in":"Customer Care calling is unavailable"},s); } },
 POST: async ({request}) => { try { const user=await identity(); const body=await request.json() as {op?:string;id?:string}; const sql=await getSql();
   if (body.op === "dial") { if (staff(user)) return json({error:"Staff accounts cannot dial themselves"},403); const existing=await sql.query<{id:string}>(`select id from care_live_calls where caller_user_id=$1 and status in ('ringing','answered') and created_at > now()-interval '30 minutes' order by created_at desc limit 1`,[user]); if(existing.length) return json({id:existing[0].id,alreadyActive:true}); const id=randomUUID(); await sql.query("insert into care_live_calls(id,caller_user_id) values($1,$2)",[id,user]); return json({id,status:"ringing"},201); }
   if (!body.id) return json({error:"Call ID is required"},400);
   if (body.op === "answer") { if(!staff(user)) return json({error:"Customer Care staff access is required"},403); const r=await sql.query(`update care_live_calls set status='answered',answered_at=now(),answered_by_user_id=$2 where id=$1 and status='ringing' returning id`,[body.id,user]); return r.length?json({ok:true,status:"answered"}):json({error:"This call is no longer ringing"},409); }
   if (body.op === "decline") { if(!staff(user)) return json({error:"Customer Care staff access is required"},403); const r=await sql.query(`update care_live_calls set status='declined',ended_at=now() where id=$1 and status='ringing' returning id`,[body.id]); return r.length?json({ok:true}):json({error:"Call is no longer ringing"},409); }
   if (body.op === "end") { const r=await sql.query(`update care_live_calls set status='ended',ended_at=now() where id=$1 and status in ('ringing','answered') and (caller_user_id=$2 or answered_by_user_id=$2) returning id`,[body.id,user]); return r.length?json({ok:true}):json({error:"You cannot end this call"},403); }
   return json({error:"Unknown call action"},400);
 } catch(e){const s=(e as {status?:number}).status??500;return json({error:s===401?"Please sign in":"Could not process the call"},s);} }
}}});
