import { SessionProvider } from "@/components/auth/SessionProvider";
import { AppShell } from "@/components/layout/AppShell";
import { InboxProvider } from "@/components/chat/InboxProvider";
import { MentionToast } from "@/components/chat/MentionToast";
import { CallPopup } from "@/components/employee/CallPopup";
import { UpdateRequestPopup } from "@/components/employee/UpdateRequestPopup";
import { requireRolePage } from "@/lib/admin/session";

export const dynamic = "force-dynamic";


export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const session = await requireRolePage("employee");
  return (
    <SessionProvider uid={session.uid} role="employee">
      <CallPopup />
      <UpdateRequestPopup />
      <InboxProvider>
        <AppShell role="employee">{children}</AppShell>
        <MentionToast />
      </InboxProvider>
    </SessionProvider>
  );
}
