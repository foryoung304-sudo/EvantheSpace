import { asc, eq } from "drizzle-orm";
import type { AppDatabase } from "@/server/db";
import { toolFavorites } from "@/server/db/schema";
import { isValidToolKey, type ToolKey } from "../registry";

export async function listToolFavorites(db: AppDatabase): Promise<ToolKey[]> {
  const rows = await db
    .select({ toolKey: toolFavorites.toolKey })
    .from(toolFavorites)
    .orderBy(asc(toolFavorites.createdAt));
  return rows.map((r) => r.toolKey).filter(isValidToolKey);
}

export async function setToolFavorite(
  db: AppDatabase,
  toolKey: string,
  favorited: boolean,
): Promise<{ ok: true; favorites: ToolKey[] } | { ok: false; status: 400; error: string }> {
  if (!isValidToolKey(toolKey)) {
    return { ok: false, status: 400, error: "未知的工具标识" };
  }
  if (favorited) {
    await db
      .insert(toolFavorites)
      .values({ toolKey, createdAt: new Date() })
      .onConflictDoNothing();
  } else {
    await db.delete(toolFavorites).where(eq(toolFavorites.toolKey, toolKey));
  }
  const favorites = await listToolFavorites(db);
  return { ok: true, favorites };
}
