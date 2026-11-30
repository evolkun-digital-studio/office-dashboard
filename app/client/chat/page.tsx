import { Suspense } from "react";
import { ClientPortal } from "@/components/client/ClientPortal";

export const metadata = { title: "Chat · Office" };

export default function ClientChat() {
  return (
    <Suspense>
      <ClientPortal />
    </Suspense>
  );
}
