# Time / Task Timetable (TTT)

- Dedicated TTT tab for student, teacher, parent and staff accounts.
- Seven selectable/swipeable days with 24 hourly slots.
- Default School schedule for students and teachers, and Work for parents, Monday-Friday 7:00 a.m.-3:00 p.m.; defaults are seeded on first TTT use and can be edited.
- Supabase persistence, custom activities and subjects, Science / Commercial / Arts subject groups, task colours, notes and weekly completion state.
- Parents can manage their personal timetable and each linked child's timetable through authenticated, link-checked RPCs.
- Due tasks are queued each minute for the existing OneSignal notification dispatcher. The app reads tasks aloud, asks about completion, vibrates and announces the next task while open.

Background push delivery requires the OneSignal app ID and REST API key to be configured as Supabase Edge Function secrets and notification permission on the device. Browser/WebView speech synthesis cannot guarantee spoken alarms while the app process is fully closed; that requires a native Android alarm/TTS bridge.
