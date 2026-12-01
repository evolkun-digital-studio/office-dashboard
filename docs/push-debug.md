# Push diagnosis and deployment checks

Audit date: 2026-12-01. No credentials or token values are recorded here.

## Findings before changes

| Check | Evidence / finding | Resolution |
| --- | --- | --- |
| Worker ownership | New code registered `/sw.js` at `/`; legacy `/firebase-messaging-sw.js` imported it. Native data-only push handler, no Firebase background SDK. | `/sw.js` combines public offline/static caching and Firebase 12.19.0 compat messaging, matching installed Firebase. Legacy script remains only as an upgrade shim. Registration retires old Firebase default-scope registrations. The supplied deployment was checked publicly: /sw.js is currently served with correct JavaScript/no-cache/root-scope headers but is still the prior worker without compat imports; manifest is valid. This code needs redeployment. A deployed browser inspection is still needed to confirm one active root worker. [Public check](deployed-public-check.json). |
| VAPID | `.env.local` has no nonempty `NEXT_PUBLIC_FIREBASE_VAPID_KEY`. Public/Admin project IDs agree. | The user subsequently supplied the full public key: validated as a 65-byte uncompressed P-256 point and configured in ignored .env.local with the canonical deployed Office URL, then rebuilt. Vercel variables and exact Firebase console certificate matching remain unverified; configure the same public key in Vercel before redeployment. |
| Worker headers | `next.config.ts` already served `/sw.js` as JavaScript, no-cache/no-store, allowed scope `/`. | Preserved. Public `/firebase-config.js` returns only browser Firebase identifiers, no-store JavaScript. |
| Device tokens | Path already correct; only `createdAt`/`userAgent`, creation timestamp overwritten on refresh; refresh required local opt-in marker. | Preserve creation timestamp; add platform and lastSeenAt; refresh granted installations each authenticated start, while preserving explicit device opt-out until a new Turn on tap. Token rotation deletes the previous device token. Logout removes token before ending auth. Firestore rules updated with owner-only access and server timestamp validation. |
| Server fan-out | Multicast already sent all devices, chunks of 500. | Preserved; removes unregistered, invalid-registration-token and invalid-argument responses. Payload tests cover cleanup. |
| Mobile payload | Data-only, TTL 900; 96px badge, missing vibration. | Notification + data fields including type/url/id; high urgency; TTL 600 calls/updates, 3600 others; 192 icon and transparent white 72 badge; tag/renotify/vibration/urgent interaction; absolute HTTPS fcmOptions.link using configured deployed origin. |
| Background and click | Custom data-only display/click sanitization existed. | Firebase owns notification-payload display exactly once, background callback displays legacy data-only messages. Tags replace existing notifications. Custom click registered before Firebase; handles Firebase's FCM_MSG wrapper, same-origin safe links, focus/navigate/open. |
| Foreground | Realtime popups/sounds existed; system notifications could also display. | Visible tabs do not create system notifications; SDK onMessage handles task/calendar/test toast + sound. Existing realtime providers own chat/mention/call/update popup/sound. Enrolled hidden tabs let messaging worker own system notification display. |
| Preferences | Cabin/update/messages/mentions defaulted on; tasks/calendar and separate DM/group absent. | All types default on, missing prefs on. Stored in users/{uid}.notificationPrefs; legacy messages master preference remains. Per-room mute retained; mentions override room mute per existing product contract. |
| Permission | Multiple permission-only buttons could grant permission without registering a token. | Single enablePush path used by first-device full-screen enrollment and settings. Daily dismissible home reminder and account red dot until enabled. iOS Home Screen prerequisite checked before permission request. |
| Devices/testing | No device list or actual server test button. | Authenticated no-store /api/notifications GET/DELETE/POST, own-user isolation, mutation origin checks and test rate limit. Settings retains sound tests and adds real push test, devices, permissions and battery advice. |
| Installability/icons | Manifest had 192/512/maskable/standalone icons; badge96 existed. | Preserved install metadata, generated transparent monochrome badge72 from existing vector. |

## Event audit

- Cabin calls and manual update requests: CabinBoard and home command actions persist first, pass document IDs to pushToEmployees; server validates recipient, creator and waiting event when IDs supplied.
- Automatic update requests: cron creates requests then dispatches their IDs. The hourly trigger is NOT in vercel.json (Hobby allows daily crons only); an external scheduler calls the route hourly with CRON_SECRET. Existing settings still control whether requests are enabled.
- Chat: lib/chat.sendMessage calls authenticated pushChatMessage after persistence. Existing action verifies sender, conversation access, recent message and transaction dispatch dedupe, so a duplicate /api/notify endpoint is unnecessary. DM, team, group, client chat and mentions have role-specific links and preference/mute handling.
- Tasks: assignment previously had no push. Server now sends after a successful new assignment/reassignment transaction and excludes self-assignment.
- Calendar approval requests and reminders already dispatched through sendCalendarNotifications. Grouping now includes item ID/key, preserving the correct destination for otherwise identical events.

