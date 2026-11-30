import type { Metadata } from "next";
import { LogoMark } from "@/components/ui/Logo";

export const metadata: Metadata = { title: "Offline · Office" };

export default function OfflinePage() {
  return (
    <main className="offline-page flex min-h-dvh items-center justify-center bg-surface px-6 text-fg">
      <div className="w-full max-w-sm">
        <LogoMark size={48} />
        <h1 className="mt-6 text-2xl font-semibold tracking-tight">You’re offline</h1>
        <p className="mt-3 text-sm leading-6 text-muted">
          Connect to the internet to see your tasks, messages and office updates.
          Your account stays signed in on this device.
        </p>
        <a href="/" className="btn btn-primary mt-6">Try again</a>
      </div>
    </main>
  );
}
