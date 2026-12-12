import { useState } from "react";
import { Btn, Card } from "@/components/clinic/chrome";

export const CLINIC_TERMS_VERSION = "2026-12-11-v2";
export const CLINIC_PRIVACY_VERSION = "2026-12-11-v1";

const DOCUMENTS = [
  {
    id: "terms",
    title: "Terms of Service",
    updated: "11 December 2026",
    sections: [
      ["1. About Mathematics Clinic", "Mathematics Clinic provides educational lessons, practice, competitions, classwork, assignments, communication and related services. Features may change as the service develops. Some features are available only to approved roles or when enabled by the Clinic."],
      ["2. Accounts and responsibilities", "You must provide accurate registration details, keep your sign-in PIN and account access secure, and tell the Clinic if you suspect unauthorised access. Do not impersonate another person, share another learner's information, disrupt lessons or competitions, or misuse the service."],
      ["3. Students and parents or guardians", "A parent or legal guardian is responsible for a minor's use of the service and should create or link the learner's account using the Clinic's parent/guardian process. A student must not claim to be an adult or provide another person's consent. The Clinic may request additional verification before enabling a minor's account or sensitive features."],
      ["4. Teachers and staff", "Only teachers formally employed or specifically engaged as Mathematics Clinic in-house staff, approved by the Director and assigned through Clinic systems, may receive paid assignment-solving work. External or unverified teachers may not access student assignments. Staff must use learner information only for authorised educational purposes, follow safeguarding rules, keep submissions confidential and communicate through approved Clinic channels. Before receiving work, each teacher must sign the Clinic staff content, intellectual-property and confidentiality agreement. Compensation and task allocation are governed by the applicable written staff policy and approved records."],
      ["5. Fees, coins and payments", "Mathematics Clinic does not currently sell coins or offer coin top-ups. Coins are earned through approved learning activities and published rewards; eligible earned coins may be used only for the activities stated in the applicable rules. Coins are not cash, bank deposits or withdrawable money. Paid assignment solutions are separate money-priced services. The currently proposed prices are ₦500 for a picture solution and ₦1,500 for a recorded video solution; the final price, currency, deliverable and any applicable charges must be shown before an order is confirmed. The Director may change prices prospectively with clear notice. A payment is not complete until the configured payment provider confirms it. Never share payment credentials or PINs with another user."],
      ["6. Educational content, assignment solutions and public educational reuse", "Students, parents and legal guardians may submit assignments or questions for a linked learner. Teachers may also submit educational questions or assignments for another authorised in-house teacher to solve as a paid staff task. The person submitting material must have the right and authority to submit it and must not include unnecessary personal information or material that infringes another person's rights. The Clinic stores the original submission privately and uses it to prepare the paid service. The paying student or parent receives the approved solution privately in the Clinic account. Before an assignment order is accepted, the submitter and, for a minor, the parent or legal guardian must receive a clear notice and separately acknowledge that the Clinic may adapt and reuse the educational question and its solution in its wider learning library and on the Mathematics Clinic YouTube channel. Public copies must be anonymised: student names, account details, school identifiers, faces, voices and other identifying details must be removed; the teacher's face must not be shown. The Clinic will review each proposed public copy for safeguarding, privacy, quality and third-party rights before publication. If a submission cannot safely or lawfully be anonymised or reused, it will remain private and will not be published. Payment purchases the agreed private service and does not make the submitted question or solution exclusive to the customer. The Clinic will not publish the original student account record or private assignment file as a public video."],
      ["7. Staff-created work, ownership and confidentiality", "All assignment solutions, explanatory recordings, diagrams, notes, lesson materials and other deliverables created by an in-house teacher in the course of Clinic employment or an assigned paid Clinic task must be produced for Mathematics Clinic. As a condition of receiving such tasks, each teacher must sign a separate written agreement assigning to Mathematics Clinic, to the fullest extent permitted by applicable law, the intellectual-property rights in those commissioned deliverables and granting the Clinic the rights needed to edit, reproduce, store, distribute, publish, monetise and adapt them worldwide. The teacher's compensation is the amount recorded and approved under the Clinic's staff payment policy; no separate royalty is owed unless a written agreement says otherwise. Teachers must not independently publish, sell, disclose or reuse student submissions, Clinic task files or commissioned deliverables. The separate signed agreement governs detailed ownership, confidentiality, permitted portfolio use, warranties and dispute handling."],
      ["8. Community safety, user-generated content and moderation", "Messages, group discussions, profile information and other material submitted by users must be lawful, respectful and relevant to the educational purpose of Mathematics Clinic. Prohibited content and behaviour include harassment, bullying, threats, intimidation, hate or discriminatory abuse, sexual exploitation or grooming, sexual content involving minors, encouragement of self-harm or violence, scams, spam, impersonation, unlawful material, copyright infringement, sharing another person's private information without authority, and attempts to evade a block or moderation decision. Users must not use chat to solicit money, passwords, PINs, private images or contact from minors. Users can report messages and block members using the in-app controls. The Clinic reviews reports, may remove or restrict content, limit messaging, suspend or terminate accounts, preserve evidence where reasonably necessary for safety or legal reasons, and escalate serious safeguarding concerns to appropriate authorities. Moderation decisions are made to protect learners and the community; users must not retaliate against someone who reports a concern."],
      ["9. Availability and changes", "The service is provided subject to maintenance, connectivity, third-party provider availability and applicable law. We may update features and these terms. Material changes will be presented in the app and may require renewed acceptance."],
      ["10. Contact and complaints", "Mathematics Clinic is personally owned and operated by Adeyemi Adewale Oluwafemi and is not a separately incorporated company. For privacy requests, assignment-service questions, complaints or safety concerns, contact mathematicsclinic88@gmail.com. A verified public business contact address will be added to the final public policy before release."]
    ]
  },
  {
    id: "privacy",
    title: "Privacy Policy",
    updated: "9 December 2026",
    sections: [
      ["1. Information we collect", "Depending on your role and use of the app, we may process your name, contact details, date of birth or age, country and region, account identifiers, parent/guardian links, profile image, academic level, lessons and assessment activity, classwork and assignment submissions, private solution files and recordings, messages or support requests, device/app diagnostics, payment references and staff task or employment records."],
      ["2. Why we use information", "We use information to create and secure accounts, provide lessons and assessments, connect parents and learners, receive and fulfil assignment orders, allocate and review staff work, deliver private solutions, prepare anonymised educational materials for public publication after the required acknowledgement, manage teachers and staff, operate competitions, process payments and coin ledgers, provide support, protect children and users, prevent fraud, prepare operational reports, and meet legal obligations."],
      ["3. Children and parental involvement", "Mathematics Clinic is an educational service that may be used by minors. A parent or legal guardian should create or link a minor's account and provide any consent required by applicable law. We aim to limit collection to information reasonably needed for education, safety and account administration. If you believe a child's information was provided without appropriate authority, contact the Clinic so it can be reviewed."],
      ["4. Sharing and service providers", "We may share the minimum information needed with authorised in-house Clinic staff and service providers that support hosting, authentication, database/storage, analytics or diagnostics, communications, payment processing, and the Clinic's approved Google Drive and YouTube publishing workflow. Original assignment files and student-specific solutions are stored privately and made available only to authorised staff and the relevant student or parent. A separately reviewed, anonymised educational copy may be published on the Mathematics Clinic YouTube channel after the submitter and, for a minor, the parent or legal guardian have received and acknowledged the public-reuse notice. We do not publish private student records or sell personal information as a business model."],
      ["5. Payments and financial information", "Payment providers process payment credentials through their secure checkout or transfer services. Mathematics Clinic should retain transaction references, status and necessary reconciliation details, not card PINs or online banking passwords. Staff bank-beneficiary information is restricted to authorised finance operations and payment-provider requirements."],
      ["6. Security and retention", "We use access controls, role permissions, server-side checks and security measures designed to protect information. No internet service can guarantee absolute security. Chat messages, user reports and moderation evidence may be retained for the period needed to provide messaging, investigate safety concerns, resolve disputes and meet legal obligations. We retain other records only as long as needed for education, account operation, safeguarding, financial reconciliation and legal obligations, then delete or de-identify them when appropriate."],
      ["7. Your choices and rights", "Depending on applicable law, you or your parent/guardian may request access, correction, deletion, restriction or a copy of personal information, and may withdraw consent where consent is the legal basis. Some records may need to be retained for safety, accounting or legal reasons. We may need to verify the requester's identity and authority."],
      ["8. International processing and updates", "Service providers may process information in countries other than your own. We take reasonable steps to use appropriate safeguards. We may update this policy; the current version and effective date will be available in the app."],
      ["9. Contact", "Mathematics Clinic is personally owned and operated by Adeyemi Adewale Oluwafemi and is not a separately incorporated company. For privacy requests, child-safety concerns, complaints or questions, contact mathematicsclinic88@gmail.com. A verified public business contact address will be added to the final public policy before release."]
    ]
  },
  {
    id: "payments",
    title: "Payments, Coins & Refund Information",
    updated: "9 December 2026",
    sections: [
      ["Before you pay", "The app must display the amount, currency, service or coin quantity, and any applicable fee before you confirm a payment. Do not proceed if the amount or recipient is unclear."],
      ["Payment processing", "Payments and eligible staff transfers are processed through configured payment-provider services, subject to provider availability, account verification, limits and approvals. A payment request is not proof that a payment succeeded. The app should show a final status after provider confirmation."],
      ["Coins and assignment services", "Mathematics Clinic does not currently sell coins. Coins are earned through approved learning activities and rewards and may be used only as the applicable published rules permit. Coins are not transferable, are not legal tender and cannot be withdrawn as cash. The currently proposed assignment-solution prices are ₦500 for a picture solution and ₦1,500 for a recorded video solution. The final amount and delivery terms must be shown before order confirmation. Assignment payments are separate from earned coins."],
      ["Refunds and disputes", "Refund eligibility depends on the service purchased, whether it was delivered, applicable law and the payment provider's rules. Contact the Clinic through the in-app support details with the transaction reference. Do not share your PIN, card PIN or banking password."],
      ["Staff payroll", "Employee salaries and teacher coin-reward conversions are separate compensation arrangements. Scheduled payroll creates a draft only. A transfer is sent only after the authorised Director reviews the employees, amounts and payment scope and explicitly approves the run."]
    ]
  }
] as const;

