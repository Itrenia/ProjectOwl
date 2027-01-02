/**
 * Multi-currency (#141).
 *
 * Every group's balances, settle-up plan and payments are in one home
 * currency, `BASE_CURRENCY`. An expense can be entered in another currency:
 * the composer works in that currency end to end (amount, splits, ItreAI
 * items), and the API converts the payers and shares to the base currency at
 * the transaction's stored rate before writing them. So `share_amount` and
 * `amount_paid`, the only columns balances read, are always base currency,
 * and the balance math never sees a foreign amount.
 *
 * The original figures are kept beside the converted ones
 * (`transactions.original_amount`, `participants.original_share_amount`,
 * `transaction_payers.original_amount_paid`) so the expense shows and edits in
 * the currency it was entered in. Items and item assignments are descriptive
 * and stay in the original currency, as printed on the receipt.
 */

export const BASE_CURRENCY = "SGD";

export interface CurrencyInfo {
  code: string;
  name: string;
  /** True when the free rate source (ECB via Frankfurter) has no rate, so the
   *  rate has to be typed in. */
  manualRate?: boolean;
}

/** Currencies the picker offers. All have at most 2 minor digits, which keeps
 *  the API's whole-cent rule valid for the entered amounts. */
export const CURRENCIES: CurrencyInfo[] = [
  { code: "SGD", name: "Singapore Dollar" },
  { code: "MYR", name: "Malaysian Ringgit" },
  { code: "IDR", name: "Indonesian Rupiah" },
  { code: "THB", name: "Thai Baht" },
  { code: "VND", name: "Vietnamese Dong", manualRate: true },
  { code: "PHP", name: "Philippine Peso" },
  { code: "JPY", name: "Japanese Yen" },
  { code: "KRW", name: "South Korean Won" },
  { code: "CNY", name: "Chinese Yuan" },
  { code: "HKD", name: "Hong Kong Dollar" },
  { code: "TWD", name: "New Taiwan Dollar", manualRate: true },
  { code: "INR", name: "Indian Rupee" },
  { code: "AUD", name: "Australian Dollar" },
  { code: "NZD", name: "New Zealand Dollar" },
  { code: "USD", name: "US Dollar" },
  { code: "EUR", name: "Euro" },
  { code: "GBP", name: "British Pound" },
  { code: "CHF", name: "Swiss Franc" },
  { code: "CAD", name: "Canadian Dollar" },
];

const CODES = new Set(CURRENCIES.map((c) => c.code));

export function isSupportedCurrency(code: unknown): code is string {
  return typeof code === "string" && CODES.has(code);
}

/** True when `code` is a foreign currency (not the base). Null/undefined = base. */
export function isForeign(code: string | null | undefined): code is string {
  return !!code && code !== BASE_CURRENCY;
}

const formatters = new Map<string, Intl.NumberFormat>();
function formatterFor(currency: string): Intl.NumberFormat {
  let f = formatters.get(currency);
  if (!f) {
    // en-SG writes SGD as a bare "$" (matching the app before #141) and
    // every other currency with its own prefix: US$, JP¥, MYR, €.
    const digits = new Intl.NumberFormat("en-SG", { style: "currency", currency }).resolvedOptions().minimumFractionDigits ?? 2;
    f = new Intl.NumberFormat("en-SG", { style: "currency", currency, minimumFractionDigits: digits, maximumFractionDigits: 2 });
    formatters.set(currency, f);
  }
  return f;
}

/** "$1,234.50", "JP¥1,200", "MYR 12.30". Always positive, like `usd()`. */
export function formatMoney(n: number, currency: string = BASE_CURRENCY): string {
  return formatterFor(currency).format(Math.abs(n));
}

/** Short symbol for an input prefix: "$", "JP¥", "MYR". */
export function currencySymbol(currency: string = BASE_CURRENCY): string {
  return formatterFor(currency).formatToParts(0).find((p) => p.type === "currency")?.value ?? currency;
}

/** A rate is base-currency units per 1 unit of the foreign currency. */
export function isValidRate(rate: unknown): rate is number {
  return typeof rate === "number" && Number.isFinite(rate) && rate > 0 && rate < 1_000_000;
}

const toCents = (n: number) => Math.round(n * 100);

/**
 * Split `totalCents` across `weights` in proportion, in whole cents, so the
 * parts add up exactly (largest remainder; ties go to the earliest row).
 */
export function apportionCents(totalCents: number, weights: number[]): number[] {
  const sum = weights.reduce((a, b) => a + b, 0);
  if (weights.length === 0) return [];
  if (sum <= 0) {
    // Nothing to weigh by: everything on the first row keeps the sum exact.
    return weights.map((_, i) => (i === 0 ? totalCents : 0));
  }
  const exact = weights.map((w) => (totalCents * w) / sum);
  const floors = exact.map(Math.floor);
  let left = totalCents - floors.reduce((a, b) => a + b, 0);
  const order = exact
    .map((x, i) => ({ i, frac: x - floors[i] }))
    .sort((a, b) => b.frac - a.frac || a.i - b.i);
  for (const { i } of order) {
    if (left <= 0) break;
    floors[i] += 1;
    left -= 1;
  }
  return floors;
}

