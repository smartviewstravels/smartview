import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { loadAll } from "@/components/data";
import { computeCashSummary, computeTotals, getReminders } from "@/lib/calc";
import { formatDate, formatPKR } from "@/lib/format";
import { FINANCE_TYPE_LABELS } from "@/lib/types";
import DeleteButton from "@/components/DeleteButton";
import EditOpeningBalanceForm from "@/components/EditOpeningBalanceForm";
import OpeningBalanceForm from "@/components/OpeningBalanceForm";


export default async function DashboardPage() {
  await requireAdmin();
  const { records, payments, expenses, openingBalances, vendorPayments } =
    await loadAll();
  const totals = computeTotals(records, payments, expenses, "all", vendorPayments);
  const cash = computeCashSummary(
    payments,
    expenses,
    vendorPayments,
    openingBalances,
  );
  const reminders = getReminders(records);

  return (
    <div>
      <h1>Dashboard</h1>

      <div className="stat-grid">
        <div className="card accent-green">
          <div className="stat-label">Total Received (All Time)</div>
          <div className="stat-value">{formatPKR(totals.totalReceived)}</div>
        </div>
        <div className="card accent-amber">
          <div className="stat-label">Total Pending</div>
          <div className="stat-value">{formatPKR(totals.totalPending)}</div>
        </div>
        <div className="card accent-rose">
          <div className="stat-label">Total Expenses (All Time)</div>
          <div className="stat-value">{formatPKR(totals.totalExpenses)}</div>
        </div>
        <div className="card accent-blue">
          <div className="stat-label">Profit (All Time)</div>
          <div className="stat-value">{formatPKR(totals.profit)}</div>
          <div className="note">Received minus expenses. Pending is not counted.</div>
        </div>
        <div className="card">
          <div className="stat-label">Opening Balance</div>
          <div className="stat-value">{formatPKR(cash.openingBalance)}</div>
          <div className="note">
            Capital put in before starting. Not income, not counted in profit.
          </div>
        </div>
        <div className="card accent-green">
          <div className="stat-label">Cash Balance</div>
          <div className="stat-value">{formatPKR(cash.cashBalance)}</div>
          <div className="note">
            Opening balance + received − expenses − vendor payments.
          </div>
        </div>
      </div>

      <section className="section">
        <h2>Opening balance</h2>
        <p className="note" style={{ marginBottom: 12 }}>
          Add the money put into the business before starting entries, for
          example PKR 500,000. Daily entries then circulate from it. It stays
          out of profit, so profit shows the real earning only.
        </p>
        <div className="card">
          <OpeningBalanceForm />
          {openingBalances.length > 0 && (
            <div className="table-scroll" style={{ marginTop: 16 }}>
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Cash / Bank</th>
                    <th className="num">Amount</th>
                    <th>Note</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {openingBalances.map((o) => (
                    <tr key={o.id}>
                      <td>{formatDate(o.balance_date)}</td>
                      <td>{o.account}</td>
                      <td className="num">{formatPKR(o.amount)}</td>
                      <td>{o.note ?? "—"}</td>
                      <td>
                        <EditOpeningBalanceForm opening={o} />{" "}
                        <DeleteButton kind="opening" id={o.id} />
                      </td>
                    </tr>
                  ))}
                  <tr className="total-row">
                    <td colSpan={2}>Total opening balance</td>
                    <td className="num">{formatPKR(cash.openingBalance)}</td>
                    <td></td>
                    <td></td>
                  </tr>
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>

      <section className="section">
        <h2>Payment reminders</h2>
        {reminders.length === 0 ? (
          <p>No reminders.</p>
        ) : (
          <div>
            {reminders.map((item) => (
              <div
                className={
                  item.overdue
                    ? "list-row overdue"
                    : item.dueInDays <= 7
                      ? "list-row due-soon"
                      : "list-row"
                }
                key={item.record.id}
              >
                <Link href={`/records/${item.record.id}`}>
                  {item.customer?.name ?? "Unknown customer"}
                </Link>
                {" — "}
                {FINANCE_TYPE_LABELS[item.record.type]}
                {item.record.type === "tour" && item.record.tour_name
                  ? ` (${item.record.tour_name})`
                  : ""}
                <br />
                Pending: {formatPKR(item.pending)} — Due date:{" "}
                {formatDate(item.next_payment_date)} —{" "}
                {item.overdue ? (
                  <span className="badge badge-overdue">
                    Overdue by {-item.dueInDays} day
                    {-item.dueInDays === 1 ? "" : "s"}
                  </span>
                ) : item.dueInDays === 0 ? (
                  <span className="badge badge-due">Due today</span>
                ) : (
                  <span className="badge badge-due">
                    Due in {item.dueInDays} day
                    {item.dueInDays === 1 ? "" : "s"}
                  </span>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
