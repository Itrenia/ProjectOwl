import { batchInput, BatchError, postBatch } from "@/lib/actions/external";
import { withIntegration } from "@/lib/auth/external";

export async function POST(request: Request) {
  return withIntegration(request, async app => {
    const parsed = batchInput.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      throw new BatchError(400, parsed.error.issues.map(issue => ({
        code: "INVALID_REQUEST", field: issue.path.join("."), message: issue.message,
      })));
    }
    return postBatch(app, parsed.data);
  });
}
