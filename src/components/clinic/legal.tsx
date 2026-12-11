import { useState } from "react";
import { Btn, Card } from "@/components/clinic/chrome";

export const CLINIC_TERMS_VERSION = "2026-12-12-v4";
export const CLINIC_PRIVACY_VERSION = "2026-12-11-v3";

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
      ["7. Safety, moderation and suspension", "The Clinic may review activity, restrict communication, remove unsafe content, suspend accounts or investigate suspected misuse to protect learners and maintain the service. Users may report safeguarding, privacy, payment or account concerns through the available support channels."],
      ["8. Availability and changes", "The service is provided subject to maintenance, connectivity, third-party provider availability and applicable law. We may update features and these terms. Material changes will be presented in the app and may require renewed acceptance."],
      ["9. Contact and complaints", "Use the support/contact details published inside the app to ask questions, raise a complaint, request account assistance or report a safety concern. The Clinic will provide its verified legal entity name and contact details in the published store listing and final policy before public release."],
      ["10. Teacher equipment, recorded-video quality and approval", "A teacher who accepts a recorded-video solution assignment must use a working lapel microphone so the explanation is clear and audible. The teacher must record with a phone camera capable of producing a clear, focused and legible video, and must record in a bright, well-illuminated place where the writing, working and any relevant demonstrations can be seen clearly. The teacher must check the microphone, camera focus, framing, lighting and sound before submitting the recording. Recordings with unclear sound, poor focus, inadequate lighting or unreadable working may be rejected and returned for correction. Teachers must truthfully confirm that they can meet these requirements before accepting recorded-video work. The Director may verify equipment and recording quality and may suspend video assignments where these standards are not met. These video-recording conditions do not change the ordinary teacher registration process or automatically require a teacher to provide video services."],
      ["11. One-to-one live classes and teacher continuity", "Paid live tutoring sessions are one-to-one sessions arranged by the Clinic. Live teaching is available only through teachers individually selected and trusted by the Director; it is not an open automatic teacher marketplace. The Director may assign a permanent teacher to a learner and may change or end that arrangement where necessary. Each class section is 30 minutes and starts on the hour or half-hour. A gentle alert may sound five minutes before the section ends. An immediate extension in another 30-minute unit may be offered only when the same teacher is available and the customer agrees to the displayed price. Public booking currently closes at 10:00 p.m. West Africa Time unless the Director changes the published cutoff. The price is shown before payment; the initial intended launch rate is ₦500 per 30 minutes, subject to the price displayed at checkout."],
      ["12. Live quality observation and no recording", "When the consent-based observation feature is released, and only after it is enabled for a session, an authorised Mathematics Clinic Director may join an eligible paid one-to-one live tutoring session as a read-only observer. This feature is not active in the current release. The observer may see and hear the live class but cannot speak to or interrupt the teacher or learner. The teacher and customer, and the parent or guardian where the learner is a minor, must be clearly notified before the session and provide the required consent. Observation must be visible to participants. Live classes are not recorded, saved or made available for replay. If the observation notice or consent is not completed, the observation feature must not join the session. Until the feature is released, no Director observer joins the live session."]
    ]
  },
  {
    id: "privacy",
    title: "Privacy Policy",
    updated: "9 December 2026",
    sections: [
      ["1. Information we collect", "Depending on your role and use of the app, we may process your name, contact details, date of birth or age, country and region, account identifiers, parent/guardian links, profile image, academic level, lessons and assessment activity, classwork and assignment submissions, messages or support requests, device/app diagnostics, payment references and staff task or employment records."],
      ["2. Why we use information", "We use information to create and secure accounts, provide lessons and assessments, connect parents and learners, manage teachers and staff, operate competitions, process payments and coin ledgers, provide support, protect children and users, prevent fraud, prepare operational reports, and meet legal obligations."],
      ["Live class observation and safeguarding", "If live-class observation is enabled, the app will tell the teacher and customer before the session that an authorised Director may join as a read-only observer and view/hear the live class. The observer cannot speak. For a minor, the required parent or guardian notice and consent will be obtained. The live stream is used for the session and observation only; it is not recorded or replayed. The app must not enable observation without the required notices and consent."],
      ["Short-lived assignment and note files", "Question images, photos of student notes, teacher solution files and related feedback may be stored temporarily in the Clinic-approved private Google Drive account to provide the requested service. After approval and customer feedback, or after the disclosed fallback retention period if no feedback is sent, the Clinic may delete the temporary source files and associated text from its systems. Customers should save their delivered copy to their own device before the disclosed retention deadline. Deleting the Clinic copy does not delete a copy already saved to the customer device."],
      ["3. Children and parental involvement", "Mathematics Clinic is an educational service that may be used by minors. A parent or legal guardian should create or link a minor's account and provide any consent required by applicable law. We aim to limit collection to information reasonably needed for education, safety and account administration. If you believe a child's information was provided without appropriate authority, contact the Clinic so it can be reviewed."],
      ["4. Sharing and service providers", "We may share the minimum information needed with authorised Clinic staff and service providers that support hosting, authentication, database/storage, analytics or diagnostics, AI-assisted summaries, communications, and payment processing. Providers process information under their own terms and applicable safeguards. We do not publish private student records or sell personal information as a business model."],
      ["5. Payments and financial information", "Payment providers process payment credentials through their secure checkout or transfer services. Mathematics Clinic should retain transaction references, status and necessary reconciliation details, not card PINs or online banking passwords. Staff bank-beneficiary information is restricted to authorised finance operations and payment-provider requirements."],
      ["6. Security and retention", "We use access controls, role permissions, server-side checks and security measures designed to protect information. No internet service can guarantee absolute security. We retain records for as long as needed for education, account operation, safeguarding, dispute resolution, financial records and legal obligations, then delete or de-identify them when appropriate."],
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
