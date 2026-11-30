/* Icons for calendar item types (24×24, 1.75 stroke, same style as components/ui/icons). */
import type { CalendarIcon } from "@/lib/calendar";

const PATHS: Record<CalendarIcon, React.ReactNode> = {
  post: (<><rect x="4" y="4" width="16" height="16" rx="3" /><circle cx="9" cy="9.5" r="1.6" /><path d="m4.5 17 4.5-4.5 3.5 3.5 2.5-2.5 4.5 4.5" /></>),
  carousel: (<><rect x="6.5" y="5" width="11" height="14" rx="2.5" /><path d="M3.5 7.5v9M20.5 7.5v9" /></>),
  reel: (<><rect x="6" y="3.5" width="12" height="17" rx="3" /><path d="m10.5 9.5 4 2.5-4 2.5z" /></>),
  story: (<><circle cx="12" cy="12" r="8" strokeDasharray="3.2 2.2" /><circle cx="12" cy="12" r="4.5" /></>),
  video: (<><rect x="3.5" y="6" width="17" height="12" rx="3" /><path d="m10.5 9.5 4 2.5-4 2.5z" /></>),
  article: (<><path d="M6.5 3.5h8l3.5 3.5v13.5h-11.5z" /><path d="M14 3.5V7h4M9.5 11h5M9.5 14h5M9.5 17h3" /></>),
  mail: (<><rect x="3.5" y="5.5" width="17" height="13" rx="2.5" /><path d="m4.5 7 7.5 6 7.5-6" /></>),
  megaphone: (<><path d="M4 10v4h3l8 4.5v-13L7 10z" /><path d="M18 9.5a3.5 3.5 0 0 1 0 5M7.5 14l1 5h2.5l-1-4.5" /></>),
  case: (<><rect x="3.5" y="7" width="17" height="12.5" rx="2.5" /><path d="M9 7V5.5A1.5 1.5 0 0 1 10.5 4h3A1.5 1.5 0 0 1 15 5.5V7M3.5 12.5h17" /></>),
  package: (<><path d="m12 3.5 8 4v9l-8 4-8-4v-9z" /><path d="m4 7.5 8 4 8-4M12 11.5v9" /></>),
  camera: (<><path d="M4 8.5A2 2 0 0 1 6 6.5h2l1.5-2h5l1.5 2h2a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z" /><circle cx="12" cy="13" r="3.5" /></>),
  rocket: (<><path d="M12 3.5c3.5 2 5 5.5 4.5 10l-2 2.5h-5l-2-2.5c-.5-4.5 1-8 4.5-10z" /><circle cx="12" cy="10" r="1.6" /><path d="M9.5 16 8 20.5l2.5-1.5M14.5 16l1.5 4.5-2.5-1.5" /></>),
  upload: (<><path d="M12 15V4.5M7.5 9 12 4.5 16.5 9" /><path d="M4.5 14.5v3a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-3" /></>),
  sparkle: (<><path d="M12 4l1.8 4.7L18.5 10.5l-4.7 1.8L12 17l-1.8-4.7L5.5 10.5l4.7-1.8z" /><path d="M18 16.5v3M16.5 18h3" /></>),
  globe: (<><circle cx="12" cy="12" r="8.5" /><path d="M3.5 12h17M12 3.5c2.5 2.5 3.5 5.5 3.5 8.5s-1 6-3.5 8.5c-2.5-2.5-3.5-5.5-3.5-8.5s1-6 3.5-8.5z" /></>),
  play: (<><circle cx="12" cy="12" r="8.5" /><path d="m10.5 8.8 5 3.2-5 3.2z" /></>),
  review: (<><path d="M3.5 12s3-6 8.5-6 8.5 6 8.5 6-3 6-8.5 6-8.5-6-8.5-6z" /><circle cx="12" cy="12" r="2.5" /></>),
  snow: (<><path d="M12 3.5v17M4.6 7.75l14.8 8.5M4.6 16.25l14.8-8.5" /><path d="m9.5 4.5 2.5 2 2.5-2M9.5 19.5l2.5-2 2.5 2" /></>),
  "bug-check": (<><rect x="4" y="4" width="16" height="16" rx="3.5" /><path d="m8.5 12 2.5 2.5 4.5-5" /></>),
  wrench: (<path d="M14.5 4.5a4.5 4.5 0 0 0-4.2 6L4.5 16.3a1.8 1.8 0 0 0 2.6 2.6l5.8-5.8a4.5 4.5 0 0 0 6-4.2l-2.6 2.6-2.4-.6-.6-2.4z" />),
  bug: (<><rect x="7.5" y="7.5" width="9" height="12" rx="4.5" /><path d="M12 7.5V19.5M9.5 7.5 8 4.5M14.5 7.5 16 4.5M7.5 12h-3M19.5 12h-3M7.5 16.5l-2.5 1.5M16.5 16.5l2.5 1.5" /></>),
};

export function TypeIcon({ icon, size = 16, className = "" }: { icon: CalendarIcon; size?: number; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" className={`shrink-0 ${className}`} aria-hidden>
      {PATHS[icon]}
    </svg>
  );
}
