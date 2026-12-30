import { NextResponse } from "next/server";
import { BatchError, type Integration } from "@/lib/actions/external";
import { authenticate } from "./payment-apps";

export async function withIntegration(request: Request, operation: (app: Integration) => Promise<unknown>) {
  const token = /^Bearer ([A-Za-z0-9_-]{32,256})$/i.exec(request.headers.get("authorization") ?? "")?.[1];
  const fail = (status: number, code: string) => NextResponse.json({ success: false, errors: [{ code }] }, { status });
  const app = token && authenticate(token);
  if (!app) return fail(401, "UNAUTHORIZED");
  try {
    const data = await operation(app);
    return NextResponse.json({ success: true, data });
  } catch (error) {
    if (error instanceof BatchError) {
      return NextResponse.json({ success: false, errors: error.errors }, { status: error.status });
    }
    // A different batch can reserve the same reference between validation and insertion.
    const cause = (error as { cause?: unknown })?.cause ?? error;
    const dbError = cause as { code?: string; constraint_name?: string; constraint?: string };
    if (dbError?.code === "23505" && (dbError.constraint_name ?? dbError.constraint) === "external_reference_per_app") {
      return fail(409, "REFERENCE_ALREADY_USED");
    }
    console.error("External payment failed", dbError?.code);
    return fail(500, "BATCH_FAILED");
  }
}
