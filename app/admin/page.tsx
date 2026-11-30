import { Suspense } from "react";
import { AdminHome } from "@/components/home/AdminHome";

export const metadata = { title: "Home · Office" };

export default function AdminHomePage() {
  return (
    <Suspense>
      <AdminHome />
    </Suspense>
  );
}
