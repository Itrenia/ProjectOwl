"use client";

import { appFetch } from "@/lib/app-path";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { getSessionUser, type SessionUser } from "@/lib/session";
import { deriveScannedAdjustments, type Adjustments } from "@/lib/adjustments";
import type { AllocItem } from "@/lib/allocation";
import { setDraftDirty, guardedNavigate } from "@/lib/draft-guard";
import { MOCK_SCAN_ENABLED } from "@/lib/debug-config";
import { DEMO_RECEIPT } from "@/lib/test-data/demo-receipt";
import { scanReceipt } from "@/lib/scan-receipt";
import { tapError, tapMedium } from "@/lib/haptics";
import type { GroupSummary } from "@/lib/actions/groups";
import type { TransactionWithDetails } from "@/lib/actions/transactions";
import { isClosedGroup, useLoadOnEnter } from "@/lib/groups-view";
import { usePageData } from "@/lib/use-page-data";
import GroupSelect from "./ui/GroupSelect";
import { BackPill, CancelButton, MoneyCurrency } from "./ui/kit";
import { BASE_CURRENCY, CURRENCIES, formatMoney, formatRate, inOriginalCurrency, isForeign, isSupportedCurrency, isValidRate } from "@/lib/currency";
import { ChevronDown, LockIcon, SparkleIcon } from "./ui/icons";
import Calculator from "./expense/Calculator";
import DateField, { todayYmd } from "./expense/DateField";
import ShareSheet, { evenShares, sharesSplit, type ShareResult } from "./expense/ShareSheet";
import ItreAIAssign, { type ItreAIResult } from "./expense/ItreAIAssign";
import { ErrorScreen, LoadingScreen, ScanScreen } from "./expense/ItreAIScreens";
import { AmountCard, FieldLabel, PaidSplitCard } from "./expense/parts";

const round2 = (n: number) => Math.round(n * 100) / 100;

type Stage = "form" | "scan" | "loading" | "error" | "assign" | "finish";
type ScanData = typeof DEMO_RECEIPT & { currency?: string };
type RateState = { status: "idle" | "loading" | "fetched" | "failed" | "typed"; date?: string };

/** Rebuild a saved expense's item claims as per-item share lists. */
function savedAssignments(tx: TransactionWithDetails) {
  return tx.items.map((it) =>
    tx.itemAssignments.filter((a) => a.itemId === it.id).map((a) => ({ userId: a.userId, shareAmount: a.shareAmount }))
  );
}

/**
 * New Expense / Edit Expense, and the ItreAI flow that hangs off it.
 *
 * The form is one screen: amount (calculator), name, group, date, then "Paid
 * by" and "Split with" drawers. ItreAI is a detour (camera → reading → claim
 * items) that comes back to a "Finish ItreAI Expense" version of the same
 * form, with the split filled in from the claimed items.
 *
 * New expenses live permanently inside PageSlider, so the form resets itself
 * after saving rather than relying on unmount.
 */
