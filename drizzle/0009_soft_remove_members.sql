ALTER TABLE group_members ADD COLUMN removed_at text;
--> statement-breakpoint
-- Old concurrent joins could create duplicate edges. Keep the original membership.
DELETE FROM group_members newer USING group_members older
WHERE newer.group_id = older.group_id AND newer.user_id = older.user_id
  AND (newer.created_at, newer.id) > (older.created_at, older.id);
--> statement-breakpoint
CREATE UNIQUE INDEX group_members_group_user_unique ON group_members (group_id,user_id);
--> statement-breakpoint
-- The other RLS policies read group_members. Avoid a recursive policy on
-- that table and only expose rosters to active members. Writes go via Owl.
CREATE FUNCTION public.owl_active_member(target_group text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.group_members m JOIN public.users u ON u.id = m.user_id
    WHERE m.group_id = target_group AND m.removed_at IS NULL AND u.auth_id = auth.uid()
  )
$$;
--> statement-breakpoint
ALTER POLICY group_members_select ON group_members USING (public.owl_active_member(group_id));
--> statement-breakpoint
DROP POLICY group_members_delete ON group_members;
--> statement-breakpoint
DROP POLICY group_members_insert ON group_members;
