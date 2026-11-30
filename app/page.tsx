import { redirect } from "next/navigation";

// Middleware routes "/" to the right home; this is a fallback.
export default function Home() {
  redirect("/login");
}
