import { BatchError, checkMembership, identifier, telegramUserId } from "@/lib/actions/external";
import { withIntegration } from "@/lib/auth/external";

export async function GET(request: Request, { params }: { params: Promise<{ groupId: string }> }) {
  const response = await withIntegration(request, async app => {
    const group = identifier.safeParse((await params).groupId);
    if (!group.success) throw new BatchError(400, [{ code: "INVALID_GROUP_ID" }]);
    const ids = new URL(request.url).searchParams.getAll("telegramUserId");
    const user = telegramUserId.safeParse(ids.length === 1 ? ids[0] : undefined);
    if (!user.success) throw new BatchError(400, [{ code: "INVALID_TELEGRAM_USER_ID" }]);
    return checkMembership(app, group.data, user.data);
  });
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}
