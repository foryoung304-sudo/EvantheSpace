import { redirect } from "next/navigation";
import { listToolFavorites } from "@/features/toolbox/server/favorites-service";
import { ToolboxWorkspace } from "@/features/toolbox/toolbox-workspace";
import { getOwnerSession } from "@/server/auth/guard";
import { getDb } from "@/server/db";

export const dynamic = "force-dynamic";

export default async function ToolboxPage() {
  const session = await getOwnerSession();
  if (!session) {
    redirect("/login");
  }

  const db = await getDb();
  const favorites = await listToolFavorites(db);

  return <ToolboxWorkspace initialFavorites={favorites} timeZone={session.timeZone} />;
}
