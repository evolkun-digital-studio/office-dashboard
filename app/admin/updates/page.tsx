import { HourlyUpdates } from "@/components/admin/HourlyUpdates";
import { UpdatesView } from "@/components/admin/UpdatesView";

export const metadata = { title: "Updates · Office" };

export default async function UpdatesPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const { tab } = await searchParams;
  return tab === "hourly" ? <HourlyUpdates /> : <UpdatesView />;
}
