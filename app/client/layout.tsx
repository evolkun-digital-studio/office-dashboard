import { SessionProvider } from "@/components/auth/SessionProvider";
import { InboxProvider } from "@/components/chat/InboxProvider";
import { MentionToast } from "@/components/chat/MentionToast";
import { AppShell } from "@/components/layout/AppShell";
import { requireRolePage } from "@/lib/admin/session";

export const dynamic = "force-dynamic";


export default async function ClientLayout({ children }: { children: React.ReactNode }) {
  const session = await requireRolePage("client");
  return (
    <SessionProvider uid={session.uid} role="client">
      <InboxProvider>
        <AppShell role="client">{children}</AppShell>
        <MentionToast />
      </InboxProvider>
    </SessionProvider>
  );
}
