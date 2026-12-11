import { getDb } from "@/lib/db";
import { authMode } from "./mode";
import { canAddToGroup } from "./user-directory";

export function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((v) => typeof v === "string" && v.length > 0);
}

/**
 * Route-level wrapper around canAddToGroup. Mock mode is local dev only: its
 * user picker lists every seeded user and identity is a plain cookie, so the
 * connection rule would only get in the way of testing there.
 */
export async function mayAddMembers(actorId: string, userIds: string[]): Promise<boolean> {
  if (authMode() === "mock") return true;
  return canAddToGroup(getDb(), actorId, userIds);
}
