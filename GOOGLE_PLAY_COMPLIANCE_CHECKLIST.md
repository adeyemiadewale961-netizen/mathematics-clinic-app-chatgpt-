# Mathematics Clinic — Google Play compliance worklist

This is a working engineering checklist, not a certification or legal opinion. Complete it against the exact Android build and actual third-party SDK configuration before submission.

## 1. Policies and public URLs
- [x] In-app Terms of Service, Privacy Policy and Payments/Coins information drafted.
- [x] Registration requires affirmative acceptance of the current Terms and Privacy versions.
- [x] Settings includes a permanent policy library.
- [x] Server-side versioned consent record created for new phone/PIN registrations.
- [x] Parent/guardian consent declaration collected for registrations with a date of birth under 18.
- [ ] Replace every legal entity, privacy email, support email and business address placeholder.
- [ ] Obtain local legal/privacy review; confirm applicable Nigerian and other target-market requirements.
- [ ] Verify the public policy URLs after GitHub Pages deployment and add the Privacy Policy URL to the Play Store listing.

## 2. Google Play Console declarations
- [ ] Complete App content > Financial features declaration. The app has purchasable coins/rewards and Paystack payment flows, and Director-only payroll transfers. Review the exact options with the real feature set; likely relevant categories include rewards/points/incentives and payment/wallet/transfer functionality where applicable. Do not declare loan, credit or investment features unless they are actually added.
- [ ] Complete Data safety using a verified SDK/API inventory and actual collection/sharing behaviour. Current integrations to review include Supabase Auth/database/storage, OneSignal, YouTube, Gemini, Google Drive and Paystack.
- [ ] Declare target age groups accurately. The app collects dates of birth and is used by minors; review Families Policy requirements before selecting audience groups.
- [ ] Complete content rating, ads declaration, app access instructions and reviewer credentials.
- [ ] Provide account deletion both inside the app and through an external web resource, as required by Play User Data policy.
- [ ] Check child-directed SDK behaviour, identifiers, advertising, microphone/camera permissions and data collection for child/unknown-age users.

## 3. Payment-policy blocker to resolve before Play release
Google Play's Payments policy generally requires Play Billing for in-app purchases of digital goods/services, including virtual currency and education subscriptions, unless a stated exception or enrolled programme applies. Paystack checkout for coins or digital lesson access inside a Play-distributed build may therefore be non-compliant. Earned/rewarded coins are treated differently from coins sold in-app. Confirm the applicable programme/exception for the countries targeted before enabling Paystack purchases in the Play build. A separate website checkout is not a safe workaround if the app links users to it contrary to Play policy.

## 4. Minor and guardian consent
- [ ] Current form records a guardian declaration, name, relationship and phone for minor registration, but this is not independent identity/authority verification.
- [ ] Build and test a verified parent account flow that creates or links a child's account and stores the parent's consent against the child.
- [ ] Confirm parent access, withdrawal of consent, data access/deletion requests and safeguarding escalation.
- [ ] Test age boundaries and ensure users cannot bypass age checks by changing the client.

## 5. Release verification
- [ ] Run typecheck, auth invariants, tests, lint and production build.
- [ ] Test policy acceptance and server records on fresh student, teacher and parent accounts.
- [ ] Test a minor registration with valid guardian details and reject missing/invalid guardian consent.
- [ ] Verify Settings policy library and public policy URLs on Android.
- [ ] Submit the completed Play Console declarations only after matching them to the released build.
