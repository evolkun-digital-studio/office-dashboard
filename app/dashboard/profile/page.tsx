import { Suspense } from "react";
import { ProfileView } from "@/components/profile/ProfileView";

export const metadata = { title: "Profile · Office" };

export default function ProfilePage() {
  return (
    <Suspense>
      <ProfileView />
    </Suspense>
  );
}
