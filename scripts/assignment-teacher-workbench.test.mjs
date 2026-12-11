import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const read=(path)=>readFile(new URL("../"+path,import.meta.url),"utf8");
const [migration,endpoint,teacherUi,directorUi,customerEndpoint,customerUi]=await Promise.all([
 read("supabase/migrations/20261211150000_assignment_teacher_workbench.sql"),
 read("supabase/functions/assignment-teacher/index.ts"),
 read("src/components/clinic/assignment-teacher-workbench.tsx"),
 read("src/components/clinic/director-assignment-desk.tsx"),
]);
test("Teacher workbench submissions are private and limited to the assigned teacher",()=>{
 assert.match(migration,/enable row level security/i);
 assert.match(migration,/revoke all .* from anon,authenticated/i);
 assert.match(endpoint,/mc_current_user_has_role/);
 assert.match(endpoint,/assigned_teacher_user_id",actor/);
 assert.match(endpoint,/createSignedUploadUrl/);
 assert.match(endpoint,/status!=="revision_requested"/);
 assert.match(endpoint,/status:"review"/);
 assert.match(teacherUi,/Paid assignment workbench/);
 assert.match(teacherUi,/list_my_orders/);
 assert.match(teacherUi,/submit_solution/);
 assert.doesNotMatch(teacherUi,/customer_user_id/);
});
test("Director can approve a submitted solution or return it with guidance",()=>{
 assert.match(directorUi,/review_solution/);
 assert.match(directorUi,/Approve solution/);
 assert.match(directorUi,/Request correction/);
});
\ntest("Approved solutions are delivered only to the customer or linked learner",()=>{\n assert.match(customerEndpoint,/action==="get_solution"/);\n assert.match(customerEndpoint,/order.customer_user_id,order.learner_user_id/);\n assert.match(customerEndpoint,/order.status!=="completed"/);\n assert.match(customerEndpoint,/status","approved"/);\n assert.match(customerEndpoint,/createSignedUrl/);\n assert.match(customerUi,/Open approved solution/);\n assert.match(customerUi,/Private file links expire after five minutes/);\n});\n