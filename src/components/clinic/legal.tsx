import { useState } from "react";
import { Btn, Card } from "@/components/clinic/chrome";

export const CLINIC_TERMS_VERSION = "2026-12-11-v1";
export const CLINIC_PRIVACY_VERSION = "2026-12-11-v1";

const DOCUMENTS = [
  {
    id: "terms",
    title: "Terms of Service",
    updated: "9 December 2026",
    sections: [
      ["1. About Mathematics Clinic", "Mathematics Clinic provides educational lessons, practice, competitions, classwork, assignments, communication and related services. Features may change as the service develops. Some features are available only to approved roles or when enabled by the Clinic."],
      ["2. Accounts and responsibilities", "You must provide accurate registration details, keep your sign-in PIN and account access secure, and tell the Clinic if you suspect unauthorised access. Do not impersonate another person, share another learner's information, disrupt lessons or competitions, or misuse the service."],
      ["3. Students and parents or guardians", "A parent or legal guardian is responsible for a minor's use of the service and should create or link the learner's account using the Clinic's parent/guardian process. A student must not claim to be an adult or provide another person's consent. The Clinic may request additional verification before enabling a minor's account or sensitive features."],
      ["4. Teachers and staff", "Teachers must use learner information only for authorised educational purposes, follow safeguarding rules, and communicate through approved Clinic channels. In-house employees are subject to their employment terms and assigned duties. Coin rewards, salaries and other compensation are governed by the applicable written Clinic policy and approved records."],
      ["5. Fees, coins and payments", "Mathematics Clinic does not currently sell coins or offer coin top-ups. Coins are earned through approved learning activities, lesson-watch rewards, points conversion or other published rewards. Eligible earned coins may be used for competition participation where the competition rules permit; coins do not guarantee selection, qualification or a prize. Paid services, including assignment submission where enabled, are charged separately in money at the price displayed before confirmation. The Director may later introduce optional subscriptions or additional paid services with clear pricing and terms. Coins are not cash, bank deposits or redeemable money unless a separate published programme expressly says otherwise. Payments are processed through the provider shown at checkout. Do not send payment credentials or PINs to another user."],
      ["6. Educational content and submissions", "You retain responsibility for the accuracy and appropriateness of content you submit. You grant the Clinic permission to store, review and use submissions to provide the service, assess work, moderate content and improve educational operations. Do not upload content that infringes another person's rights or exposes private information unnecessarily."],
      ["7. Community safety, user-generated content and moderation", "Messages, group discussions, profile information and other material submitted by users must be lawful, respectful and relevant to the educational purpose of Mathematics Clinic. Prohibited content and behaviour include harassment, bullying, threats, intimidation, hate or discriminatory abuse, sexual exploitation or grooming, sexual content involving minors, encouragement of self-harm or violence, scams, spam, impersonation, unlawful material, copyright infringement, sharing another person's private information without authority, and attempts to evade a block or moderation decision. Users must not use chat to solicit money, passwords, PINs, private images or contact from minors. Users can report messages and block members using the in-app controls. The Clinic reviews reports, may remove or restrict content, limit messaging, suspend or terminate accounts, preserve evidence where reasonably necessary for safety or legal reasons, and escalate serious safeguarding concerns to appropriate authorities. Moderation decisions are made to protect learners and the community; users must not retaliate against someone who reports a concern."],
      ["8. Availability and changes", "The service is provided subject to maintenance, connectivity, third-party provider availability and applicable law. We may update features and these terms. Material changes will be presented in the app and may require renewed acceptance."],
      ["9. Contact and complaints", "Use the support/contact details published inside the app to ask questions, raise a complaint, request account assistance or report a safety concern. The Clinic will provide its verified legal entity name and contact details in the published store listing and final policy before public release."]
    ]
  },
  {
    id: "privacy",
    title: "Privacy Policy",
    updated: "9 December 2026",
    sections: [
      ["1. Information we collect", "Depending on your role and use of the app, we may process your name, contact details, date of birth or age, country and region, account identifiers, parent/guardian links, profile image, academic level, lessons and assessment activity, classwork and assignment submissions, messages or support requests, device/app diagnostics, payment references and staff task or employment records."],
      ["2. Why we use information", "We use information to create and secure accounts, provide lessons and assessments, connect parents and learners, manage teachers and staff, operate competitions, process payments and coin ledgers, provide support, protect children and users, prevent fraud, prepare operational reports, and meet legal obligations."],
      ["3. Children and parental involvement", "Mathematics Clinic is an educational service that may be used by minors. A parent or legal guardian should create or link a minor's account and provide any consent required by applicable law. We aim to limit collection to information reasonably needed for education, safety and account administration. If you believe a child's information was provided without appropriate authority, contact the Clinic so it can be reviewed."],
      ["4. Sharing and service providers", "We may share the minimum information needed with authorised Clinic staff and service providers that support hosting, authentication, database/storage, analytics or diagnostics, AI-assisted summaries, communications, and payment processing. Providers process information under their own terms and applicable safeguards. We do not publish private student records or sell personal information as a business model."],
      ["5. Payments and financial information", "Payment providers process payment credentials through their secure checkout or transfer services. Mathematics Clinic should retain transaction references, status and necessary reconciliation details, not card PINs or online banking passwords. Staff bank-beneficiary information is restricted to authorised finance operations and payment-provider requirements."],
      ["6. Security and retention", "We use access controls, role permissions, server-side checks and security measures designed to protect information. No internet service can guarantee absolute security. Chat messages, user reports and moderation evidence may be retained for the period needed to provide messaging, investigate safety concerns, resolve disputes and meet legal obligations. We retain other records only as long as needed for education, account operation, safeguarding, financial reconciliation and legal obligations, then delete or de-identify them when appropriate."],
      ["7. Your choices and rights", "Depending on applicable law, you or your parent/guardian may request access, correction, deletion, restriction or a copy of personal information, and may withdraw consent where consent is the legal basis. Some records may need to be retained for safety, accounting or legal reasons. We may need to verify the requester's identity and authority."],
      ["8. International processing and updates", "Service providers may process information in countries other than your own. We take reasonable steps to use appropriate safeguards. We may update this policy; the current version and effective date will be available in the app."],
      ["9. Contact", "Use the support/contact details published inside the app for privacy requests, child-safety concerns, complaints or questions. Before public release, the Clinic must publish its verified privacy contact and legal entity details."]
    ]
  },
  {
    id: "payments",
    title: "Payments, Coins & Refund Information",
    updated: "9 December 2026",
    sections: [
      ["Before you pay", "The app must display the amount, currency, service or coin quantity, and any applicable fee before you confirm a payment. Do not proceed if the amount or recipient is unclear."],
      ["Payment processing", "Payments and eligible staff transfers are processed through configured payment-provider services, subject to provider availability, account verification, limits and approvals. A payment request is not proof that a payment succeeded. The app should show a final status after provider confirmation."],
      ["Coins", "Mathematics Clinic does not currently sell coins. Coins are earned through approved learning activities and rewards. Eligible earned coins may be used for competition participation only where the published competition rules permit. Coin rewards, eligibility, expiry and any redemption programme are controlled by the published in-app rules. Coins are not transferable, are not legal tender and cannot be withdrawn as cash."],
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
