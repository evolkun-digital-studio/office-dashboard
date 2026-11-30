import { Suspense } from "react";
import { ClientHome } from "@/components/home/ClientHome";

export const metadata = { title: "Home · Office" };

export default function ClientHomePage() {
  return (
    <Suspense>
      <ClientHome />
    </Suspense>
  );
}