export function PolicyLibrary() {
  const [selected,setSelected]=useState<string>("terms");
  const doc=DOCUMENTS.find(d=>d.id===selected)??DOCUMENTS[0];
  return <Card>
    <h3 className="font-semibold">Policies & agreements</h3>
    <p className="mt-1 text-sm text-muted">Read the current Mathematics Clinic policies. They remain available here after registration.</p>
    <p className="mt-2 text-sm"><a className="font-semibold text-clinic underline" href={`${import.meta.env.BASE_URL}community-guidelines.html`}>Read the public Community Guidelines and Child Safety Rules</a></p>
    <div className="mt-3 flex flex-wrap gap-2">
      {DOCUMENTS.map(d=><Btn type="button" key={d.id} tone={selected===d.id?"clinic":"ghost"} onClick={()=>setSelected(d.id)}>{d.title}</Btn>)}
    </div>
    <article className="mt-3 max-h-[65dvh] overflow-y-auto rounded-xl border border-line p-3">
      <h4 className="text-lg font-semibold">{doc.title}</h4>
      <p className="text-xs text-muted">Version {doc.id==="terms"?CLINIC_TERMS_VERSION:doc.id==="privacy"?CLINIC_PRIVACY_VERSION:"2026-12-09-v2"} · Updated {doc.updated}</p>
      {doc.sections.map(([heading,body])=><section key={heading} className="mt-4"><h5 className="font-semibold">{heading}</h5><p className="mt-1 whitespace-pre-wrap text-sm leading-6">{body}</p></section>)}
    </article>
    <p className="mt-2 text-xs text-muted">These are working policy drafts. The Clinic must add its verified legal name, contact address, support/privacy email and final jurisdiction-specific details, and obtain a legal/privacy review before public launch.</p>
  </Card>;
}

export function RegistrationAgreement({checked,onChange}:{checked:boolean;onChange:(value:boolean)=>void}) {
  const [expanded,setExpanded]=useState(false);
  return <Card>
    <h3 className="font-semibold">Policies and your agreement</h3>
    <p className="mt-1 text-sm text-muted">Please open and review the Terms of Service and Privacy Policy before registering.</p>
    <div className="mt-2 flex flex-wrap gap-2">
      <Btn type="button" tone="ghost" onClick={()=>setExpanded(v=>!v)}>{expanded?"Hide policy text":"Read policies"}</Btn>
    </div>
    {expanded?<div className="mt-2"><PolicyLibrary/></div>:null}
    <label className="mt-3 flex items-start gap-2 text-sm">
      <input type="checkbox" className="mt-1 size-4" checked={checked} onChange={e=>onChange(e.target.checked)}/>
      <span>I confirm that I have had the opportunity to read and agree to the Mathematics Clinic Terms of Service, Privacy Policy, and Payments, Coins & Refund Information. If I am registering a minor, I confirm that I am their parent or legal guardian and am authorised to provide the required consent.</span>
    </label>
  </Card>;
}
