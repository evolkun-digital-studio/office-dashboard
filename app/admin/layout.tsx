import { SessionProvider } from "@/components/auth/SessionProvider";
import { AppShell } from "@/components/layout/AppShell";
import { InboxProvider } from "@/components/chat/InboxProvider";
import { MentionToast } from "@/components/chat/MentionToast";
import { requireRolePage } from "@/lib/admin/session";

export const dynamic = "force-dynamic";


export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const session = await requireRolePage("admin");
  return (
    <SessionProvider uid={session.uid} role="admin">
      <InboxProvider>
        <AppShell role="admin">{children}</AppShell>
        <MentionToast />
      </InboxProvider>
    </SessionProvider>
  );
}