export interface ConvertibleInput {
  totalAmount: number;
  paidByUserId: string;
  payers?: { userId: string; amountPaid: number }[];
  participants: { userId: string; shareAmount: number; shares?: number }[];
}

export interface ConvertedRows {
  totalAmount: number;
  originalAmount: number;
  payers: { userId: string; amountPaid: number; originalAmountPaid: number }[];
  participants: { userId: string; shareAmount: number; shares?: number; originalShareAmount: number }[];
}

/**
 * Convert an expense entered in a foreign currency to the base currency.
 *
 * The base total is the original total × rate, rounded to the cent. Shares
 * and payers are each apportioned from that same base total in proportion to
 * their original amounts, so sum(paid) = sum(owed) = total exactly in cents:
 * converting each row on its own would let rounding leave a cent that never
 * settles (see the 2026-08-12 Devlog entry on unsettleable cents).
 *
 * A missing `payers` list means the primary payer covered everything, as it
 * does for base-currency expenses.
 */
export function convertToBase(input: ConvertibleInput, rate: number): ConvertedRows {
  const totalCents = toCents(input.totalAmount * rate);
  const payersIn = input.payers && input.payers.length > 0
    ? input.payers
    : [{ userId: input.paidByUserId, amountPaid: input.totalAmount }];
  const payerCents = apportionCents(totalCents, payersIn.map((p) => p.amountPaid));
  const shareCents = apportionCents(totalCents, input.participants.map((p) => p.shareAmount));
  return {
    totalAmount: totalCents / 100,
    originalAmount: input.totalAmount,
    payers: payersIn.map((p, i) => ({ userId: p.userId, amountPaid: payerCents[i] / 100, originalAmountPaid: p.amountPaid })),
    participants: input.participants.map((p, i) => ({ ...p, shareAmount: shareCents[i] / 100, originalShareAmount: p.shareAmount })),
  };
}

/** What `prepareCurrency` needs of a create/edit body. Structural, so this
 *  module doesn't import the server actions. */
export interface CurrencyBody extends ConvertibleInput {
  type?: "expense" | "payment";
  currency?: string;
  exchangeRate?: number;
  originalAmount?: number;
  payers?: { userId: string; amountPaid: number; originalAmountPaid?: number }[];
  participants: { userId: string; shareAmount: number; shares?: number; originalShareAmount?: number }[];
}

/**
 * The API's currency step, run after the body has passed validation in the
 * currency it was entered in. A base-currency body comes back with every
 * original-amount field stripped (they are always derived, never trusted
 * from the client). A foreign one is checked and converted with
 * `convertToBase`, so the actions only ever store base-currency shares and
 * payers.
 */
export function prepareCurrency<T extends CurrencyBody>(
  body: T
): { ok: true; body: T } | { ok: false; error: string; payment?: boolean } {
  const plain: T = {
    ...body,
    currency: undefined,
    exchangeRate: undefined,
    originalAmount: undefined,
    payers: body.payers?.map(({ userId, amountPaid }) => ({ userId, amountPaid })),
    participants: body.participants.map(({ userId, shareAmount, shares }) => ({ userId, shareAmount, ...(shares != null ? { shares } : {}) })),
  };
  if (body.currency == null || body.currency === BASE_CURRENCY) return { ok: true, body: plain };

  if (!isSupportedCurrency(body.currency)) return { ok: false, error: "That currency isn't supported." };
  if (body.type === "payment") return { ok: false, error: `Payments are recorded in ${BASE_CURRENCY}.`, payment: true };
  if (!isValidRate(body.exchangeRate)) return { ok: false, error: "Enter the exchange rate for this currency." };

  const converted = convertToBase(plain, body.exchangeRate);
  if (converted.totalAmount < 0.01) return { ok: false, error: `This comes to less than 0.01 ${BASE_CURRENCY}.` };
  return { ok: true, body: { ...plain, ...converted, currency: body.currency, exchangeRate: body.exchangeRate } };
}

/** The fields an expense carries about its currency, as stored. */
export interface CurrencyFields {
  currency: string | null;
  originalAmount: number | null;
  exchangeRate: number | null;
  totalAmount: number;
  participants: { shareAmount: number; originalShareAmount?: number | null }[];
  payers: { amountPaid: number; originalAmountPaid?: number | null }[];
}

/**
 * The same expense with its amounts back in the currency it was entered in,
 * for the view page and the editor. Base-currency expenses come back as is.
 */
export function inOriginalCurrency<T extends CurrencyFields>(tx: T): T {
  if (!isForeign(tx.currency) || tx.originalAmount == null) return tx;
  return {
    ...tx,
    totalAmount: tx.originalAmount,
    participants: tx.participants.map((p) => ({ ...p, shareAmount: p.originalShareAmount ?? p.shareAmount })),
    payers: tx.payers.map((p) => ({ ...p, amountPaid: p.originalAmountPaid ?? p.amountPaid })),
  };
}

/** "1 JPY = 0.0081 SGD" */
export function describeRate(currency: string, rate: number): string {
  return `1 ${currency} = ${formatRate(rate)} ${BASE_CURRENCY}`;
}

/** Enough significant digits to be useful for both 0.000085 (IDR) and 3.4 (GBP). */
export function formatRate(rate: number): string {
  return Number(rate.toPrecision(rate >= 1 ? 5 : 4)).toString();
}
