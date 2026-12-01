---
version: alpha
name: Office
description: A compact office workspace with a blue navigation rail and quiet white work surfaces.
colors:
  primary: "#1E90FF"
  action: "#1873CC"
  background: "#FFFFFF"
  text: "#1D1C1D"
  muted: "#616061"
  border: "#E6E9EE"
typography:
  sans:
    fontFamily: "Inter Variable, system-ui, sans-serif"
  mono:
    fontFamily: "ui-monospace, monospace"
rounded:
  DEFAULT: "0.5rem"
  card: "0.625rem"
  panel: "0.75rem"
spacing:
  rail: "72px"
  topbar: "52px"
components:
  button: {}
  card: {}
  popover: {}
  toast: {}
---

# Office Design System

## Overview

Office is a product interface for administrators, employees and clients managing tasks,
messages and daily updates. Its reference is an office desktop workspace: a blue rail,
white work area and compact, legible controls. English is the established UI language;
the app does not infer a market from device locale. Preserve the current identity when
adding features. Avoid marketing treatments, decorative dashboards or new font families.

Runtime tokens are owned by `app/globals.css`; this document records their roles rather
than generating another token set. `README.md` contains the wider application contract.

## Colors

Use `--brand` for the rail and large accents, `--brand-strong` for small text and white-text
actions, `--surface` for panels, and `--muted` for supporting text. Dark mode uses the
existing `.dark` token overrides. The PWA manifest and icon tiles use the requested
`#1E90FF` brand and `#FFFFFF` launch background.

## Typography

Inter Variable comes from the local font package. Headings and labels use 500–600 weights;
body copy uses 400. Installation and offline text use the same 12–24px scale as the shell.

## Layout

Desktop navigation is a 72px rail with a 52px top bar. Below 768px, navigation becomes
bottom tabs. Safe areas reserve space at the top, bottom and side cutouts. The mobile
installation banner sits above the tabs, has a bounded width and a labelled dismissal.
The offline page uses one compact text column with a clear retry action.

## Elevation & Depth

Existing `--shadow-*` tokens, borders and surface colors define floating elements.
Installation uses the same light border and soft shadow as account popovers.

## Shapes

Buttons use 8px radii, cards 10px and panels 12px. The Office mark is the existing open
O and dot. App icons place the white mark on a blue rounded square; the maskable variant
uses a full blue canvas and keeps the entire mark in the central safe zone.

## Components

`components/layout/Popover.tsx` owns account menu items. `components/pwa/PwaProvider.tsx`
owns installation availability, the one-time mobile banner and iOS instructions.
`components/ui/Toast.tsx` owns application feedback. `.btn`, `.btn-primary`, and `.icon-btn`
remain the shared action styles. Pending installation keeps its button label and geometry;
failure shows corrective inline text. Dismissal never removes the avatar-menu action.

Use native buttons and links, visible focus and accessible names. Installation is a user
gesture; notification permission is requested only from a user tap in enrollment or notification settings. Existing
150–250ms motion and the global reduced-motion override remain authoritative.

## Do's and Don'ts

- Reuse the established navigation, surface colors and action vocabulary.
- Keep installation optional and hide prompts when already running standalone.
- Keep private HTML and API responses out of service-worker caches.
- Do not imply that tasks or messages can be edited offline.

Notification enrollment reuses the surface, button, toast and profile settings styles. The first-device step is full-screen on phones; daily reminders float above navigation so content does not shift. Permission, delivery failure and Home Screen installation help remain visible inline. Device removal is reversible by enabling push again. NotificationSettings owns account preferences and device management; NotificationEnrollment owns onboarding and daily reminders, with browser permission/token state from lib/push.ts.