export default function ExpenseComposer({
  editing,
  onCancelEdit,
  onSaved,
}: {
  /** An existing expense to edit. Omit for a new one. */
  editing?: TransactionWithDetails;
  onCancelEdit?: () => void;
  onSaved?: () => void;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const queryGroupId = searchParams.get("groupId") || "";
  const isEdit = !!editing;

  const [user] = useState<SessionUser | null>(getSessionUser);
  const { data: allGroups, refresh: refreshGroups } = usePageData<GroupSummary[]>(
    user && `/api/groups?userId=${user.id}`,
    "Couldn't load your groups"
  );

  // A foreign-currency expense is edited in the currency it was entered in;
  // the API converts it to the base currency again on save (#141).
  const editingIn = useMemo(() => (editing ? inOriginalCurrency(editing) : undefined), [editing]);

  const [groupId, setGroupId] = useState(editing?.groupId ?? queryGroupId);
  const [title, setTitle] = useState(editing?.title ?? "");
  const [amount, setAmount] = useState(editingIn?.totalAmount ?? 0);
  const [date, setDate] = useState(editing?.transactionDate?.slice(0, 10) ?? todayYmd());
  const [payer, setPayer] = useState<ShareResult>(() => initialPayer(editingIn));
  const [split, setSplit] = useState<ShareResult | null>(() => initialSplit(editingIn));
  // A saved itemised expense keeps its items until its split is changed by hand.
  const [keptItems, setKeptItems] = useState(() => (editingIn && editingIn.items.length > 0 ? editingIn : null));

  const [currency, setCurrency] = useState(isForeign(editing?.currency) ? editing!.currency! : BASE_CURRENCY);
  const [rateText, setRateText] = useState(editing?.exchangeRate ? formatRate(editing.exchangeRate) : "");
  // An edited expense keeps the rate it was saved with unless it's retyped.
  const [rateState, setRateState] = useState<RateState>({ status: editing?.exchangeRate ? "typed" : "idle" });
  const foreign = isForeign(currency);
  const rate = Number(rateText);

  const [stage, setStage] = useState<Stage>("form");
  const [scanned, setScanned] = useState<{ items: AllocItem[]; adjustments: Adjustments; receiptTotal?: number } | null>(null);
  const [ai, setAi] = useState<ItreAIResult | null>(null);
  const [scanError, setScanError] = useState<string | undefined>();
  const lastPhoto = useRef<File | null>(null);
  const scanRun = useRef(0);

  const [sheet, setSheet] = useState<null | "payer" | "split" | "amount">(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    if (user) setPayer((p) => (p.selected.length ? p : { mode: "simple", selected: [user.id], values: {} }));
  }, [user]);

  // Fetched as soon as the form exists, so swiping to it finds it ready, and
  // again each time the tab is opened.
  useEffect(() => refreshGroups(), [refreshGroups]);
  useLoadOnEnter("/transactions/new", refreshGroups);

  // The picked group stays listed even if a refresh finds it has closed:
  // losing it would empty the split of a half-entered expense.
  const groups = useMemo(
    () => (allGroups ?? []).filter((g) => !isClosedGroup(g) || g.id === groupId || g.id === editing?.groupId),
    [allGroups, groupId, editing?.groupId]
  );

  // ?groupId= from a group page's ADD.
  useEffect(() => {
    if (!isEdit && queryGroupId) setGroupId(queryGroupId);
  }, [queryGroupId, isEdit]);

  const group = groups.find((g) => g.id === groupId);
  const members = useMemo(() => group?.members ?? editing?.participants.map((p) => p.user) ?? [], [group, editing]);
  const realName = (id: string) => members.find((m) => m.id === id)?.name ?? (id === user?.id ? user.name : "Someone");
  const nameOf = (id: string) => (id === user?.id ? "You" : realName(id));

  // ── Resolved money ──────────────────────────────────────────────
  const shares = useMemo<Record<string, number>>(() => {
    if (ai) return ai.totals;
    if (split) {
      if (split.mode === "simple") return evenShares(split.selected, amount);
      // Shares follow the total, so changing the amount keeps the split whole.
      if (split.unit === "shares" && split.shares) return sharesSplit(split.shares, amount);
      return split.values;
    }
    if (keptItems) return Object.fromEntries(keptItems.participants.map((p) => [p.user.id, p.shareAmount]));
    // Nothing picked yet: split evenly across the whole group (#81).
    return evenShares(members.map((m) => m.id), amount);
  }, [ai, split, keptItems, amount, members]);
  const shareSum = round2(Object.values(shares).reduce((a, b) => a + b, 0));
  const payers = useMemo<Record<string, number>>(
    () => (payer.mode === "simple" ? (payer.selected[0] ? { [payer.selected[0]]: amount } : {}) : payer.values),
    [payer, amount]
  );
  const paidSum = round2(Object.values(payers).reduce((a, b) => a + b, 0));

  const hasSplit = Object.keys(shares).length > 0;
  const splitGap = hasSplit ? round2(amount - shareSum) : 0;
  const payGap = round2(amount - paidSum);
  const rateOk = !foreign || isValidRate(rate);
  const ready = !!groupId && title.trim().length > 0 && amount > 0 && hasSplit && rateOk;
  const canSave = ready && Math.abs(splitGap) < 0.01 && Math.abs(payGap) < 0.01;

  // ── Exchange rate: prefilled from the day's ECB rate, always editable ──
  useEffect(() => {
    if (!foreign || rateState.status === "typed") return;
    const manual = CURRENCIES.find((c) => c.code === currency)?.manualRate;
    if (manual) {
      setRateText("");
      setRateState({ status: "failed" });
      return;
    }
    let live = true;
    setRateState({ status: "loading" });
    appFetch(`/api/fx?from=${currency}&date=${date}`)
      .then((r) => r.json())
      .then((json) => {
        if (!live) return;
        if (json.success) {
          setRateText(formatRate(json.data.rate));
          setRateState({ status: "fetched", date: json.data.date });
        } else {
          setRateText("");
          setRateState({ status: "failed" });
        }
      })
      .catch(() => live && (setRateText(""), setRateState({ status: "failed" })));
    return () => {
      live = false;
    };
    // rateState is read, not watched: typing a rate must not refetch.
  }, [foreign, currency, date]);

  const changeCurrency = (code: string) => {
    if (code === currency) return;
    setCurrency(code);
    setRateText("");
    setRateState({ status: "idle" });
  };

  const splitLabel = !split
    ? hasSplit ? `Split evenly (${Object.keys(shares).length})` : "Split with…"
    : split.mode === "simple" ? `Split evenly (${split.selected.length})` : split.unit === "shares" ? "Split by shares" : "Custom split";
  const payerIds = Object.keys(payers);
  const primaryPayer = payerIds.reduce((a, b) => ((payers[a] ?? 0) >= (payers[b] ?? 0) ? a : b), payerIds[0] ?? "");

  // ── Draft guard (new expenses only) ─────────────────────────────
  const dirty = !isEdit && pathname === "/transactions/new" && (title.trim().length > 0 || amount > 0 || !!split || !!ai);
  useEffect(() => {
    if (isEdit) return;
    setDraftDirty(dirty);
    return () => setDraftDirty(false);
  }, [dirty, isEdit]);

  const reset = () => {
    setTitle("");
    setAmount(0);
    setDate(todayYmd());
    setSplit(null);
    setAi(null);
    setScanned(null);
    setStage("form");
    setSaveError(null);
    if (user) setPayer({ mode: "simple", selected: [user.id], values: {} });
  };

  const changeGroup = (id: string) => {
    if (id === groupId) return;
    setGroupId(id);
    // People from one group aren't in another: the split and claims go.
    setSplit(null);
    setAi(null);
    setKeptItems(null);
    if (user) setPayer({ mode: "simple", selected: [user.id], values: {} });
  };

  const cancel = () => {
    if (isEdit) return onCancelEdit?.();
    // Cancel is itself the answer to "discard this?", so no second prompt.
    setDraftDirty(false);
    reset();
    guardedNavigate(() => router.push("/"));
  };

  // ── ItreAI ──────────────────────────────────────────────────────
  const applyScan = (data: ScanData) => {
    const items: AllocItem[] = (data.menu ?? []).map((m) => ({ nm: m.nm || "Item", price: m.price || 0, cnt: m.cnt || 1 }));
    const printed = typeof data.total_price === "number" && data.total_price > 0 ? data.total_price : undefined;
    setScanned({ items, adjustments: deriveScannedAdjustments(data), receiptTotal: printed });
    if (data.merchant && !title) setTitle(data.merchant);
    const scannedCurrency = data.currency?.trim().toUpperCase();
    if (isSupportedCurrency(scannedCurrency)) changeCurrency(scannedCurrency);
    setAi(null);
    setStage("assign");
  };

  const runScan = async (file: File, forceFail = false) => {
    lastPhoto.current = file;
    const run = ++scanRun.current;
    setStage("loading");
    if (MOCK_SCAN_ENABLED) {
      // Demo / testmode: no LLM call. The design's receipt after a short read.
      setTimeout(() => {
        if (scanRun.current !== run) return;
        if (forceFail) {
          setScanError(undefined);
          setStage("error");
        } else applyScan(DEMO_RECEIPT);
      }, forceFail ? 300 : 1600);
      return;
    }
    const outcome = await scanReceipt(file);
    if (scanRun.current !== run) return; // cancelled while reading
    if (outcome.ok) applyScan(outcome.data as unknown as ScanData);
    else {
      tapError();
      setScanError(outcome.failure.message);
      setStage("error");
    }
  };

  const cancelScan = () => {
    scanRun.current++;
    setStage(ai ? "finish" : "form");
  };

  // ── Save ────────────────────────────────────────────────────────
  const save = async () => {
    if (!canSave || !user) return;
    setSaving(true);
    setSaveError(null);
    tapMedium();
    const items = ai
      ? ai.items.map((it) => ({ name: it.nm, quantity: it.cnt ?? 1, price: it.price }))
      : keptItems
        ? keptItems.items.map((it) => ({ name: it.name, quantity: it.quantity, price: it.price }))
        : undefined;
    const itemAssignments = ai ? ai.assignmentsByItem : keptItems ? savedAssignments(keptItems) : undefined;
    try {
      const res = await appFetch(isEdit ? `/api/transactions?id=${editing!.id}` : "/api/transactions", {
        method: isEdit ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title.trim(),
          totalAmount: amount,
          paidByUserId: primaryPayer,
          payers: payerIds.length > 1 ? payerIds.map((id) => ({ userId: id, amountPaid: payers[id] })) : undefined,
          groupId,
          transactionDate: date,
          participants: Object.entries(shares).map(([userId, shareAmount]) => ({
            userId,
            shareAmount,
            ...(!ai && split?.mode === "custom" && split.unit === "shares" && split.shares ? { shares: split.shares[userId] } : {}),
          })),
          items,
          itemAssignments,
          ...(foreign ? { currency, exchangeRate: rate } : {}),
        }),
      });
      const json = await res.json();
      if (!json.success) throw new Error(json.error || "Couldn't save this expense");
      if (isEdit) {
        setSaving(false);
        return onSaved?.();
      }
      // Land on the group's expense list. The group page renders outside
      // PageSlider, so this form unmounts there; until then it stays filled
      // and reads "Saving…" instead of flashing a blank form while the route
      // loads.
      setDraftDirty(false);
      router.push(`/groups/${groupId}`);
    } catch (e) {
      tapError();
      setSaveError(e instanceof Error ? e.message : "Couldn't save this expense");
      setSaving(false);
    }
  };

  if (!user) return null;

  // ── Full-screen ItreAI steps, portalled out of PageSlider's transform ──
  const overlay = (node: React.ReactNode) =>
    typeof document === "undefined" ? null : createPortal(<MoneyCurrency.Provider value={currency}>{node}</MoneyCurrency.Provider>, document.body);
  if (stage === "scan") return overlay(<ScanScreen onCancel={cancelScan} onNext={(f) => runScan(f)} sample={MOCK_SCAN_ENABLED} />);
  if (stage === "loading") {
    return overlay(
      <LoadingScreen
        onCancel={cancelScan}
        onDemoFail={MOCK_SCAN_ENABLED ? () => lastPhoto.current && runScan(lastPhoto.current, true) : undefined}
      />
    );
  }
  if (stage === "error") {
    return overlay(
      <ErrorScreen
        message={scanError}
        onRetry={() => (lastPhoto.current ? runScan(lastPhoto.current) : setStage("scan"))}
        onManual={() => setStage("form")}
        onRetake={() => setStage("scan")}
      />
    );
  }
  if (stage === "assign" && scanned) {
    return overlay(
      <ItreAIAssign
        groups={groups}
        groupId={groupId}
        onGroupChange={changeGroup}
        members={members}
        meId={user.id}
        items={ai?.items ?? scanned.items}
        initialUnitState={ai?.unitState}
        initialAdjustments={ai?.adjustments ?? scanned.adjustments}
        initialReceiptTotal={ai?.receiptTotal ?? scanned.receiptTotal}
        scanned={scanned}
        onCancel={() => setStage(ai ? "finish" : "form")}
        onDone={(r) => {
          setAi(r);
          setAmount(r.total);
          setSplit(null);
          setKeptItems(null);
          setStage("finish");
        }}
      />
    );
  }

  // ── The form ────────────────────────────────────────────────────
  const finishing = stage === "finish" && !!ai;
  const heading = isEdit ? "Edit Expense" : finishing ? "Finish ItreAI Expense" : "New Expense";
  const amountHint = finishing ? "Scanned by ItreAI" : amount > 0 ? "Tap to edit the total" : "Tap to enter the total";
  const groupName = group?.name ?? editing?.groupName ?? "";
  const gapKind = Math.abs(splitGap) >= 0.01 ? "split" : Math.abs(payGap) >= 0.01 ? "payment" : null;
  const gap = gapKind === "split" ? splitGap : payGap;
  // What still blocks Save, in the order the form asks for it.
  const missing = [
    amount > 0 ? null : "amount",
    title.trim() ? null : "name",
    groupId ? null : "group",
    hasSplit ? null : "who's splitting",
    rateOk ? null : "exchange rate",
  ].filter((m): m is string => !!m);

  const rateHint = !foreign
    ? null
    : rateState.status === "loading"
      ? "Getting today's rate…"
      : !isValidRate(rate)
        ? rateState.status === "failed" ? `No rate found. Type how many ${BASE_CURRENCY} 1 ${currency} is.` : "Required"
        : `≈ ${formatMoney(amount * rate)} ${BASE_CURRENCY}${rateState.status === "fetched" && rateState.date ? ` · ECB rate on ${rateState.date}` : ""}`;

  return (
    <MoneyCurrency.Provider value={currency}>
    <main className="ds-page min-h-full flex flex-col">
      {finishing && (
        <div className="flex items-center justify-between mt-2">
          <BackPill label="Back to ItreAI Expense" onClick={() => setStage("assign")} />
          <CancelButton onClick={cancel} />
        </div>
      )}
      <div className={`flex items-center justify-between ${finishing ? "mt-3 mb-3" : "mt-6 mb-5"}`}>
        <h1 className="ds-title">{heading}</h1>
        {!finishing && (
          <CancelButton onClick={cancel} />
        )}
      </div>

      <AmountCard amount={amount} hint={amountHint} needed={amount <= 0} onTap={finishing ? undefined : () => setSheet("amount")} />

      <div className="mt-6">
        <FieldLabel status={title.trim() ? "done" : "required"}>Expense name</FieldLabel>
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="e.g. Ramen night"
          maxLength={80}
          aria-required
          className={`ds-field ${title.trim() ? "" : "ds-needs"}`}
        />
      </div>

      <div className="grid grid-cols-2 gap-3 mt-5 relative z-10">
        <div>
          <FieldLabel status={groupId ? "done" : "required"}>Group</FieldLabel>
          <GroupSelect groups={groups} value={groupId} onChange={changeGroup} needed />
        </div>
        <div>
          <FieldLabel>Date</FieldLabel>
          <DateField value={date} onChange={setDate} />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 mt-5">
        <div>
          <FieldLabel>Currency</FieldLabel>
          {/* The native picker sits invisibly on top, so the closed field can
              show just the code and symbol while the list names each one. */}
          <label className={`ds-field relative w-full flex items-center gap-2 !pr-10 focus-within:border-[var(--ds-ink)] ${finishing ? "opacity-60" : ""}`}>
            <span className="font-bold">{currency}</span>
            <span className="min-w-0 text-[13px] text-[var(--ds-muted)] truncate">{CURRENCIES.find((c) => c.code === currency)?.name}</span>
            <select
              value={currency}
              onChange={(e) => changeCurrency(e.target.value)}
              disabled={finishing}
              aria-label="Currency"
              className="absolute inset-0 w-full h-full opacity-0 cursor-pointer disabled:cursor-not-allowed"
            >
              {CURRENCIES.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.code} · {c.name}
                </option>
              ))}
            </select>
            <ChevronDown size={18} className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-[var(--ds-muted)]" />
          </label>
        </div>
        {foreign && (
          <div>
            <FieldLabel status={isValidRate(rate) ? "done" : "required"}>{`${BASE_CURRENCY} per 1 ${currency}`}</FieldLabel>
            <input
              value={rateText}
              onChange={(e) => {
                setRateText(e.target.value.replace(/[^\d.]/g, ""));
                setRateState({ status: "typed" });
              }}
              inputMode="decimal"
              placeholder={rateState.status === "loading" ? "…" : "0.00"}
              aria-label={`Exchange rate, ${BASE_CURRENCY} per 1 ${currency}`}
              className={`ds-field w-full tabular ${isValidRate(rate) ? "" : "ds-needs"}`}
            />
          </div>
        )}
      </div>
      {rateHint && <p className="text-[11.5px] text-[var(--ds-muted)] mt-1.5 text-right" aria-live="polite">{rateHint}</p>}

      <div className="mt-6">
        <PaidSplitCard
          payerName={nameOf(primaryPayer || user.id)}
          payerAvatarName={realName(primaryPayer || user.id)}
          payerCount={payerIds.length}
          onPayer={groupId ? () => setSheet("payer") : undefined}
          splitLabel={splitLabel}
          splitByAI={!!ai || (!!keptItems && !split)}
          splitHint={ai ? "Tap to edit" : hasSplit ? "Tap to change" : undefined}
          splitWarn={gapKind === "split"}
          splitNeeded={!hasSplit}
          splitPeople={Object.keys(shares).sort((a, b) => (a === user.id ? -1 : b === user.id ? 1 : 0)).map((id) => ({ label: nameOf(id), name: realName(id) }))}
          lockedHint={groupId ? undefined : "Pick a group first to choose who paid and who's splitting"}
          onSplit={!groupId ? undefined : ai ? () => setStage("assign") : () => setSheet("split")}
        />
      </div>

      {ready && gapKind && (
        <div className="text-center mt-6">
          <p className="text-[13px] font-bold ds-neg">
            {formatMoney(gap, currency)} of the {gapKind} is {gap > 0 ? "unaccounted" : "over"}. Fix it to save.
          </p>
          <p className="text-[11.5px] text-[var(--ds-muted)] mt-1">
            Tap &quot;{gapKind === "split" ? (ai ? "Split by ItreAI" : splitLabel) : "Paid by"}&quot; to finish allocating.
          </p>
        </div>
      )}
      {saveError && <p className="text-[13px] ds-neg text-center mt-5" role="alert">{saveError}</p>}

      <div className="mt-auto pt-10">
      {missing.length > 0 && (
        <p className="text-center text-[12px] text-[var(--ds-muted)] mb-3">
          To save, add: <span className="font-bold text-[var(--ds-ink)]">{missing.join(" · ")}</span>
        </p>
      )}
      <div className="flex gap-3">
        <button type="button" onClick={save} disabled={!canSave || saving} className="ds-btn ds-btn-primary flex-1">
          {saving ? "Saving…" : "Save"}
        </button>
        {!finishing && (
          <button
            type="button"
            onClick={() => setStage("scan")}
            disabled={!groupId}
            title={groupId ? undefined : "Pick a group to scan with ItreAI"}
            className="ds-btn ds-btn-ai w-[108px] disabled:opacity-40 disabled:grayscale disabled:cursor-not-allowed"
          >
            {groupId ? <SparkleIcon size={20} /> : <LockIcon size={17} strokeWidth={2} />}
            ItreAI
          </button>
        )}
      </div>
      </div>

      <Calculator
        open={sheet === "amount"}
        value={amount}
        onClose={() => setSheet(null)}
        onDone={(v) => {
          setAmount(v);
          setSheet(null);
        }}
      />
      <ShareSheet
        open={sheet === "payer"}
        kind="payer"
        members={members}
        meId={user.id}
        total={amount}
        groupName={groupName}
        initial={{ ...payer, values: payers }}
        onClose={() => setSheet(null)}
        onDone={(r) => {
          setPayer(r);
          setSheet(null);
        }}
      />
      <ShareSheet
        open={sheet === "split"}
        kind="split"
        members={members}
        meId={user.id}
        total={amount}
        groupName={groupName}
        initial={split ?? { mode: keptItems ? "custom" : "simple", selected: keptItems ? Object.keys(shares) : members.map((m) => m.id), values: shares }}
        onClose={() => setSheet(null)}
        onDone={(r) => {
          setSplit(r);
          setKeptItems(null);
          setSheet(null);
        }}
      />
    </main>
    </MoneyCurrency.Provider>
  );
}

