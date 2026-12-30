import { BatchError, identifier, reverseBatch } from "@/lib/actions/external";
import { withIntegration } from "@/lib/auth/external";

export async function POST(request: Request, { params }: { params: Promise<{ batchId: string }> }) {
  return withIntegration(request, async app => {
    const parsed = identifier.safeParse((await params).batchId);
    if (!parsed.success) throw new BatchError(400, [{ code: "INVALID_BATCH_ID" }]);
    return reverseBatch(app, parsed.data);
  });
}
