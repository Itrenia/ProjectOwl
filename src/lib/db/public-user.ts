import { users } from "./schema";

/**
 * The columns of a user any other user may see. Email, auth_id and
 * telegram_id are account identifiers, not display data: select these
 * whenever a user row is headed for someone other than its owner.
 */
export const publicUserColumns = {
  id: users.id,
  name: users.name,
  avatarUrl: users.avatarUrl,
};

export type PublicUser = { id: string; name: string; avatarUrl: string | null };
