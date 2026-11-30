import { Suspense } from "react";
import { ClientCalendar } from "@/components/calendar/ClientCalendar";

export const metadata = { title: "Calendar · Office" };

export default function Page() {
  return (
    <Suspense>
      <ClientCalendar />
    </Suspense>
  );
}
