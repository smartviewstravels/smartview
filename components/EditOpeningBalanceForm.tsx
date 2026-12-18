"use client";

import { useState } from "react";
import { useSubmitGuard } from "@/components/submitGuard";
import { updateOpeningBalance } from "@/app/actions/finance";
import type { OpeningBalance } from "@/lib/types";
import { OPENING_ACCOUNTS } from "@/lib/types";

/** "Edit" button + modal for one opening balance entry. */
export default function EditOpeningBalanceForm({
  opening,
}: {
  opening: OpeningBalance;
}) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const guard = useSubmitGuard();

  async function handleSubmit(formData: FormData): Promise<void> {
    if (!guard.begin()) return;
    setPending(true);
    setError(null);
    try {
      const result = await updateOpeningBalance(formData);
      if (result.ok) setOpen(false);
      else setError(result.error ?? "Could not save the opening balance.");
    } catch {
      setError("Could not save. Check the connection and try again.");
    } finally {
      guard.end();
      setPending(false);
    }
  }

  return (
    <>
      <button
        type="button"
        className="btn btn-small"
        onClick={() => setOpen(true)}
      >
        Edit
      </button>

      {open && (
        <div className="modal-overlay" role="dialog" aria-modal="true">
          <div className="modal-box">
            <div className="modal-head">
              <h2>Edit opening balance</h2>
              <button
                type="button"
                className="btn btn-small"
                onClick={() => setOpen(false)}
              >
                Close
              </button>
            </div>

            {error && <p className="error">{error}</p>}

            <form action={handleSubmit}>
              <input
                type="hidden"
                name="opening_balance_id"
                value={opening.id}
              />

              <div className="form-row">
                <div className="field">
                  <label htmlFor={`edit-opening-amount-${opening.id}`}>
                    Amount (PKR)
                  </label>
                  <input
                    id={`edit-opening-amount-${opening.id}`}
                    name="amount"
                    type="number"
                    min="1"
                    step="1"
                    required
                    defaultValue={opening.amount}
                  />
                </div>
                <div className="field">
                  <label htmlFor={`edit-opening-date-${opening.id}`}>
                    Date
                  </label>
                  <input
                    id={`edit-opening-date-${opening.id}`}
                    name="balance_date"
                    type="date"
                    required
                    defaultValue={opening.balance_date}
                  />
                </div>
              </div>

              <div className="form-row">
                <div className="field">
                  <label htmlFor={`edit-opening-account-${opening.id}`}>
                    Cash or Bank
                  </label>
                  <select
                    id={`edit-opening-account-${opening.id}`}
                    name="account"
                    required
                    defaultValue={opening.account}
                  >
                    {OPENING_ACCOUNTS.map((a) => (
                      <option key={a} value={a}>
                        {a}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor={`edit-opening-note-${opening.id}`}>
                    Note (optional)
                  </label>
                  <input
                    id={`edit-opening-note-${opening.id}`}
                    name="note"
                    type="text"
                    defaultValue={opening.note ?? ""}
                  />
                </div>
              </div>

              <button
                type="submit"
                className="btn btn-primary"
                disabled={pending}
              >
                {pending ? "Saving..." : "Save changes"}
              </button>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
