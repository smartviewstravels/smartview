"use client";

import { useActionState, useState } from "react";
import { addOpeningBalance } from "@/app/actions/finance";
import { todayPKT } from "@/lib/format";
import { OPENING_ACCOUNTS } from "@/lib/types";
import { useSubmitGuard } from "@/components/submitGuard";

type FormState = { ok: boolean; error?: string };

/**
 * "Add opening balance" button + form. Opening balance is the capital
 * put into the business before starting entries — starting cash, not
 * income, so it never counts in profit.
 */
export default function OpeningBalanceForm() {
  const [open, setOpen] = useState(false);
  const guard = useSubmitGuard();
  const [state, formAction, pending] = useActionState<FormState, FormData>(
    async (prev, formData) => {
      if (!guard.begin()) return prev;
      try {
        const result = await addOpeningBalance(formData);
        if (result.ok) {
          guard.renewKey();
          setOpen(false);
        }
        return result;
      } finally {
        guard.end();
      }
    },
    { ok: false },
  );

  if (!open) {
    return (
      <div>
        {state.ok && <p className="success">Opening balance saved.</p>}
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => setOpen(true)}
        >
          Add opening balance
        </button>
      </div>
    );
  }

  return (
    <form action={formAction}>
      <input type="hidden" name="client_key" value={guard.clientKey} />
      {state.error && <p className="error">{state.error}</p>}
      <div className="form-row">
        <div className="field">
          <label htmlFor="opening-amount">Amount (PKR)</label>
          <input
            id="opening-amount"
            name="amount"
            type="number"
            min="1"
            step="1"
            required
            placeholder="e.g. 500000"
          />
        </div>
        <div className="field">
          <label htmlFor="opening-date">Date</label>
          <input
            id="opening-date"
            name="balance_date"
            type="date"
            defaultValue={todayPKT()}
            required
          />
        </div>
      </div>
      <div className="form-row">
        <div className="field">
          <label htmlFor="opening-account">Cash or Bank</label>
          <select id="opening-account" name="account" defaultValue="Cash">
            {OPENING_ACCOUNTS.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="opening-note">Note (optional)</label>
          <input
            id="opening-note"
            name="note"
            type="text"
            placeholder="e.g. Capital put in before starting"
          />
        </div>
      </div>
      <p className="note">
        This is starting cash. It is not income and will not count in profit.
      </p>
      <button type="submit" className="btn btn-primary" disabled={pending}>
        {pending ? "Saving..." : "Save opening balance"}
      </button>{" "}
      <button
        type="button"
        className="btn"
        onClick={() => setOpen(false)}
        disabled={pending}
      >
        Cancel
      </button>
    </form>
  );
}
