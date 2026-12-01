# Performance audit

Measured 1 December 2026. Targets: LCP < 2.5s, INP < 200ms, CLS < 0.1.

## Measurement scope

Lighthouse 12.8.2, headless Chrome, production Next server on localhost, mobile Moto G Power emulation (412x823), simulated slow 4G (150ms RTT, 1.6Mbps), 4x CPU slowdown. Localhost omits deployment network latency. One run per stage is diagnostic, not a field-performance guarantee. Lighthouse navigation measures TBT, not field INP; INP requires real user interactions/field collection.

| Route | Before score | Before LCP | Before TBT | Before CLS | After |
| --- | ---: | ---: | ---: | ---: | --- |
| /login | 84 | 3.669s | 261ms | 0 | **95** · LCP 2.5s · TBT 160ms · CLS 0 ([report](lighthouse-after-login.json)) |
| /dashboard | Unavailable: session required | — | — | — | 97 · LCP 2.4s · TBT 90ms · CLS 0 — redirect → /login ([report](lighthouse-after-dashboard.json)) |
| /admin | Unavailable: session required | — | — | — | 97 · LCP 2.4s · TBT 90ms · CLS 0 — redirect → /login ([report](lighthouse-after-admin.json)) |
| /dashboard/chat | Unavailable: session required | — | — | — | 97 · LCP 2.4s · TBT 80ms · CLS 0 — redirect → /login ([report](lighthouse-after-chat.json)) |
| /dashboard/calendar | Unavailable: session required | — | — | — | 97 · LCP 2.4s · TBT 90ms · CLS 0 — redirect → /login ([report](lighthouse-after-calendar.json)) |

The protected-route "after" rows measure the signed-out redirect plus the login page, not the signed-in screens. They show that the redirect is cheap and the login bundle is lean. They are not measurements of dashboard, chat or calendar rendering.

The protected screens cannot be benchmarked using a signed-out navigation: middleware redirects to /login. No user session was fabricated and no authenticated measurements are claimed. Initial login report: [JSON](lighthouse-before-login.json). The existing pre-change production build was used for this baseline before the first source rebuild.

## Changes

- Firestore initializes persistentLocalCache with persistentMultipleTabManager in browsers; server/no-IndexedDB uses memoryLocalCache. The installed SDK falls back to memory if opening IndexedDB fails (confirmed in installed Firestore implementation). This caches previously authorized data and queued writes, not private HTML in the worker.
- Ref-counted query subscriptions share staff/users/tasks/conversation query listeners across components, keyed by current auth uid and full query contract; final unmount unsubscribes and drops retained state. Terminal query errors evict entries immediately so index-building retries create a fresh listener. No listener data is carried across users.
- Task administration queries selected assignee, status, project and due-date bounds on the server, initially 100 with explicit Load more. Composite equality/date/order indexes are added to firestore.indexes.json. Counts are labelled Showing to describe the loaded subset. All-task analytics retain their full authorized dataset so totals stay correct.
- The activity feed queries recent assignments by createdAt for employees and completions by completedAt for admins, instead of subscribing to every task. Calendar already queries visible date bounds plus recurring series; chat already loads 50 messages with older-page expansion and hidden-message compensation. Updates already query selected date-range start. Full staff lists are needed for mention/assignment directories; the Firestore Web SDK has no select-fields projection, so we do not pretend full user documents are field projections.
- React cache wraps server getSession for request-scoped cookie verification/document reuse. Vercel functions use bom1 per request. Read-only database metadata request confirmed the default Firestore database is asia-south2 (Delhi), not Mumbai. No database relocation was attempted.
- Every existing page/layout directory has loading.tsx using one shared stable skeleton; nav Links retain default prefetch. Root preconnects to Firestore and configured Supabase origin.
- @next/bundle-analyzer15.5.29 is development-only; ANALYZE=true next build generates .next/analyze reports without opening browser windows.
- Shared LazyMotion/domAnimation and m imports reduce default animation features; the photo viewer and month calendar use local domMax to preserve drag gestures. Reduced motion follows system settings. Emoji picker was already dynamic. File preview, calendar drawer/agenda/board/timeline and profile analysis are deferred. The lightbox is extracted into its own dynamically imported module and only mounted when opened. No Doodle game or third-party chart library exists in this repository.
- react-virtuoso renders long admin tasks, employee tasks, employees, daily updates, activity and chat People lists with the nearest existing scroll parent; 50 or fewer rows retain ordinary rendering. Chat bubbles use measured placeholders and persistent message anchors with 800px overscan, preserving quote/deep-link navigation, read-marker observation and older-message scroll restoration. Newest/highlighted/selection rows remain mounted.
- The chat typing indicator, sidebar timestamps/avatars/presence, profile presence, employee presence labels and activity relative times are isolated from page/list rendering. Inbox has separate summary/thread/data contexts; non-chat data strips typing updates while the open chat retains them.
- Images load lazily with async decoding; existing image aspect ratios/avatar geometry remain reserved. New chat images include a compressed inline thumbnail capped at 240px and 10KB, so lists avoid fetching the full original until the lightbox opens. Legacy attachments without thumbnails retain their full-image fallback. Common scrollbars use standard properties; mobile backdrop blur is removed in favor of a solid surface. Chat scroll work is requestAnimationFrame-throttled.
- Existing optimistic chat outbox and calendar status/move updates are preserved. Employee task status now updates immediately, disables duplicate changes while pending, and rolls back with corrective feedback on failure. The worker keeps public assets cache-first and private pages network-first with only a public offline fallback; this intentionally preserves the project security contract against caching authenticated shells across account changes.