function initialPayer(tx?: TransactionWithDetails): ShareResult {
  if (!tx) return { mode: "simple", selected: [], values: {} };
  const list = (tx.payers ?? []).filter((p) => p.user);
  if (list.length > 1) {
    return { mode: "custom", selected: list.map((p) => p.user!.id), values: Object.fromEntries(list.map((p) => [p.user!.id, p.amountPaid])) };
  }
  return { mode: "simple", selected: [tx.paidByUserId], values: {} };
}

function initialSplit(tx?: TransactionWithDetails): ShareResult | null {
  if (!tx || tx.items.length > 0) return null;
  const ids = tx.participants.map((p) => p.user.id);
  const values = Object.fromEntries(tx.participants.map((p) => [p.user.id, p.shareAmount]));
  // Saved by shares: reopen in shares, even when the counts happen to be equal.
  if (ids.length && tx.participants.every((p) => p.shares)) {
    return { mode: "custom", selected: ids, values, unit: "shares", shares: Object.fromEntries(tx.participants.map((p) => [p.user.id, p.shares!])) };
  }
  const even = evenShares(ids, tx.totalAmount);
  const isEven = ids.every((id) => Math.abs((even[id] ?? 0) - values[id]) < 0.011);
  return { mode: isEven ? "simple" : "custom", selected: ids, values };
}
