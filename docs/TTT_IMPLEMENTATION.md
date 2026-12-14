# Time / Task Timetable (TTT)

The app now has a dedicated TTT navigation tab for all account roles.

- Seven days, horizontally selectable and swipeable.
- Twenty-four hourly slots per day.
- Student and teacher defaults: School, Monday-Friday, 7:00 a.m. to 3:00 p.m.
- Parent personal defaults: Work, Monday-Friday, 7:00 a.m. to 3:00 p.m.
- User-editable activities, subject groups (Science, Commercial, Arts), custom activities and subjects, colours, notes and completion state.
- Parents can view their own timetable and linked children's timetables, assign tasks, and mark child tasks complete.
- Schedules and custom options persist in Supabase with row-level security. Parent child schedule access is mediated by authenticated RPCs that verify the existing parent-child link.
- A one-minute database job enqueues due tasks into the existing notification queue; the existing OneSignal dispatcher sends the notification to the user's registered device.
- The in-app alarm watcher speaks the task, asks whether it was completed, vibrates, and announces the next scheduled task while the app is open.

Android push notification delivery depends on OneSignal registration and notification permission/device sound settings. Spoken TTS while the app is fully closed requires a native Android alarm/TTS bridge; a browser/WebView alone cannot guarantee that behavior.
