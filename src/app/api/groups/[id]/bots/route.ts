import { NextResponse } from "next/server";
import { z } from "zod";
import { addPaymentBot } from "@/lib/actions/bots";
import { getCurrentUser } from "@/lib/auth";
import { forbidden, unauthorized } from "@/lib/auth/guard";
import { identifier } from "@/lib/auth/payment-apps";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const me = await getCurrentUser();
  if (!me) return unauthorized();
  const body = z.object({ appId: identifier }).strict().safeParse(await request.json().catch(() => null));
  const fail = (error: string, status: number) => NextResponse.json({ success: false, error }, { status });
  if (!body.success) return fail("Choose a configured payment bot.", 400);
  try {
    const result = await addPaymentBot((await params).id, me.id, body.data.appId);
    if (result === "forbidden") return forbidden();
    if (result === "unknown") return fail("This app is no longer configured.", 404);
    if (result === "conflict") return fail("The configured bot ID conflicts with an existing account.", 409);
    return NextResponse.json({ success: true });
  } catch {
    return fail("Could not add this bot. Please try again.", 500);
  }
}
