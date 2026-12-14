import { redirect } from "next/navigation";
import { HomeWorkspace } from "@/features/home/home-workspace";
import { getOwnerSession } from "@/server/auth/guard";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const session = await getOwnerSession();
  if (!session) {
    redirect("/login");
  }
  return <HomeWorkspace initialTimeZone={session.timeZone} />;
}
