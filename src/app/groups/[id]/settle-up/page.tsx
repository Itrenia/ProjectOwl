import { redirect } from "next/navigation";

/** Settle-up is a tab on the group page now; keep old links working. */
export default async function GroupSettleUpRedirect({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  redirect(`/groups/${id}?tab=settle`);
}
