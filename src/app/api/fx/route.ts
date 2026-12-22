import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { unauthorized } from "@/lib/auth/guard";
import { CODES, apiError, type ApiErrorResponse } from "@/lib/constants";
import { BASE_CURRENCY, CURRENCIES, isForeign, isSupportedCurrency, isValidRate } from "@/lib/currency";

export const maxDuration = 10;

/** Free, keyless ECB reference rates (one per working day, ~30 currencies). */
const FX_SOURCE = "https://api.frankfurter.dev/v1";
const DEMO_RATES: Record<string, number> = { JPY: 0.0087, MYR: 0.3, USD: 1.35, EUR: 1.45, THB: 0.039 };

/**
 * GET /api/fx?from=JPY&date=YYYY-MM-DD
 * The rate to convert `from` into the base currency on (or just before)
 * `date`, as `{ rate, date }`. The composer prefills its rate field with it;
 * the rate is always editable, so a failure here only means typing it in.
 */
export async function GET(request: NextRequest) {
  const me = await getCurrentUser();
  if (!me) return unauthorized();

  const { searchParams } = new URL(request.url);
  const from = searchParams.get("from");
  if (!isSupportedCurrency(from) || !isForeign(from)) {
    return NextResponse.json<ApiErrorResponse>(apiError("Unsupported currency", CODES.INVALID_AMOUNT), { status: 400 });
  }
  if (CURRENCIES.find((c) => c.code === from)?.manualRate) {
    return NextResponse.json<ApiErrorResponse>(apiError("No published rate for this currency", CODES.NOT_FOUND), { status: 404 });
  }

  // ECB has no future rates: clamp to today. Anything malformed means "latest".
  const today = new Date().toISOString().slice(0, 10);
  const asked = searchParams.get("date") ?? "";
  const date = /^\d{4}-\d{2}-\d{2}$/.test(asked) && asked <= today ? asked : "latest";

  if (process.env.OWL_DEMO === "1") {
    const rate = DEMO_RATES[from] ?? 1;
    return NextResponse.json({ success: true, data: { rate, date: date === "latest" ? today : date } });
  }

  try {
    const res = await fetch(`${FX_SOURCE}/${date}?from=${from}&to=${BASE_CURRENCY}`, {
      signal: AbortSignal.timeout(5000),
      next: { revalidate: 6 * 60 * 60 },
    });
    if (!res.ok) throw new Error(`rate source ${res.status}`);
    const json = (await res.json()) as { date?: string; rates?: Record<string, number> };
    const rate = json.rates?.[BASE_CURRENCY];
    if (!isValidRate(rate)) throw new Error("rate missing");
    return NextResponse.json({ success: true, data: { rate, date: json.date ?? date } });
  } catch (err) {
    console.error("GET /api/fx error:", err);
    return NextResponse.json<ApiErrorResponse>(
      apiError("Couldn't fetch a rate right now. Type it in instead.", CODES.INTERNAL_ERROR),
      { status: 502 }
    );
  }
}
