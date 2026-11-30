import { Suspense } from "react";
import { CalendarPage } from "@/components/calendar/CalendarPage";

export const metadata = { title: "Calendar · Office" };

export default function Page() {
  return (
    <Suspense>
      <CalendarPage />
    </Suspense>
  );
}
