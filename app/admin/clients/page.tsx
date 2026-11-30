import { Suspense } from "react";
import { ClientsView } from "@/components/admin/ClientsView";

export const metadata = { title: "Clients · Office" };

export default function ClientsPage() {
  return (
    <Suspense>
      <ClientsView />
    </Suspense>
  );
}
