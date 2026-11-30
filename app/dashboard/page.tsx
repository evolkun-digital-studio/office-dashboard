import { Suspense } from "react";
import { EmployeeHome } from "@/components/home/EmployeeHome";

export const metadata = { title: "Home · Office" };

export default function DashboardPage() {
  return (
    <Suspense>
      <EmployeeHome />
    </Suspense>
  );
}