## Validation

- Part A: `npx tsc --noEmit` exit 0; `npx next build` exit 0 after allowing compiler child processes. Includes initial parallel performance improvements. Existing jose Edge CompressionStream/DecompressionStream warnings remain.
- `node tests/pwa-worker.test.cjs`: badge/vibration regression failed before source fix, passed after. Firebase-wrapped click regression failed before fix, passed after. 10 worker tests pass; 11 client lifecycle tests additionally cover permission gestures, iOS gating, refresh, rotation, logout and persistent device opt-out.
- `node --experimental-test-module-mocks --conditions=react-server --import tsx tests/push-server.test.cjs`: 12 tests pass, including device API ownership/origin/rate limit, chat authorization/mute, assignment and urgent event IDs.
- Firestore emulator: `FIRESTORE_EMULATOR_HOST=127.0.0.1:8089 npx tsx --test tests/firestore.rules.test.ts` exit 0, 81 tests pass after adding thumbnail-rule acceptance/rejection coverage. The CLI wrapper requires JDK21; direct existing emulator JAR ran on available Java19.
- Final integrated `npm run test:push`: 38 tests pass (server, auth recovery, device lifecycle and thumbnails). `ANALYZE=true npx next build` and `npx tsc --noEmit`: exit 0 after Part B. Bundle reports: `.next/analyze/client.html`, `nodejs.html`, `edge.html`.
- Mobile Chromium fixture mounted the actual enrollment component: first-login full-screen, skip persisting for the day, next-day reminder, error retaining the dialog, retry success and iPhone Home Screen guidance passed. [Evidence](notification-ui-check.json). This fixture does not prove live permission/FCM delivery. Optional reproduction: set `OFFICE_PLAYWRIGHT_PATH` to an installed Playwright module and run `node tests/notification-ui.browser.cjs` (override `OFFICE_CHROME_PATH` if needed).
- Phone delivery, iOS permission, OS battery behavior and Firebase certificate matching require actual deployed-device verification. Build/test passing is not proof of push delivery.

## Manual deployment and phone verification

Local .env.local already contains the validated user-supplied public key and `NEXT_PUBLIC_APP_URL=https://office-dashboard-blond.vercel.app`. It remains ignored by Git; no environment secrets were added to tracked files.

1. Firebase console → Project settings → Cloud Messaging → Web configuration/Web Push certificates: enable Cloud Messaging API if needed and generate/select a public VAPID key.
2. Set `NEXT_PUBLIC_FIREBASE_VAPID_KEY` to that exact public key in Vercel Production (local .env.local is already configured) (Preview too if used). Set `NEXT_PUBLIC_APP_URL` to the canonical HTTPS app origin. Verify existing Firebase browser config and Admin credentials point at the same project. Never put a private certificate key in a NEXT_PUBLIC variable.
3. Deploy updated Firestore rules and indexes (`firebase deploy --only firestore:rules,firestore:indexes`) and wait for index builds. Redeploy Vercel so public build-time variables are embedded. vercel.json only registers the daily calendar cron (Hobby-compatible). Keep calling /api/cron/update-requests hourly from an external scheduler with `Authorization: Bearer <CRON_SECRET>`.
4. On the phone, update/reinstall the PWA if it retains the old worker. On iPhone/iPad use Safari → Share → Add to Home Screen, then launch from that icon on iOS 16.4+. Reinstalling may require granting notification permission again.
5. Sign in → Turn on. Confirm permission granted, device listed, and the real test alert. Test again with Office backgrounded and fully closed. Verify cabin, update, DM/group/client message, mention, task and calendar events; then test mute and per-type toggles.
6. Click an alert and verify the correct role's destination. Sign out and verify the device token is removed. Inspect DevTools Application → Service Workers: exactly one controlling root registration `/sw.js`. Android delayed delivery: disable battery optimisation for Chrome/Office. Denied permissions: Chrome site settings → Notifications; iPhone Settings → Notifications → Office.

## Sources

Firebase's [receive-messages guide](https://firebase.google.com/docs/cloud-messaging/web/receive-messages) documents foreground onMessage and automatic background notification-payload display. The worker intentionally does not display that payload again in onBackgroundMessage. [WebKit's iOS push announcement](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/) documents the Home Screen/user-gesture requirements. The installed Firebase worker source additionally confirmed its FCM_MSG notification-data wrapper.
