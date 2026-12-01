import type { Metadata, Viewport } from "next";
import "@fontsource-variable/inter/wght.css";
import { ToastProvider } from "@/components/ui/Toast";
import { PwaProvider } from "@/components/pwa/PwaProvider";
import { MotionProvider } from "@/components/ui/MotionProvider";
import "./globals.css";

export const metadata: Metadata = {
  title: "Office",
  description: "Tasks, daily updates and presence for the office.",
  applicationName: "Office",
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "Office", statusBarStyle: "default" },
  // Next 15 emits mobile-web-app-capable; retain the explicit Apple flag too.
  other: { "apple-mobile-web-app-capable": "yes" },
  icons: {
    icon: [{ url: "/favicon.ico", sizes: "any" }, { url: "/icons/icon-192.png", type: "image/png", sizes: "192x192" }],
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  // Lets the full-screen chat use the whole display; safe-area insets are padded in CSS.
  viewportFit: "cover",
  interactiveWidget: "resizes-content",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#1E90FF" },
    { media: "(prefers-color-scheme: dark)", color: "#0B1F38" },
  ],
};

// Applies the saved/system theme before first paint to avoid a flash.
const themeScript = `(()=>{try{var t=localStorage.getItem('theme');var d=t?t==='dark':matchMedia('(prefers-color-scheme: dark)').matches;document.documentElement.classList.toggle('dark',d)}catch(e){}})()`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <link rel="preconnect" href="https://firestore.googleapis.com" />
        {process.env.NEXT_PUBLIC_SUPABASE_URL && <link rel="preconnect" href={process.env.NEXT_PUBLIC_SUPABASE_URL} crossOrigin="anonymous" />}
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>
        <MotionProvider><ToastProvider><PwaProvider>{children}</PwaProvider></ToastProvider></MotionProvider>
      </body>
    </html>
  );
}