Re-verified 1 Dec 2026 (later session): `npx tsc --noEmit` and `next build` pass, and `test:pwa` (10) and `test:push` (38) pass.

The first post-change audit scored 85 with LCP 3.665s, TBT 248ms and CLS 0 ([intermediate report](lighthouse-intermediate-login.json)). Its LCP element was the optional install banner arriving after hydration, and unused Firebase code still loaded on login. The follow-up change defers the automatic install banner until first pointer/keyboard interaction while tracking install-menu availability immediately; Firebase login code is loaded on interaction/submission. The final measurements below use that follow-up build.

## Rendering evidence

A local headless Chromium harness mounted the actual VirtualMessage React component with 200 variable-height rows at 390x844. All 200 anchors remained present, with 17 bubbles mounted initially and 28 after scrolling to message 120. Scroll height stayed 14800px, offscreen deep-link content remounted, and the newest read marker remained present. [Result](performance-virtualization-check.json), [screenshot](performance-virtualization.png). This verifies the component contract, not a fully authenticated end-to-end chat scenario.

An additional browser fixture mounted the actual MyTasksPage with a deferred failing server action. The selected status immediately changed to In progress and all status buttons disabled with one server call; after rejection it returned to Pending, re-enabled the controls and displayed the restoration message. [Result](performance-optimistic-task-check.json).

The actual VirtualList was also checked with 200 group conversations: 18 rows mounted initially, selecting group 150 mounted its row, a new equivalent snapshot preserved a manual scroll back to 0, and filtering to 20 rows rendered all 20. [Result](performance-sidebar-check.json), [reusable browser check](../tests/virtual-list.browser.cjs).

The actual PwaProvider browser check confirms the banner stays absent before interaction, explicit install is available immediately, interaction shows the banner, dismissal retains the install-menu action, and explicit install prompts once. [Result](performance-install-banner-check.json), [reusable check](../tests/pwa-banner.browser.cjs).

## Remaining verification

Deploy Firestore indexes before testing filtered queries; index-building retries remain supported. Test full signed-in dashboards/admin/chat/calendar on a mid-range Android phone over 4G, including long lists, load older, unread-divider position, quote navigation, incoming messages while scrolled up, image viewer gestures and filter changes. Run Lighthouse with existing role-specific browser sessions and record field INP. The stated performance targets are not claimed achieved from a signed-out localhost audit. Date-dependent home, cabin-board and update-grouping views retain minute-scale ticks where they change grouping or due status, rather than only a time label.

Existing attachment rules accept two simultaneous images with full metadata; uploads with 3–10 such images can exceed the pre-existing Firestore rules expression budget. Thumbnail changes do not expand the original attachment-count guarantee.

References: [Firebase offline cache](https://firebase.google.com/docs/firestore/manage-data/enable-offline), [Next bundle analyzer](https://nextjs.org/docs/14/app/building-your-application/optimizing/bundle-analyzer).
