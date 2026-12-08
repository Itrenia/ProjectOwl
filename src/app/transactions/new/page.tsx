"use client";

import { Suspense } from "react";
import ExpenseComposer from "@/components/ExpenseComposer";

/**
 * Add an expense — a single compose screen, replacing the four-step wizard.
 * Payments aren't created here; settle-up is the only door into that flow.
 */
export default function NewTransactionPage() {
  // The composer reads ?groupId= (useSearchParams), which needs a boundary.
  return (
    <Suspense fallback={null}>
      <ExpenseComposer />
    </Suspense>
  );
}
