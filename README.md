# Office — Task & Presence Tracker

A bright, desktop-style office app (white + dodger blue) built on **Next.js 15 (App Router)** and **Firebase**.

- **Admin**: call people to the cabin in one tap, or switch to **Ask for update** and tap a name to ask what they're working on (or **Ask everyone**, or hourly on autopilot). Manage employee accounts (create, reset password, ban, kick out, remove), assign tasks, read daily and hourly updates, manage job roles.
- **Employee**: see and update assigned tasks, post a daily update, and get real-time pop-ups with loud, repeating sounds: "You're called to the cabin" and "Boss is asking for an update" (reply right in the pop-up).

- **Projects**: staff directory at `/admin/projects` and `/dashboard/projects`, with cards, list and status board, private details, project tasks, milestones, files, activity, updates and safe client summaries.
- **Content calendar**: one calendar for the creative and development teams — Month / Week / Agenda / Board / Timeline, drag to reschedule, recurring items, client approvals, @mention comments, reminders, `.ics` / CSV export. See [Content calendar](#content-calendar).
- **Custom groups**: any active staff member can create a private group from Chat or the rail’s **+** menu. Project teams get a linked group automatically. App admins cannot read groups they have not joined.
- **Chat**: a Team group room for everyone, private 1:1 chats with anyone on the team (tap a name or face to open their profile, then **Message**), and client rooms.
- **Clients**: the admin adds a client with a login, their project and a short brief, picks who on the team **works on** the project, and who **can chat** with the client. Clients sign in to a portal that shows only their project brief and their chat.
- **Profiles** (`/admin/profile`, `/dashboard/profile`, `/client/profile`, or tap your name in the header): photo or initials on one of six tints, headline, bio, pronouns, location, phone, skills and links. Name and job role stay admin-controlled. Includes a **Security** section to change your own password (just the new one; no current password needed).
- **Monthly activity calendar** on the profile: summary cards plus a Mon–Sun month grid with quiet intensity shading and markers. Tap a day for details. Admins can open any employee's calendar (**Employees → Manage → View activity**, or the selector on their profile).
- **Chat, WhatsApp-style**: my bubbles on the right, others on the left, tails, grouping, sticky date pills, delivery ticks (clock → ✓ → blue ✓✓) with **Seen by**, an "N unread messages" divider, a jump-to-latest button, infinite scroll upward, quoted replies (swipe right on a phone, hover on desktop), typing indicator, clickable links, **@mentions** in the Team and client rooms (with an "@" badge, a **"Priya mentioned you" pop-up** on any page, chime and browser notification), plus **delete for me / delete for everyone / clear chat** (see "Deleting messages and clearing chats").
- **Full-window chat** like WhatsApp Web on `/admin/chat`, `/dashboard/chat` and `/client`: a sidebar (30%, 320–420 px) plus the conversation, an optional **Contact / Group info** panel (photo, bio, members, shared media & documents, mute), a faint `*` pattern behind messages, Ctrl/Cmd+K to search, ↑/↓ to move between chats, and Esc to close panels.
- **Emoji, photos and documents** in chat: a built-in emoji picker (search, skin tones, recently used), photos compressed in the browser, documents up to 25 MB, a preview-before-send screen, drag-and-drop and paste, upload progress with cancel/retry, and a lightbox.
- **Loud, noticeable alerts**: synthesised sounds for each kind of alert, browser notifications, vibration, a flashing tab title, a favicon badge, and optional push notifications when the tab is closed.

There's no public sign-up. Employees and clients only get accounts from an admin.

---

## Design

The app runs in a desktop-style frame: a solid blue **72px left rail** (Home, Chat, Activity, Tasks, More, a "+" quick-create button and your avatar menu), and a white content area that fills the rest of the window (12px radius only on its top-left corner, 1px left border): a **52px white top bar** (sidebar toggle, back/forward, recent pages, **Search Office** with Ctrl/⌘ K, help, sound alerts, notifications) above the page. Below 768px the rail becomes a bottom tab bar, the top bar stays white and there are no frame gaps and safe-area insets are respected.

**Home pages** (`/admin`, `/dashboard`, `/client`): greeting, a quick box that posts to #Team (staff) or the project chat (client) — admins can also type `/task`, `/call @name` or `/ask @name` — "Suggested for you", an **Agenda** (Today / Tomorrow), **Upcoming and overdue**, and a **detail panel** (Overview · Chat · Related, bottom sheet on phones). The admin home keeps the Call to cabin / Ask for update board underneath. Client chat moved to `/client/chat`; employees get `/dashboard/tasks`.

**Activity** (`/admin|dashboard|client/activity`) is derived from existing data (mentions, cabin calls, update requests, tasks, client-room messages) for the last 7 days; no extra collection or rules. Read state is kept per device in localStorage (opening a chat also marks its items read).

### Design tokens (`app/globals.css`)

| Token | Light | Dark | Use |
| --- | --- | --- | --- |
| `--brand` | `#1E90FF` | `#1E90FF` | rail, highlights, active states, focus rings, big fills |
| `--brand-strong` | `#1873CC` | `#4DA8FF` | buttons with white text, links, small blue text (AA on white) |
| `--brand-hover` | `#1566B8` | `#74BBFF` | button hover |
| `--brand-50` / `--brand-100` | `#EAF4FF` / `#D6EAFF` | `#10294A` / `#16365E` | tinted backgrounds, selected rows, chips, my chat bubbles |
| `--rail` | `#1873CC → #166ABD` | `#0E2A4D` | left rail (the only blue part of the window) |
| `--field` / `--placeholder` | `#F3F5F8` / `#8A94A3` | `#1A2533` / `#6F7C8C` | top-bar search field and icon hover / placeholder text |
| `--surface` / `--surface-2` | `#FFFFFF` / `#F7F9FC` | `#0F1620` / `#141D29` | panel / cards on tinted areas |
| `--fg` / `--muted` / `--faint` / `--line` | `#1D1C1D` / `#616061` / `#9AA3AE` / `#E6E9EE` | `#E8EDF3` / `#9AA7B6` / `#627083` / `#223041` | text and borders |
| `--success` / `--warning` / `--danger` | `#12A150` / `#E8A317` / `#D9363E` | lighter variants | status pills, badges |

Never put small white text on `--brand` (≈3:1); use `--brand-strong`. The old names (`--bg`, `--accent-*`, `--hover`, `--ok`, `--bubble-me`) are kept as aliases, so Tailwind classes like `bg-accent-bg` still work. Utility classes: `.card`, `.card-title`, `.btn`, `.btn-primary`, `.icon-btn`, `.tag(-accent|-ok|-warn|-danger)`, `.pill(-now|-soon|-due|-overdue)`. Radii: panel 12px, cards 10px, buttons 8px, pills 999px. Weights: 600 for greetings, card titles and names; 500 for labels; 400 body. Motion is 150–250ms ease-out and turns off with `prefers-reduced-motion`. Icons are inline SVG (`components/ui/icons.tsx`); the logo is `components/ui/Logo.tsx` / `public/icon.svg`.

## Stack

| Piece | Used for |
| --- | --- |
| Next.js 15 + TypeScript | App Router, Server Actions, Route Handlers, middleware |
| Firebase Auth (email/password) | Login. Login IDs map to `{loginId}@office.local` |
| Cloud Firestore | Data + real-time listeners (`onSnapshot`) |
| Firebase Admin SDK | All account management, session cookies, cron job, push (server-only) |
| Supabase Storage | Private chat photos and documents; Firebase still owns authentication |
| Firebase Cloud Messaging | Optional web push when the tab is closed |
| Vercel Cron | Hourly "Ask for update" (`vercel.json`) |
| Tailwind CSS v4 | Styling (design tokens in `app/globals.css`) |
| Framer Motion | Row re-ordering (`layout`) and small transitions |
| jose | Verifies the session cookie in Edge middleware |

## Folder structure

```
app/
  login/                  Login page
  admin/                  Cabin (/admin), employees, clients, tasks, updates, chat, settings
  dashboard/              Employee home + chat
  client/                 Client portal (project brief + chat)
  api/auth/session/       Exchanges an ID token for an httpOnly session cookie
  api/cron/update-requests/  Hourly "Ask for update" job (protected by CRON_SECRET)
components/
  admin/                  Admin screens
  employee/               Employee dashboard, cabin-call pop-up, update-request pop-up
  chat/                   Inbox, full-window chat view, thread, composer (@mentions, emoji, attach), info panel,
                          attachments (grid, document card, lightbox), shared media, emoji picker
  notify/                 Notification prefs provider, sound-unlock banner, sound/notification settings
  profile/                Profile page, avatar editor, security (password), stats, monthly calendar
  client/                 Client portal
  auth/SessionProvider    Client session: kick-out detection, presence heartbeat
  layout/, ui/            Shell, modal, toast, tags, small bits
lib/
  firebase/               Client SDK init + real-time hooks
  firebase/admin.ts       Admin SDK init (server-only)
  admin/                  Server Actions (employees, clients, profile sync, chat clear/file cleanup, push) + session checks
  chat.ts                 Sending messages, read markers, typing, mentions, conversation ids
  activity.ts             Heartbeat minutes + messages sent (activity docs)
  analytics.ts            Monthly aggregates for the calendar (pure functions)
  profile.ts              Profile validation + in-browser photo crop/resize
  password.ts             Change your own password (client side: server action → re-sign-in → fresh session cookie)
  passwordPolicy.ts       Password rules shared by the profile form and the server (8–128, letter + number, ≠ login ID)
  loginId.ts              Automatic "firstname.evolkun" login IDs (shared by the form preview and createEmployee)
  admin/account.ts        changeMyPassword server action (any role: Admin SDK update, revoke, sessionVersion bump)
  attachments.ts          File checks, image compression (≤ 1600 px, EXIF stripped), signed uploads, expiring download URLs
  emoji-data.ts           Compact emoji set for the picker (lazy-loaded)
  sounds.ts               Synthesised alert sounds (Web Audio + compressor), unlock handling
  attention.ts            Flashing tab title + favicon badge
  notify.ts, push.ts      Browser notifications, FCM web push registration
  prefs.ts                Notification preferences (defaults, validation)
  updateSettings.ts       Hourly auto-ask settings + working-hours check
  session-edge.ts         Edge-safe session cookie verification for middleware
types/                    Shared TypeScript types
scripts/create-admin.ts   One-time admin seed
firestore.rules           Firestore security rules
storage.rules             Deny-all lockdown for a legacy Firebase Storage bucket
supabase/storage.sql      Private chat-files bucket, size and MIME configuration
firestore.indexes.json    Composite indexes
vercel.json               Hourly cron job
app/manifest.ts           Installable Office web app manifest
app/offline/              Public offline fallback
public/sw.js              Shared offline/static cache + FCM push worker
public/firebase-messaging-sw.js  Compatibility entry for old push registrations
public/icons/             App icons, maskable icon, Apple touch icon and notification badge
tests/                    Unit tests, Firestore rules tests, optional legacy Storage lockdown tests
```

## Data model

```
users/{uid}               name, loginId, role (admin|employee|client), jobRole, status, online, lastSeen, sessionVersion,
                          photo (256px WebP data URL), photoThumb (64px), avatarTint (0–5), bio, headline,
                          pronouns, location, phone, skills[], links[],
                          notificationPrefs {volume, cabin, update, messages, mentions, muted[]},
                          passwordChanges[] (ms timestamps of the last hour's self-service changes; server only)
users/{uid}/fcmTokens/{token}   createdAt, userAgent (push tokens, one per device)
tasks/{id}                title, description, priority, dueDate, assignedTo, assignedBy, status, projectId? (linked project), createdAt, updatedAt,
                          completedAt (set when done, null otherwise)
dailyUpdates/{uid_date}   employeeId, date, content, createdAt, updatedAt
calls/{id}                employeeId, calledBy, calledAt, status, acknowledgedAt
updateRequests/{id}       employeeId, requestedBy (uid or "auto"), requestedAt, status (waiting|answered|cancelled),
                          response, answeredAt, source (manual|auto), dismissedAt (admin cleared it from the board)
settings/updateRequests   enabled, startHour, endHour, days[], timezone, onlyOnline
activity/{uid_date}       uid, date (local YYYY-MM-DD), activeMinutes, firstSeenAt, lastSeenAt, messagesSent
jobRoles/{id}             name, team (creative|development|other; content calendar)
clients/{uid}             name, company, loginId, projectName, brief, assignees[], chatMembers[], status
conversations/{id}        type (group|direct|client), members[], name?, description?, avatar?, groupAdmins[], createdBy, createdAt, projectId?, joinedAt{}, archived?, memberInfo{uid: {name, role, photo, avatarTint, status, createdAt}},
                          lastMessage, lastMessageAt, lastSenderId, lastRead{uid: time}, lastDelivered{uid: time},
                          mentionedAt{uid|"everyone": time}, typing{uid: time},
                          lastMention{uid|"everyone": {by, byName, text ≤ 120, messageId, at}}, lastMentionId
                          (the newest message with mentions; drives the mention pop-up),
                          clearedAt{uid: time} ("Clear chat", per person), hiddenFor[] (1:1 "Delete chat")
conversations/{id}/messages/{id}   senderId, senderName, senderRole, text, createdAt, mentions[], replyTo{id, senderName, text},
                          hiddenFor[] ("Delete for me"), deleted, deletedAt, deletedBy ("Delete for everyone" tombstone),
                          system (server notes such as "Chat cleared by an admin"),
                          attachments[{kind (image|file), path, name, size, mime, width?, height?, blur?, pages?}],
                          hasAttachments (for "Shared media")
```

Files live in the **private Supabase Storage** bucket `chat-files`, at `chat/{conversationId}/{senderUid}/{messageId}/{fileName}`. Firestore stores only paths and attachment metadata, never URLs or tokens. Firebase remains the only authentication provider; Supabase is used only for file storage. `lib/supabase/server.ts` imports `server-only` and holds the service role client. There is no Supabase login, database use, or browser service role key.

`POST /api/files/upload-url` checks the Firebase session cookie and active account, authorizes the room using the Firestore `canChat` logic, validates MIME/size, sanitizes the filename, and mints a non-overwriting signed upload. It accepts `{conversationId, fileName, mime, size, messageId?}`; the optional existing outbox ID keeps all files associated with the same Firestore message. Without it the server assigns and returns a message ID. Files cannot be added to a message that already exists. The browser uses the returned signed URL in an XHR PUT with the public anon key, explicit content type, byte progress and cancellation, following the [Supabase signed upload API](https://supabase.com/docs/reference/javascript/file-buckets-uploadtosignedurl). No app file passes through Firebase Storage.

`GET /api/files/url?path=...` and `POST /api/files/url {paths: [...]}` recheck the Firebase session and every requested room before signing URLs for **600 seconds**. Batch requests are capped at 100. `download=originalFileName` asks Supabase for an attachment download with the original name. All API responses are private/no-store. Image requests are coalesced per render and cached only in browser memory until one minute before expiry; a failed/expired image URL is refreshed once on demand.

Conversation ids: `team` (everyone on staff), `dm_{uidA}_{uidB}` (private 1:1, sorted uids) `client_{clientUid}`, and private custom rooms `group_{autoId}`.

Client rooms keep a small copy of each person in `memberInfo`: the client, the team members who can chat, **and all admins**. That way clients see names and photos and can @mention people without reading staff user docs. It stores the 64px thumbnail, never the full photo, so conversation docs stay small. The copy is refreshed by the Server Actions whenever a name, photo or room membership changes.

## Security rules at a glance

| Data | Read | Write |
| --- | --- | --- |
| `users/{uid}` | admins: all · staff: staff · everyone: own doc | admins: anyone else · you: only presence (`online`, `lastSeen`) + profile fields (`photo`, `photoThumb`, `avatarTint`, `bio`, `headline`, `pronouns`, `location`, `phone`, `skills`, `links`); clients: only `photo`, `photoThumb`, `avatarTint`, `bio`, `headline`, `links`. Nobody changes their own `role`, `status`, `name`, `jobRole` or `sessionVersion` |
| profile limits | | photo ≤ 60 KB image data URL, thumbnail ≤ 12 KB, bio ≤ 300, headline ≤ 80, pronouns ≤ 30, location ≤ 60, phone ≤ 30, skills ≤ 10 × 24 chars, links ≤ 3 × `https://` |
| `tasks` | admins · assignee | admins · assignee: `status` + `updatedAt` + `completedAt` (= server time when done, null otherwise) |
| `activity/{uid_date}` | admins · owner | owner (staff) only, editable day only, only +1 steps: a heartbeat minute (at most one per ~minute) or one message |
| `conversations/{id}` | members (+ admins for team/client rooms; DMs only the two people; custom groups strictly members-only, app admins included) | members: last-message fields, **own** `lastRead` and `lastDelivered` (= server time, admins included), **own** `typing` (= server time), `mentionedAt` (only with a new message, only people in the room, never yourself, ≤ 20, `everyone` = admins in Team only, value = server time), `lastMention` + `lastMentionId` (only together with a **new** message of yours whose id is `lastMentionId`; keys = exactly that message's `mentions`, never yourself, client rooms: only people in `memberInfo`, never in 1:1s; every new value has `by` = you, `at` = server time, `messageId` = that message, `text` ≤ 120 chars), **own** `clearedAt` (= server time), `hiddenFor`: add/remove only yourself (1:1 only). The preview may change to exactly "This message was deleted" when your own latest message is deleted |
| `…/messages/{id}` | same as the room | create as yourself: `mentions[]` (≤ 20, group rooms only), `replyTo` `{id, senderName, text ≤ 140}`. Update only to add/remove **your own** uid in `hiddenFor`, or to make a tombstone (`text: ""`, `deleted`, `deletedAt` = server time, `deletedBy` = you, mentions/replyTo removed): your own message within 48 h, or an admin in Team/client rooms (never in 1:1s). Text is never edited. Hard delete: admins in group rooms only |
| attachments | | ≤ 10 per message, only keys `kind, path, name, size, mime, width, height, blur, pages`. `path` must be `chat/{this room}/{you}/{this message id}/…`. Images ≤ 10 MB (webp/jpeg/png/gif), files ≤ 25 MB. Text may be empty when there are attachments. Tombstones remove them |
| `updateRequests` | admins · the employee it's for | admins: everything · employee: only a **waiting** request for them → `status: "answered"`, `response` (1–2000 chars), `answeredAt` = server time. Clients: nothing |
| `settings/*` | admins (`settings/projects`, `settings/calendar`: staff) | admins (`settings/projects`, `settings/calendar`: server only) |
| `jobRoles` | staff | admins |
| `calendarItems`, `clientCalendar`, `notifications` | see [Content calendar → Permissions](#permissions) | server only (comments: see there) |
| `users/{uid}/fcmTokens` | owner | owner (create/delete their own device tokens) |
| Supabase `chat-files` | private; access through signed URLs minted after Firebase session + room checks | signed uploads into your own folder only, no overwrite; server service role removes objects in batches of 100. No anon/authenticated RLS policies granting direct object access |

## Who can see what in chat

| | Team room | 1:1 chats | Client room |
| --- | --- | --- | --- |
| Admin | yes | only their own | every client |
| Employee | yes | only their own, with anyone on staff | only clients where they're in **Can chat** |
| Client | no | no | only their own |

Private 1:1 chats are private even from admins: the security rules only let the two people in them read them. Clients can't see the team list, tasks, updates, or anyone's presence. Admins manage client-room access from **Clients → Manage**. Removing an employee also takes them off every client project and client chat.

## How auth works

1. The login form signs in with the Firebase client SDK, then posts the ID token to `/api/auth/session`.
2. The server verifies it with the Admin SDK, checks the `role` custom claim and that the Firestore user is `active`, and sets an **httpOnly session cookie**.
3. **Middleware** verifies that cookie's signature on every `/admin/*`, `/dashboard/*` and `/client/*` request: admins only on `/admin`, employees only on `/dashboard`, clients only on `/client`, everyone else goes to `/login`.
4. The **admin and dashboard layouts** check again on the server with `verifySessionCookie(..., checkRevoked = true)`, so a kicked-out, banned or removed user is rejected on their next request.
5. Open tabs sign out **instantly** too: the client listens to its own `users/{uid}` doc. Kick out, ban and remove all bump `sessionVersion` (and change `status`), and the listener signs out right away.

Roles live in two places, as the spec asks: the Auth custom claim (`role`), which the rules and middleware trust, and the Firestore user doc.

---

## Setup

### 1. Create the Firebase project

1. Go to the [Firebase console](https://console.firebase.google.com) and click **Add project**.
2. **Build → Firestore Database → Create database**. Start in production mode and pick a region near your office.
3. **Build → Authentication → Get started → Sign-in method → Email/Password → Enable**. Leave "Email link" off.
4. **Project settings → General → Your apps → Web (`</>`)**. Register an app and copy the config values.

### 2. Create a service account key (for the Admin SDK)

1. **Project settings → Service accounts → Generate new private key**.
2. Open the downloaded JSON. You need `project_id`, `client_email` and `private_key`.
3. Never commit this file. `.gitignore` already ignores `serviceAccountKey*.json`.

### 3. Fill `.env.local`

```bash
cp .env.example .env.local
```

```env
NEXT_PUBLIC_FIREBASE_API_KEY=...
NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=your-project.firebaseapp.com
NEXT_PUBLIC_FIREBASE_PROJECT_ID=your-project
NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID=...
NEXT_PUBLIC_FIREBASE_APP_ID=...

FIREBASE_ADMIN_PROJECT_ID=your-project
FIREBASE_ADMIN_CLIENT_EMAIL=firebase-adminsdk-xxxxx@your-project.iam.gserviceaccount.com
FIREBASE_ADMIN_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\nMIIE...\n-----END PRIVATE KEY-----\n"
```

Keep `FIREBASE_ADMIN_PRIVATE_KEY` on one line, in double quotes, with literal `\n`. The app converts them back to newlines.

### 4. Configure Supabase Storage (photos and documents only)

1. Create a Supabase project. Copy the project URL, **anon** key, and **service role** key from its API settings. Add these values to `.env.local` and the hosting environment:

   ```env
   NEXT_PUBLIC_SUPABASE_URL=https://YOUR_PROJECT.supabase.co
   NEXT_PUBLIC_SUPABASE_ANON_KEY=YOUR_ANON_KEY
   SUPABASE_SERVICE_ROLE_KEY=YOUR_SERVER_ONLY_SERVICE_ROLE_KEY
   SUPABASE_BUCKET=chat-files
   ```

   The URL and anon key are browser-safe and used only for signed uploads. The service role key stays on the Next.js server; never prefix it with `NEXT_PUBLIC_`. The only added npm dependency is `@supabase/supabase-js`. No Firebase token is sent to Supabase and no Supabase Auth setup is needed.

2. Run [`supabase/storage.sql`](supabase/storage.sql) in the Supabase SQL editor, or create the bucket manually under **Storage → New bucket**. Keep `chat-files` **PRIVATE** (Public OFF), set the file-size limit to **25 MB**, and allow exactly these MIME types:

   ```text
   image/jpeg
   image/png
   image/webp
   image/gif
   application/pdf
   application/msword
   application/vnd.openxmlformats-officedocument.wordprocessingml.document
   application/vnd.ms-excel
   application/vnd.openxmlformats-officedocument.spreadsheetml.sheet
   application/vnd.ms-powerpoint
   application/vnd.openxmlformats-officedocument.presentationml.presentation
   text/plain
   text/csv
   application/zip
   ```

3. Add **no** policies on `storage.objects` that grant `anon` or `authenticated` access to this bucket. Review existing broad policies too: they must exclude `chat-files`. Only the server's service role mints upload/read URLs and deletes files. The SQL file configures the bucket and lists existing object policies for inspection; it creates no access policies.
4. The signing route enforces images ≤ 10 MB after browser compression and documents ≤ 25 MB. The bucket enforces the overall 25 MB limit and MIME allowlist. The browser keeps the existing ≤ 1600 px WebP (~0.8) compression, EXIF stripping, tiny blur placeholder, and unmodified animated GIFs (≤ 10 MB). Source photos may be up to 25 MB before compression.
5. For an existing installation, copy any old Firebase chat objects into Supabase at their **unchanged paths** before switching the app. There is no runtime Firebase Storage fallback, and this code change does not migrate existing cloud objects. Firebase Storage is no longer required for new installations. If you keep a legacy Firebase bucket, `storage.rules` now denies all client reads/writes; deploy that lockdown only after migrating the old objects. Previously issued Firebase download tokens need to be revoked separately if retiring that bucket.

See [Supabase signed uploads](https://supabase.com/docs/reference/javascript/file-buckets-createsigneduploadurl) and [signed downloads](https://supabase.com/docs/reference/javascript/file-buckets-createsignedurl).

### 5. Install and deploy the rules and indexes

```bash
npm install
npm install -g firebase-tools     # once
firebase login
firebase use --add                # pick your project
firebase deploy --only firestore:rules,firestore:indexes
```

The Next.js file routes enforce room access before minting Supabase URLs. No Firebase Storage setup or CORS configuration is required. To lock down an existing Firebase bucket after migration, optionally run `firebase deploy --only storage`.

### 6. Create the first admin

```bash
npm run create-admin -- --login boss --password "choose-a-strong-one" --name "Your Name"
```

This creates `boss@office.local`, sets the `role: "admin"` claim, writes the user doc and seeds the default job roles. Re-running it with an existing login promotes that account to admin and resets its password.

### 7. Run it

```bash
npm run dev
```

Open http://localhost:3000, sign in with the login ID `boss` and your password, then add employees under **Employees**.

### (Optional) Test the security rules

Needs the Firebase CLI and Java (firebase-tools 14+ needs **Java 21+**; with an older JDK use `npx firebase-tools@13 emulators:exec ...`):

```bash
npm run test:unit       # login IDs, chat status, file access/validation, signed-upload client and cleanup, calendar
npm run test:rules      # Firestore rules
npm run test:storage    # optional legacy Firebase Storage deny-all rules
```

The tests read the emulator addresses from `FIRESTORE_EMULATOR_HOST` / `FIREBASE_STORAGE_EMULATOR_HOST`, which `emulators:exec` sets.

---

## Deploy to Vercel

1. Push the project to GitHub. Make sure `.env.local` isn't committed.
2. On [vercel.com](https://vercel.com): **Add New → Project** and import the repo. The framework is detected as Next.js.
3. **Settings → Environment Variables**: add the variables from `.env.example`. For `FIREBASE_ADMIN_PRIVATE_KEY`, paste the value with the `\n` sequences (no surrounding quotes needed in the Vercel UI). Also add:
   - `CRON_SECRET`: a long random string (for example the output of `openssl rand -hex 32`).
   - `NEXT_PUBLIC_FIREBASE_VAPID_KEY` (optional, for push): **Firebase → Project settings → Cloud Messaging → Web Push certificates → Generate key pair**, then copy the key.
4. Deploy. `vercel.json` registers the hourly cron (`0 * * * *` → `GET /api/cron/update-requests`) and the daily content-calendar reminders (`0 4 * * *` = 09:30 IST → `GET /api/cron/calendar`). Vercel sends `Authorization: Bearer $CRON_SECRET` with each call. You can see it under **Settings → Cron Jobs**.
   - **Hobby plan:** cron jobs run at most once a day, so the hourly schedule needs **Pro**. Alternatively, keep Hobby and call the endpoint hourly from any external scheduler (cron-job.org, GitHub Actions, …) with the header `Authorization: Bearer <CRON_SECRET>`.
   - Test it: `curl -H "Authorization: Bearer $CRON_SECRET" https://your-app.vercel.app/api/cron/update-requests`.
5. In Firebase: **Authentication → Settings → Authorized domains → Add domain**, and add your Vercel domain (for example `office.vercel.app`) plus any custom domain.
6. Turn the hourly mode on in **Settings → Ask for updates automatically** (working hours, days, time zone, online only).

---

## Notes and behaviour details

- **Clients** sign in on the same `/login` page with the login ID you give them. One client account has one project. For a second project with the same company, create another client login.
- **Assign work to** and **Who can chat** are separate on purpose: someone can work on a project without talking to the client, and vice versa. "Add everyone working on it" copies the first list into the second.
- **Chat unread counts** show next to **Chat** in the nav, in the tab title ("(3) Chat · Office") and as a badge on the favicon.
- **Messages** can't be edited (they can be deleted; see below). Note: the rules keep 1:1 chats private inside the app, but anyone with access to the Firebase console (the project owner) can still see all data.

- **Login IDs**: 3–32 characters, lowercase letters, digits, `.`, `-`, `_`. They're stored as `{loginId}@office.local` in Firebase Auth. People sign in with just the login ID, e.g. `rahul.evolkun`.
- **New team members get their login ID automatically**: type the full name and the form shows `Login ID: rahul.evolkun · Available ✓` (checked 400 ms after you stop typing). The first name is lowercased, accents become plain letters (é → e) and anything but a–z / 0–9 is dropped. If it's taken (in Firebase Auth or by any users doc, **including removed members**), it tries `rahulk.evolkun`, then `rahulkoli.evolkun`, then `rahul2.evolkun`, `rahul3.evolkun`, … Names that give nothing usable (e.g. non-Latin scripts) get `member1234.evolkun`. **Edit** lets you type your own (it must still end in `.evolkun`). The server re-runs the same generator (`lib/loginId.ts`) as the source of truth, retries the next candidate if two admins create the same name at once, and the "Account created" screen shows exactly what was saved. Existing members keep their login IDs; clients still get a login ID you type.
- **Ban** disables the Auth account, revokes tokens and signs the person out. **Unban** re-enables it.
- **Kick out** revokes refresh tokens and signs the person out on every device. They can sign back in.
- **Remove** deletes the Auth user, marks the Firestore doc `removed` and closes their open calls. Tasks and daily updates stay for your records. Automatic login IDs never reuse a removed member's ID (their users doc keeps it).
- **Presence**: employees send a heartbeat every 60 s and are marked offline on tab close. Someone counts as online if their last heartbeat is under 2.5 minutes old, which covers browsers that skip the tab-close write.
- **Daily updates**: one per person per day (doc id `{uid}_{YYYY-MM-DD}`), editable until the employee's local midnight. The rules add a server-side backstop so old days can't be changed.
- **Employees changing task status**: the rules allow `status` plus the server-set `updatedAt` timestamp, so the admin can see when it changed.
- **Cabin calls**: the most recent call sits at the top. Tap a called row (or its ×) to cancel it. An acknowledged call stays highlighted until you clear it, so you can see who is on their way.
- **Sounds** are synthesised with Web Audio and sent through a compressor, so they're loud without clipping. A cabin call **rings every 2.5 s** until "On my way" (stops after 60 s). An update request plays a different repeating tone until you reply or minimise it (stops after 30 s). New messages get a short double tone and @mentions a stronger triple tone. Muted chats stay quiet, but @mentions still alert. Default volume is 80%. Change it per person in **Profile → Sounds & notifications** (master volume, per-type on/off, Test sound). It's saved on the device and in `users/{uid}.notificationPrefs`.
- **Audio unlock:** browsers only allow sound after the person has interacted with the page. Until then the speaker button in the top bar shows a muted icon with an amber dot ("Sound alerts are off. Click to turn on"); clicking it unlocks audio and plays a short test chime. The first click or key press anywhere also unlocks sound. If sound is still locked 5 s after load, one quiet toast appears bottom-left (once per session).
- **Every alert** also tries a browser notification (cabin calls and update requests stay until clicked), vibration on phones, a flashing tab title ("🔔 Called to cabin") and the favicon badge.
- **Push when the tab is closed** (optional): set `NEXT_PUBLIC_FIREBASE_VAPID_KEY`, then each person turns on **"Notify me when the tab is closed"** in their profile. Cabin calls and update requests (manual and hourly) are pushed through FCM from the Server Actions and the cron job. **The browser and operating system decide how closed-tab notifications sound**; the app's own ringtones only play while a tab is open. Signing out removes that device's token.
- **Ask for update**: switch the cabin screen to **Ask for update** and tap a name. The row moves to the top: "Update requested · 2 min ago", then "Replied · 1 min ago" with the first line of the reply. Tap a replied row to read it all, ask again, or clear it. **Ask everyone** asks every online employee who has nothing waiting. On the employee's side the pop-up can be minimised to a pill but not dismissed. A waiting cabin call always shows first. **Updates → Hourly updates** lists every request by day and person, with reply times, and highlights unanswered ones.
- **Hourly mode** asks at every full hour from the start time up to (not including) the end time. For example 10:00–19:00 asks at 10:00 … 18:00, on the chosen days in the chosen time zone. It skips anyone with a request still waiting, and offline people if "only online" is on.
- **Photos** are resized to ≤ 1600 px on the long edge and re-encoded as WebP (JPEG where WebP isn't available) at ~0.8 quality. This strips EXIF data such as location. Each photo gets a ~24 px blurred placeholder and its width/height, so bubbles keep their size while loading. Animated GIFs are sent as they are. Originals can be up to 10 MB, documents up to 25 MB (PDF, Word, Excel, PowerPoint, TXT, CSV, ZIP). PDF page counts show when they're cheap to read.
- **Deleting a message with files for everyone** removes its private Supabase objects after the Firestore tombstone is committed. The Server Action rechecks the Firebase session, conversation access and `deletedBy` marker, lists that sender/message prefix and removes objects in batches of 100. **Clear chat for everyone** is admin-only for Team/client rooms, removes the whole room's Supabase prefix (including unreferenced uploads) and deletes message history. Cleanup failures are surfaced. Cancelling aborts URL signing or the in-flight PUT; already completed uploads may remain unreferenced until an admin clears the room. A retry reuses completed files and gets fresh signed uploads for failed ones.
- **Dark mode** follows the system setting by default. The toggle in the header remembers your choice.

- **Changing your own password** (Profile → Security) needs only the new password (twice), with a strength meter, show/hide and "Generate strong password". It runs on the server: the `changeMyPassword` Server Action (`lib/admin/account.ts`) checks the session cookie (revocation included) and that the account is active, validates the password (8–128 characters, a letter and a number, not your login ID), allows **5 changes per hour** (timestamps in `users/{uid}.passwordChanges`, Admin SDK only), then `updateUser`, `revokeRefreshTokens` and bumps `sessionVersion`, so your **other** tabs and devices sign out at once. This tab tells SessionProvider to expect that one bump (`expectSessionBump()`), signs in again with the new password and posts a fresh ID token to `/api/auth/session` for a new cookie, so you stay signed in here. If that last step fails you're signed out and see "Password changed. Please sign in with your new password." The admin's "set password" in **Manage** works as before.
- **Profile photos** are cropped to a square and resized to 256 × 256 WebP in the browser (about 15–40 KB), with a 64 × 64 thumbnail. They're stored as data URLs on the user doc, so there's no Firebase Storage and it works on the free plan. Browsers that can't encode WebP fall back to JPEG.
- **Activity**: the 60-second presence heartbeat also adds one minute to `activity/{uid}_{local date}`, and each message sent adds one to `messagesSent`. The rules allow at most one minute per ~minute, so several open tabs don't count double. Only staff write activity. Clients never see anyone's presence or activity.
- **Calendar numbers**: *days active* = days with heartbeat minutes; *average start* = mean first heartbeat time; *daily updates* = updates this month / working days (Mon–Fri) so far, and the streak counts working days in a row (weekends never break it); *overdue* = tasks due this month that weren't done by their due date; *"On my way" time* = call → acknowledged. Clients see messages per day, days the team replied, average first reply time (from a client message to the next team message) and project age. Tasks completed before `completedAt` existed won't show on the calendar.
- **@mentions**: type `@` in the Team room or a client room. Admins can use `@everyone` in Team. A mention sets `mentionedAt.{uid}` on the room. When that's newer than your `lastRead` you get an "@" badge on the room and on **Chat**, a chime, and a browser notification if you've allowed them.
- **"Priya mentioned you" pop-up**: on any page, for admins, employees and clients. Sending a message with mentions also writes `lastMention.{uid}` on the room (same batch). `InboxProvider` pops it up when it's newer than your `lastRead`, arrived after this tab loaded, and hasn't been shown yet (remembered per tab in sessionStorage). Top-right on desktop, top-centre on phones, below the cabin-call / update-request pop-ups. **Reply** (or a click) opens the chat at that message (`?c={room}&m={message}`) and highlights it for 2 s. It auto-dismisses after 10 s (paused on hover/focus), stacks up to 3 ("+N more mentions"), and Esc dismisses the top one. It plays the mention tone (if mention sounds are on) and vibrates on phones. In a hidden tab you also get a browser notification and a flashing "🔔 Priya mentioned you" title. If you're already reading that chat you only hear a soft ping. Clients only ever get pop-ups from their own project room.
- **Message status** (your own bubbles and sidebar previews): clock = sending (sidebar: once the preview write starts), grey ✓ = saved, grey ✓✓ = delivered to the whole audience, blue ✓✓ = read by the whole audience. Failed messages show a red ! and **Not sent · Tap to retry**. Deleted messages have no ticks. Status changes crossfade over 200 ms.
- **Delivery and reading** use conversation timestamps, with no per-message receipt writes. `InboxProvider` acknowledges received previews in every room, including client rooms, at most once per room per 5 seconds with a trailing update. `lastRead` advances at most once per room per 2 seconds, only in a focused, visible tab with the newest bubble visible in the open conversation. Opening a chat, sending, or scrolling through old messages does not by itself mark new messages read. A read timestamp also proves delivery. These are latest conversation watermarks, so displayed times are the person's latest read/delivery times, not exact per-message receipt times.
- **Message info**: hover a message (or long-press on a phone) → **Info** opens a sliding right panel on desktop or full-screen sheet on mobile, with live **Read by**, **Delivered to** (received but unread), and **Waiting** lists. Available for your messages; admins can also inspect others' messages in Team/client rooms. DMs stay private to their two participants. Your latest message shows a quiet **Seen** time in a DM, or up to five reader avatars, an overflow count and **Seen by everyone** in groups; tap to open Info.
- **Receipt audience**: DM = the other participant; Team = current active staff whose accounts existed when the message was sent; client room = current members plus active admins, excluding the sender and banned/removed accounts. Staff use the existing staff directory; clients use only room `memberInfo`, which now mirrors account status and creation time. Existing entries remain compatible; an admin opening the app backfills legacy room directories, and later profile/membership syncs keep them current. Ban/unban/removal actions refresh room metadata.
- **Optional privacy setting is deferred**: read receipts currently remain enabled. A `lastReadPrivate` map inside a shared conversation would still be readable by every room member (Firestore rules cannot hide individual fields). True private unread watermarks require separate owner-only documents; no misleading privacy toggle is exposed.
- **Typing indicator**: at most one write every 3 s while typing, cleared on send or blur. Markers older than 6 s are ignored.

### Deleting messages and clearing chats

Hover a message (desktop) and use the chevron at its top-right, or long-press it on a phone (450 ms, with a short vibration). You get **Reply, Copy, Info, Select, Delete**.

- **Delete for me** works on any message in any chat. It adds your uid to the message's `hiddenFor`, so it disappears on all your devices but nobody else's. A toast offers **Undo** for 5 seconds. The thread widens its page by the number of hidden messages, so a page still holds 50 visible ones.
- **Delete for everyone** works on your own messages for 48 hours (after that it shows disabled). Admins can also remove any message in the Team room and client rooms, with no time limit, but never in someone's 1:1 chat. The message isn't removed. It becomes a tombstone (`text: ""`, `deleted`, `deletedAt`, `deletedBy`, mentions and quote removed), so order, replies and read ticks keep working. It shows as *"You deleted this message"*, *"This message was deleted"* or *"Removed by an admin"*. Replies quoting it show "This message was deleted" in the quote while the original is loaded. If it was the latest message, the sidebar preview changes in the same batch.
- **Select** (or "Select messages" in the ⋯ menu) lets you tick several messages and delete them in one batched write. Delete for everyone is only offered when every selected message qualifies. **Esc** leaves selection, and **Delete/Backspace** opens the delete dialog.
- **Clear chat** (⋯ menu) sets `clearedAt.{you}`. The thread then only queries messages created after that time (a Firestore `where`, so old history isn't downloaded) and shows "You cleared this chat". Your sidebar shows no preview and no unread badge until something new arrives. Other people's history is untouched.
- **Delete chat** (1:1 only) clears the chat too, and adds you to the conversation's `hiddenFor`, so it drops out of your recent chats. When a new message is sent or received you're taken off `hiddenFor` and it comes back. The person stays listed under People so you can still message them.
- **Clear chat for everyone** (admins, Team and client rooms only) is a Server Action in `lib/admin/chat.ts`. It deletes the messages subcollection with the Admin SDK in batches of 400, resets the last-message fields, mentions and typing, and posts a system note "Chat cleared by an admin". You have to type CLEAR to confirm. It's never offered for 1:1 chats.
- There's no starring in the app, so Clear chat has no "keep starred" option.


## Content calendar

One calendar for the **creative** and **development** teams, at `/admin/calendar`, `/dashboard/calendar` and `/client/calendar` (rail → **Calendar**; on phones it sits under **More**).

### Teams

Each job role belongs to a team (**Settings → Job roles**, a dropdown on each row): Full Stack / Frontend / Backend Developer → Development; SEO Specialist, Graphic Designer, Video Editor, Content Writer, Social Media Manager, UI/UX Designer → Creative; anything else → Other. Roles saved before this feature fall back to those defaults until changed. **Settings → Calendar teams** overrides a person's team (tick both for someone who works with both teams; **Reset** goes back to the job role). The calendar opens on your own team; the switch at the top offers **Creative | Development | All**.

### Features

- **Views**: Month (Mon–Sun grid, type icon + time + title chips with a coloured bar, “+N more” day popover, today highlighted, weekends shaded, hover “+” to add on that day, drag a chip to another day with an **Undo** toast), Week (08:00–22:00 slots + all-day row; drag to move, drag the bottom edge to change duration), Agenda (by day, status pills; the default on phones), Board (Kanban by the team's statuses; drag to change status, with Undo), Timeline (rows by project or client, bars across ~13 weeks, today marker). Phones: Month shows dots and a tap opens the day in a bottom sheet.
- **Top bar**: team switch, view switch, Today, ‹ ›, title, filters (client, project, type, platform, status, assignee, Only mine), **Colour by** Type / Client / Status, search, **+ New**, and **Export** (Download `.ics` of the filtered view, or CSV).
- **Keyboard**: N new · T today · ← → navigate · M / W / A / B switch view.
- **Quick create** (title, type, date, team) with **More options** → the full drawer. The rail’s **+ → New calendar item** opens it too.
- **Item drawer** (right panel on desktop, full screen on phones): inline title, status, priority, date/time, team badge, client/project links, ⋯ (Duplicate, Make recurring, Copy link, Delete), and Details / Comments / Activity tabs.
  - Creative: platform chips, format, caption with a per-platform character counter (warns over the usual limits: X 280, Instagram 2 200, LinkedIn 3 000, Google Business 1 500, YouTube 5 000…), hashtags, target keyword, CTA, files (existing Supabase upload code; image grid + lightbox), a **Preview** in a neutral frame (square post, vertical reel/story, wide video, article card — no platform logos or UI), and **Published URL** once scheduled/published.
  - Development: environment, version, repo/PR/deploy links, release notes, a checklist (add, tick, drag or ↑/↓ to reorder; quick “Backup DB / Run migrations / Smoke test”), and the linked project’s tasks with their status.
  - Both: assignees with roles (writer, designer, editor, developer, reviewer, other), due date vs publish/release date (warns when the due date is after it), client approval box, comments with **@mentions** (the chat mention picker), and an activity log (“Kunal moved this to Scheduled”).
- **Recurring items** (weekly on chosen weekdays, or monthly; every N; until) are expanded in the browser for the visible range. Editing, moving or deleting one occurrence asks **This one / This and following / All**.
- **Approvals**: *Request client approval* makes the item client-visible, moves creative items to “Client approval” and notifies the client. The client approves or requests changes (with a note); the owner is notified, and creative items move to Scheduled / In production.
- **Client portal**: `/client/calendar` (Month / Agenda) shows only their client-visible items — title, type, platforms, date, status, caption, preview images and first names of the team — plus a **Waiting for your approval** card (also at the top of the client home) and a client-visible comment thread.
- **Home**: “Today in the calendar” (your team’s items today), “Due soon”, and “Waiting for my review / approval” (items where you are the reviewer in a review status; admins also see everything in internal/code review). **Project → Calendar** tab shows that project’s items (Month / Agenda).
- **Reminders** (Activity feed + sound + optional web push): assignees 1 day before the due date and on the morning of the publish/release date; the owner when a client approves or requests changes; mentioned people; new assignees; admins when an item becomes overdue (due date passed and not Published/Deployed/Released). The daily Vercel cron `GET /api/cron/calendar` runs at **04:00 UTC = 09:30 IST**; due-tomorrow / today reminders for your own items are also computed in the browser, with the same ids so they never show twice.
- **Holidays**: India’s fixed national holidays (Republic Day, Independence Day, Gandhi Jayanti, Christmas) plus admin-managed office holidays (**Settings → Holidays**) appear as greyed all-day markers. Festivals whose dates move each year should be added as office holidays.

### Data model

```text
calendarItems/{id}         team (creative|development), type, title, description, projectId?, projectName?, clientId?, clientName?, color?,
                           date (YYYY-MM-DD), time? (HH:mm), endDate?, endTime?, allDay, timezone ("Asia/Kolkata"), dueDate?,
                           ownerId, assignees[{uid, role}], assigneeIds[] (for queries), status, priority,
                           approval {required, status (none|pending|approved|changes_requested), byId?, byName?, at?, note?}, approvalRequired,
                           clientVisible,
                           creative: platforms[], format, caption, hashtags[], targetKeyword, cta, publishedUrl
                           development: environment, version, repoUrl, prUrl, deployUrl, releaseNotes, checklist[{id, text, done}]
                           attachments[] (same shape as chat), links[{label, url}],
                           recurrence {freq (weekly|monthly), interval, byWeekday?[0–6, Sun=0], until?} | null, recurring, exdates[], seriesId?,
                           createdBy, createdAt, updatedAt
calendarItems/{id}/comments/{id}   byId, byName, text (1–2000), at, kind (comment|system|approval), mentions?[], clientVisible
clientCalendar/{id}        the client-safe projection: clientId, clientVisible, team, type, title, date, time, endDate, allDay, status,
                           platforms, format, caption, hashtags, attachments (images only), approval, team_names (first names),
                           projectName, recurrence, exdates, updatedAt
notifications/{uid_key}    uid, kind ("calendar"), event, title, body, href, itemId, byId?, byName?, at
settings/calendar          holidays[{date, name}], showPublicHolidays
jobRoles/{id}              name, team (creative|development|other)
users/{uid}.teams[]        optional calendar-team override (admin-set, server-written)
```

Files: the private Supabase bucket at `calendar/{itemId}/{uid}/{batchId}/{safeFileName}`. Staff can read any item's files; uploads need edit rights on the item; clients can only sign the preview images listed in their own projection.

### Permissions

| Who | Read | Write |
| --- | --- | --- |
| Admin | every item, comment and projection | everything (create, edit, status, delete, approvals, teams, holidays) |
| Employee | every item of both teams (the other team is effectively read-only in **All**) and all comments | create items for **their own team(s)**; edit items they **own** or are **assigned to**; change the status of their team's items; comment. Only the **owner** (or an admin) deletes |
| Project lead | as employee | also edits any item linked to **their project** |
| Client | only `clientCalendar` docs where `clientId == them` and `clientVisible == true`, and comments on them marked `clientVisible` — never `calendarItems`, internal comments, checklists, repo/PR links or assignee details beyond first names | Approve / Request changes when approval is pending (server action); client-visible comments without mentions |

All item writes go through the Server Actions in `lib/admin/calendar.ts` (Admin SDK), which recheck the session, active account, team, owner/assignee/lead rights and every referenced person, client and project. Firestore rules deny direct writes to `calendarItems`, `clientCalendar`, `notifications` and `settings/calendar`. Comments are browser writes: author = you, name = your profile name, text 1–2000, `at` = server time, `kind` = "comment", and the item must be visible to you.

Composite indexes (in `firestore.indexes.json`): `calendarItems` team + date, projectId + date, team + recurring; `clientCalendar` clientId + clientVisible + date; `comments` clientVisible + at; `notifications` uid + at (desc).

### Deploy

```powershell
firebase deploy --only firestore:rules,firestore:indexes --project office-tracker-76fa8
```

Then redeploy the app so Vercel picks up the new cron in `vercel.json` (`0 4 * * *` → `/api/cron/calendar`, same `CRON_SECRET`). Test it with `curl -H "Authorization: Bearer $CRON_SECRET" https://your-app.vercel.app/api/cron/calendar`. No migration is needed: existing job roles use the default teams until an admin changes them.

---

## Projects and custom groups

Staff have **Projects** in the rail. The directory supports Active / Completed / Archived / All, search, status/client/lead/tag filters, due-date/progress/recent sort, cards, a table and a status board. Admins and leads can drag board cards; the toast offers Undo. Mobile users can change status on the detail page; its sticky header becomes compact while scrolling. Creation/editing uses two steps for basics, team, dates, priority, tags, milestones, links and client visibility. Project leads can edit the project, add tasks, manage milestones and team membership; only admins archive, duplicate or delete projects.

Detail tabs cover Overview (team profiles, presence, dates, client, links and this-week summary), Tasks (board/list and own-task status changes), Timeline (milestones and a today marker), Files (private uploads plus shared project-chat files), Activity (by day), and Updates (daily updates linked using the new project picker). Auto progress = (completed tasks + completed milestones) / total work; manual mode uses the saved slider value. Admin/lead home agendas show projects due within three days and overdue projects. Existing client briefs and client rooms continue to work.

Settings → Projects has **Employees can see all projects** (default ON, safe directory cards only) and **Employees can create projects** (default OFF; creators become leads). Details always remain members/admin-only. The server writes two projections to enforce this boundary instead of downloading internal details and hiding fields in the browser:

```text
projects/{id}              name, code, description (≤4000), clientId?, clientName?, status,
                           priority, startDate, dueDate, leadIds[], memberIds[], accessIds[],
                           tags[], color (8 tints), progressMode, manualProgress,
                           milestones[{id,title,dueDate,done,doneAt?}] (≤50), links[{label,url}] (≤10),
                           clientVisible, conversationId, createdBy, createdAt, updatedAt, archived
projects/{id}/activity/{id} type, byId, byName, text, at
projects/{id}/files/{id}    attachment metadata + byId, createdAt
projectSummaries/{id}      directory fields, progress, task/milestone counts, accessIds (no description/links/activity)
clientProjects/{id}        clientId, clientVisible, name, status, progress, milestones, dueDate, archived
settings/projects          employeesCanSeeAll (true), employeesCanCreate (false)
```

| Data | Read | Write |
| --- | --- | --- |
| projects, activity and project files | active admin or project lead/member; never a client/non-member employee | Server Actions only; session + current lead/admin checked |
| projectSummaries | admin; employees when directory visibility is enabled, otherwise own project memberships | server only |
| clientProjects | active client, their own `clientId`, `clientVisible == true` | server only; contains no internal tasks/activity |
| linked project tasks | admin, assignee, or project team | server actions update task, activity and safe progress projections atomically; legacy unlinked task rules remain |
| daily updates with projectId | admin, author, or that project’s team | author may link only to a project they can access |
| custom conversations/messages | current active members only; no app-admin read bypass | messages/own receipts/typing/mentions use existing rules; name/members/groupAdmins are server-only |

Project files use the same **private Supabase bucket** and limits, under `projects/{projectId}/{uid}/{uploadId}/{safeFileName}`. Signing checks project membership; uploads and attachment registration require a lead/admin. Clients use their existing client chat files and cannot download internal project files. No URLs or upload tokens are stored in Firestore. Deleting a project removes its attached files and details, detaches its tasks (retaining them), and archives its group/history.

Chat → Groups → **+ New group** (also rail **+ → New group**) offers staff search, chips, Select all, then a name (≤50), description (≤200) and emoji/colour avatar. Group settings support editing info, adding/removing members, promotion, leaving, personal mute, shared files, and archive/delete moderation. Leaving as the last group admin promotes the longest-standing remaining member (`joinedAt`, with deterministic ties). Banned/removed accounts lose group membership; a remaining member inherits administration when needed. System messages record creation and changes. Archived groups are readable but cannot receive new messages/uploads. Mentions, receipts, deletion, uploads and the existing composer work in groups; receipt audiences include only actual members (excluding people who joined after a message).

Project groups mirror project leads/members and use leads as group admins. Manage their team and archive/delete lifecycle from the project page so the group and project do not drift. The optional client-in-project-chat feature is not enabled; clients remain in their original client room. App admins may moderate arbitrary standalone group IDs through `moderateGroup`, but neither that action nor Firestore/file routes reveal a non-member group’s messages.

### Rollout and migration

1. Deploy the new rules and indexes:

   ```powershell
   firebase deploy --only firestore:rules,firestore:indexes --project office-tracker-76fa8
   ```

2. Run the one-time migration with Firebase Admin credentials in `.env.local`:

   ```powershell
   npm run migrate:projects
   ```

   `scripts/migrate-client-projects.ts` creates one deterministic `legacy_{clientId}` project per existing client, using projectName/brief/assignees, the first active assignee as lead (or an active admin), safe projections and a project group. Removed clients become archived projects. Each client is committed in a transaction; re-running skips migrated records and never overwrites later project edits. Existing client records and client chat history are untouched.

3. Restart/redeploy the app. Supabase bucket settings and environment variables stay as configured; no new dependencies are needed.

Validation:

```powershell
npm run test:unit
npm run test:rules
# With the local Firestore emulator running (requires Node module-mock support):
npm run test:actions
npx tsc --noEmit
npx next build
```

The action suite uses demo-office on localhost, mocked sessions, and mocked Supabase cleanup; it never migrates cloud data. It checks lead authorization, employee creation settings, inactive accounts, group synchronization, task/milestone progress, file registration, deletion, group admin succession and moderation. Migration idempotency is also verified against a local emulator during development. TypeScript and a production build were run after both Projects and custom groups.

## Install on phone/desktop

Use the deployed **HTTPS** app (or `http://localhost` for local production testing).
Service-worker registration and installation UI are enabled in production only. For a
local check, run `npm run build` then `npm start`; `next dev` does not register a worker.

- **Android (Chrome/Edge):** open Office, then choose **Install Office app** from the
  mobile banner or your avatar menu. The browser's **Install app / Add to Home screen**
  menu also works. The browser decides when the install prompt becomes available.
- **iPhone/iPad (Safari):** open Office and **Tap Share → Add to Home Screen**. Launch
  Office from that icon. The avatar install item and one-time banner show these instructions.
- **Desktop (Chrome/Edge):** use the address-bar install icon, the browser's Install app
  menu, or **Install Office app** in your avatar menu when available.
- Dismissing the mobile banner is remembered on this device; the avatar menu remains
  available while installation is supported. Already installed/standalone windows hide
  installation prompts. Browsers without an install event use their own menu.

The manifest starts at `/`, which routes to your role's home using the existing session
cookie. Firebase sign-in explicitly uses local persistence. If a valid cookie exists but
Firebase local state is missing, `/api/auth/restore` verifies the active, non-revoked
session and restores only that user's client authentication. iOS/browser storage can be
separate between Safari and a newly installed app: sign in once inside Office if prompted.
Sessions still expire after five days and administrative bans/revocations still apply.
The manifest requests portrait orientation; the operating system decides whether to honor it.

### Offline behavior

`/sw.js` caches the public `/offline` shell, its scripts/styles and icons. Hashed
`/_next/static/*` assets and `/icons/*` use cache-first. Pages use the network first and
show the offline page on network/server failure. Authenticated HTML, redirects, RSC,
server-action requests, `/api/*`, Firestore, Supabase and FCM traffic are never stored by
the worker. Tasks and messages need a connection; there is no offline editing queue.
The offline shell refreshes on an online launch. Cache names are versioned; bump the
worker's `*-v1` suffixes when changing the offline cache format.

The icon generator reuses the existing vector mark in `public/icon.svg`, rendering white
on `#1E90FF`. Run `npm run icons:pwa` after changing that mark. It uses the Sharp package
already supplied by Next.js; generated PNGs and `public/favicon.ico` ship with the app.
The maskable icon has an opaque canvas with the mark inside its central safe zone.

### Push notifications when Office is closed

1. In Firebase console → Project settings → Cloud Messaging → **Web Push certificates**,
   generate a key pair and set its public key as `NEXT_PUBLIC_FIREBASE_VAPID_KEY` in
   `.env.local` and the production build environment. Rebuild after setting it. Keep the
   existing `FIREBASE_ADMIN_*` credentials on the server; ensure the FCM API is enabled.
2. Deploy the existing owner-only token rules with `firebase deploy --only firestore:rules`.
   Tokens are stored at `users/{uid}/fcmTokens/{token}` with `createdAt` and `userAgent`.
   Other users, including client-side admins, cannot access those token documents.
3. In Office → avatar → **Notifications & sounds**, turn on **Notify me when the tab is
   closed** and allow notification permission. On iPhone/iPad this requires an installed
   Home Screen app on iOS/iPadOS 16.4 or newer. Permission is requested from your tap.
4. Cabin calls, manual/cron update requests, chat messages, mentions and existing calendar
   reminders use the Admin SDK. Chat recipients and content are derived from acknowledged
   Firestore messages; recent sender ownership and room access are checked server-side.
   A `pushDispatches` server-only claim prevents duplicate chat dispatch. Optionally enable
   a Firestore TTL policy on its `expiresAt` field to remove old claims.
5. Alert preferences and muted rooms apply to push too. Mentions can alert through a room
   mute when mention alerts are enabled. Invalid/unregistered tokens are removed after FCM
   send errors. Tokens refresh on an opted-in app launch and are removed on sign-out.

Push display and click handling live in the same `/sw.js`; no Firebase SDK imports or
second worker are needed there. The old worker URL delegates to it for existing installs.
Messages use data-only FCM payloads to avoid duplicate notifications. Clicking opens your
role's home for a cabin/update request or the specific conversation/message for chat.
A focused Office window uses the existing realtime alerts instead of a second push alert.

To verify delivery, enable push on a test employee's installed app, close all its Office
windows, then send a cabin call, update request, direct message and mention from another
account. Tap each notification and check its destination. OS permissions, Focus/battery
settings and browser force-stop policies can delay or suppress delivery. Live delivery
requires the real VAPID key and device permission; unit tests mock FCM rather than sending
notifications to real users.

PWA checks: `npm run test:pwa`, `npm run test:push`, `npx tsc --noEmit`, `npx next build`.
The security-rule tests remain available via `npm run test:rules` (Java 21+ for current CLI).
Implementation follows the [Next.js PWA guide](https://nextjs.org/docs/app/guides/progressive-web-apps)
and [Firebase web messaging documentation](https://firebase.google.com/docs/cloud-messaging/web/receive-messages).

### Files changed for the PWA

```text
.env.example
DESIGN.md
README.md
package.json
next.config.ts
app/manifest.ts
app/layout.tsx
app/globals.css
app/offline/page.tsx
app/login/LoginForm.tsx
app/api/auth/restore/route.ts
components/pwa/PwaProvider.tsx
components/layout/AppShell.tsx
components/auth/SessionProvider.tsx
components/notify/NotificationSettings.tsx
lib/service-worker.ts
lib/firebase/restore-session.ts
lib/push.ts
lib/notify.ts
lib/chat.ts
lib/admin/push-core.ts
lib/admin/push.ts
lib/admin/chat-push.ts
public/sw.js
public/firebase-messaging-sw.js
public/favicon.ico
public/icons/icon-192.png
public/icons/icon-512.png
public/icons/icon-maskable-512.png
public/icons/apple-touch-icon.png
public/icons/badge-96.png
scripts/generate-pwa-icons.cjs
tests/pwa-worker.test.cjs
tests/push-server.test.cjs
tests/auth-restore.test.cjs
tests/session-recovery.test.cjs
```

The existing owner-only `fcmTokens` rules and cabin/update/cron callers are reused.
No production credentials or live notification subscriptions are created by this change.
