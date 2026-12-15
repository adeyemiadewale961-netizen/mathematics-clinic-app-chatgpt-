# Time / Task Timetable (TTT)

- Dedicated TTT tab for student, teacher, parent and staff accounts.
- Seven selectable/swipeable days with 24 hourly slots. Each hour must have a task before the day is considered complete; the UI identifies the first unsaved hour and lets the user open it directly.
- Default School schedule for students and teachers, and Work for parents, Monday-Friday 7:00 a.m.-3:00 p.m.; defaults are seeded on first TTT use and can be edited.
- Supabase persistence, custom activities and subjects, task colours, notes and weekly completion state.
- Reading tasks require a specific book, chapter or topic. Study tasks require a selected subject.
- Parents can manage their personal timetable and each linked child's timetable through authenticated, link-checked RPCs. The child list includes the child's academic track so the right subject catalogue is used.
- Rest, Sleep and Nap slots are counted as rest time. Each day's report separates daytime rest (6 a.m.-6 p.m.) from night rest (6 p.m.-6 a.m.). Supabase maintains a protected per-user, per-weekday summary automatically from saved slots; parents can read a linked child's summaries through a link-checked RPC.
- Level 3 student registration requires Science, Commercial or Arts. The choice is saved to the trusted Clinic account and used by TTT.
- Level 1 and 2 TTT subject lists use the revised Primary and Junior Secondary curriculum; Level 3 uses the revised senior-secondary core and the chosen Science / Business (Commercial) / Humanities (Arts) options. Custom subjects remain available.

## Curriculum source and mapping

The default subject catalog follows the Federal Ministry of Education / NERDC *Special Notice on the List of Approved Subjects/Offerings for the Newly Revised Basic and Senior Secondary Education Curriculum*, dated 8 September 2025:
https://nerdc.gov.ng/content_manager/Press%20Release%20On%20New%20FG%20Curriculum.pdf

The Senior Secondary labels in the app remain Science, Commercial and Arts for user familiarity. NERDC groups the equivalent subject options under Science, Business and Humanities. The five senior-secondary core/compulsory subjects are included in every track. For Primary and JSS, the curriculum list uses the revised approved names (for example, Social and Citizenship Studies, Cultural & Creative Arts, Intermediate Science and Digital Technologies). Quantitative Reasoning, Verbal Reasoning, PVS, and school-specific labels can be added as custom subjects if a school still uses them; the default list does not present them as national standalone subjects where the revised list does not.

## Reminders and offline alarms

- Personal TTT slots are cached locally and scheduled through the AppMint `WebToApk.scheduleNotificationEx` native alarm bridge. The native alarm is stored by Android, so it can ring without internet and while Mathematics Clinic is closed.
- The app rebuilds the user's local alarm schedule when personal tasks are saved, when cached TTT is loaded, and when the app resumes. Personal alarm scheduling does not depend on Supabase or OneSignal.
- Parent-assigned child slots are synced from Supabase when the child's device has connectivity. Once downloaded, they use the same local alarm scheduler on the child's phone.
- The AppMint build must include both the Reminders capability and the Alarm clock capability. Android notification permission and exact-alarm permission must also be allowed where required.
- A fully powered-off phone cannot execute an app alarm. If an alarm time passes while the phone is powered down, Android can only report it as missed/late after the phone starts again; it cannot ring while the device has no power.
- The app's foreground speech and vibration are supplementary only. They are not relied on for alarms when the app is closed.
