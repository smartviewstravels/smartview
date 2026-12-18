"use client";

import { useActionState } from "react";
import { addExpense } from "@/app/actions/finance";
import { todayPKT } from "@/lib/format";
import { EXPENSE_CATEGORIES } from "@/lib/types";
import { useSubmitGuard } from "@/components/submitGuard";

type FormState = { ok: boolean; error?: string };

export default function ExpenseForm() {
  const guard = useSubmitGuard();
  const [state, formAction, pending] = useActionState<FormState, FormData>(
    async (prev, formData) => {
      if (!guard.begin()) return prev;
      try {
        const result = await addExpense(formData);
        if (result.ok) guard.renewKey();
        return result;
      } finally {
        guard.end();
      }
    },
    { ok: false },
  );

  return (
    <form action={formAction}>
      <input type="hidden" name="client_key" value={guard.clientKey} />
      {state.error && <p className="error">{state.error}</p>}
      {state.ok && <p className="success">Expense saved.</p>}
      <div className="form-row">
        <div className="field">
          <label htmlFor="name">Expense name</label>
          <input id="name" name="name" type="text" required placeholder="e.g. Office rent" />
        </div>
        <div className="field">
          <label htmlFor="amount">Amount (PKR)</label>
          <input id="amount" name="amount" type="number" min="1" step="1" required placeholder="0" />
        </div>
      </div>
      <div className="form-row">
        <div className="field">
          <label htmlFor="expense_date">Date</label>
          <input id="expense_date" name="expense_date" type="date" defaultValue={todayPKT()} required />
        </div>
        <div className="field">
          <label htmlFor="category">Category</label>
          <select id="category" name="category" defaultValue="Office">
            {EXPENSE_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="field">
        <label htmlFor="description">Description (optional)</label>
        <input id="description" name="description" type="text" />
      </div>
      <button type="submit" className="btn btn-primary" disabled={pending}>
        {pending ? "Saving..." : "Add expense"}
      </button>
    </form>
  );
}
