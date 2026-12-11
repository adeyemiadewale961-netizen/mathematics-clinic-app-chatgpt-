import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const read=(path)=>readFile(new URL("../"+path,import.meta.url),"utf8");
const [migration,endpoint,teacherUi,directorUi,customerEndpoint,customerUi]=await Promise.all([
 read("supabase/migrations/20261211150000_assignment_teacher_workbench.sql"),
 read("supabase/functions/assignment-teacher/index.ts"),
 read("src/components/clinic/assignment-teacher-workbench.tsx"),
 read("src/components/clinic/director-assignment-desk.tsx"),
 read("supabase/functions/assignment-orders/index.ts"),
 read("src/components/clinic/assignment-solution-orders.tsx"),
]);
test("Teacher workbench submissions are private and limited to the assigned teacher",()=>{
 assert.match(migration,/enable row level security/i);
 assert.match(migration,/revoke all .* from anon,authenticated/i);
 assert.match(endpoint,/mc_current_user_has_role/);
 assert.match(endpoint,/assigned_teacher_user_id",actor/);
 assert.doesNotMatch(endpoint,/storage\.from\(/);
 assert.match(endpoint,/Only Director-trusted teachers can receive live-session offers/);
 assert.match(endpoint,/Teacher solution submission is paused until private Google Drive upload/);
 assert.match(teacherUi,/Paid assignment workbench/);
 assert.match(teacherUi,/list_my_orders/);
 assert.match(teacherUi,/Do not enter solution content here yet/);
 assert.doesNotMatch(teacherUi,/storage\.from\(/);
 assert.doesNotMatch(teacherUi,/storage\.from\(/);
 assert.match(teacherUi,/Google Drive account/);
});
test("Director can approve a submitted solution or return it with guidance",()=>{
 assert.match(directorUi,/review_solution/);
 assert.match(directorUi,/Approve solution/);
 assert.match(directorUi,/Request correction/);
});

test("Approved solutions are delivered only to the customer or linked learner",()=>{
 assert.match(customerEndpoint,/action==="get_solution"/);
 assert.match(customerEndpoint,/order.customer_user_id,order.learner_user_id/);
 assert.match(customerEndpoint,/order.service_status!=="delivered"/);
 assert.match(customerEndpoint,/Private Google Drive streaming delivery is not enabled yet/);
 assert.match(customerEndpoint,/Assignment intake is paused until private Google Drive question upload/);
 assert.doesNotMatch(customerEndpoint,/storage\.from\(/);
 assert.doesNotMatch(customerEndpoint,/storage\.from\(/);
 assert.doesNotMatch(customerUi,/Private file links expire after five minutes/);
});

test("Assignment portal never sends customer question text or files to Supabase before Drive-only intake is released",()=>{
 const portal=readFile(new URL("../public/assignments/index.html",import.meta.url),"utf8");
 return portal.then(html=>{
  assert.match(html,/Google Drive-only upload and review route is ready/);
  assert.doesNotMatch(customerEndpoint,/question_text:q/);
  assert.doesNotMatch(html,/sb\.storage\.from\(/);
  assert.doesNotMatch(html,/sb\.storage\.from\(/);
  assert.match(html,/Submissions are temporarily paused/);
 });
});
