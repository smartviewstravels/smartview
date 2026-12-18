import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/auth";
import { getStore } from "@/lib/store";
import { enrichRecords } from "@/components/data";
import { recordPending, sumActivePayments } from "@/lib/calc";
import { formatDate, formatPKR } from "@/lib/format";
import { FINANCE_TYPE_LABELS, DATE_TYPE_LABELS } from "@/lib/types";
import { updateDueDate } from "@/app/actions/finance";
import DeleteButton from "@/components/DeleteButton";
import EditRecordForm from "@/components/EditRecordForm";
import PaymentForm from "@/components/PaymentForm";
import VendorPaymentForm from "@/components/VendorPaymentForm";
import VoidPaymentForm from "@/components/VoidPaymentForm";


/** Plain form action wrapper: updateDueDate returns a result object, which
 *  a <form action> cannot accept directly, so discard it here. */
async function saveDueDate(formData: FormData): Promise<void> {
  "use server";
  await updateDueDate(formData);
}

export default async function RecordDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requireAdmin();
  const { id } = await params;
  const store = getStore();
  // Speed: one parallel wave. Before, this page made 4 sequential
  // calls and then downloaded all six tables via loadAll().
  const [record, customers, vendors, payments, vendorPayments] =
    await Promise.all([
      store.getRecord(id),
      store.listCustomers(),
      store.listVendors(),
      store.listPayments(id),
      store.listVendorPayments(id),
    ]);
  if (!record) notFound();

  const customer =
    customers.find((c) => c.id === record.customer_id) ?? null;
  const received = sumActivePayments(payments);
  const pending = recordPending(record, payments);
  const enriched = enrichRecords(
    [record],
    customers,
    payments,
    vendors,
    vendorPayments,
  )[0];
  const vendor = enriched?.vendor ?? null;
  const myVendorPayments = vendorPayments
    .slice()
    .sort((a, b) => (a.payment_date < b.payment_date ? 1 : -1));
  const listPath =
    record.type === "combined"
      ? "/combined"
      : record.type === "tour"
        ? "/tours"
        : record.type === "umrah"
          ? "/umrah"
          : "/tickets";

  return (
    <div>
      <p>
        <Link href={`/${record.type === "combined" ? "combined" : record.type === "tour" ? "tours" : record.type === "umrah" ? "umrah" : "tickets"}`}>
          Back to {FINANCE_TYPE_LABELS[record.type]}
        </Link>
      </p>

      <h1>
        {customer?.name ?? "Unknown customer"} — {FINANCE_TYPE_LABELS[record.type]}
      </h1>

      <div className="stat-grid">
        <div className="card">
          <div className="stat-label">Total</div>
          <div className="stat-value">{formatPKR(record.total_amount)}</div>
        </div>
        <div className="card">
          <div className="stat-label">Received</div>
          <div className="stat-value">{formatPKR(received)}</div>
        </div>
        <div className="card">
          <div className="stat-label">Pending</div>
          <div className="stat-value">{formatPKR(pending)}</div>
        </div>
      </div>

      <section className="section">
        <h2>Record details</h2>
        <div className="card">
          <p>
            <strong>Customer:</strong> {customer?.name ?? "Unknown customer"}
            {customer?.phone ? ` — ${customer.phone}` : ""}
            {customer?.cnic_passport ? ` — CNIC/Passport: ${customer.cnic_passport}` : ""}
            {customer && (
              <>
                {" — "}
                <Link href={`/customers/${customer.id}/statement`}>
                  View statement
                </Link>
              </>
            )}
          </p>
          <p>
            <strong>Service:</strong> {FINANCE_TYPE_LABELS[record.type]}
          </p>
          {record.type === "tour" && (
            <p>
              <strong>Tour / city:</strong> {record.tour_name ?? "—"}
            </p>
          )}
          {record.type === "combined" && (
            <p>
              <strong>Umrah amount:</strong> {formatPKR(record.umrah_amount ?? 0)}
              <br />
              <strong>Ticket amount:</strong> {formatPKR(record.ticket_amount ?? 0)}
              <br />
              <strong>Combined total:</strong> {formatPKR(record.total_amount)}
            </p>
          )}
          {(() => {
            const lines: Array<[string, string]> = [];
            const add = (label: string, value: string | number | null) => {
              if (value !== null && value !== "") lines.push([label, String(value)]);
            };
            const passengers = [
              record.adults != null ? `${record.adults} adult` : null,
              record.children != null ? `${record.children} child` : null,
              record.infants != null ? `${record.infants} infant` : null,
            ]
              .filter(Boolean)
              .join(", ");
            add("Passenger name", record.passenger_name);
            add("PNR No", record.pnr_no);
            add("Ticket No", record.ticket_no);
            add("Sector", record.sector);
            add("Airline", record.airline);
            add("Passengers", passengers || null);
            add("Total passengers", record.total_passengers);
            add("Country", record.country);
            add("Package duration", record.package_duration);
            add("Transport", record.transport);
            add("Makkah hotel", record.makkah_hotel);
            add("Madina hotel", record.madina_hotel);
            add(
              "Date type",
              record.date_type ? DATE_TYPE_LABELS[record.date_type] : null,
            );
            add("Travel date", record.travel_date ? formatDate(record.travel_date) : null);
            add("Flight date", record.flight_date ? formatDate(record.flight_date) : null);
            add(
              record.type === "umrah" ? "Flight return date" : "Return date",
              record.return_date ? formatDate(record.return_date) : null,
            );
            if (lines.length === 0) return null;
            return (
              <p>
                {lines.map(([label, value], i) => (
                  <span key={label}>
                    {i > 0 && <br />}
                    <strong>{label}:</strong> {value}
                  </span>
                ))}
              </p>
            );
          })()}
          <p>
            <strong>Status:</strong>{" "}
            <span
              className={
                record.status === "paid" ? "badge badge-paid" : "badge badge-open"
              }
            >
              {record.status === "paid" ? "Paid" : "Open"}
            </span>
          </p>
          <p>
            <strong>Next payment date:</strong> {formatDate(record.next_payment_date)}
          </p>

          <form action={saveDueDate} style={{ marginTop: 12 }}>
            <input type="hidden" name="finance_record_id" value={record.id} />
            <div className="field" style={{ maxWidth: 280 }}>
              <label htmlFor="next_payment_date">Change next payment date</label>
              <input
                id="next_payment_date"
                name="next_payment_date"
                type="date"
                defaultValue={record.next_payment_date ?? ""}
              />
            </div>
            <button type="submit" className="btn">
              Save due date
            </button>
            <p className="note" style={{ marginTop: 6 }}>
              Leave the date empty to clear it.
            </p>
          </form>

          <div style={{ marginTop: 16 }}>
            <EditRecordForm
              record={record}
              customers={customers}
              vendors={vendors}
            />
          </div>
        </div>
      </section>

      <section className="section">
        <h2>Add payment</h2>
        <div className="card">
          <PaymentForm recordId={record.id} pending={pending} />
        </div>
      </section>

      {vendor && (
        <section className="section">
          <h2>Vendor</h2>
          <div className="card">
            <p>
              <strong>Vendor:</strong>{" "}
              <Link href={`/vendors/${vendor.id}`}>{vendor.name}</Link>
              {vendor.company_name ? ` — ${vendor.company_name}` : ""}
              {vendor.phone ? ` — ${vendor.phone}` : ""}
            </p>
            <p>
              <strong>Vendor reference:</strong>{" "}
              {record.vendor_reference ?? "—"}
            </p>
            <p>
              <strong>Vendor cost:</strong>{" "}
              {record.vendor_cost == null
                ? "—"
                : formatPKR(record.vendor_cost)}
            </p>
            <p>
              <strong>Paid to vendor:</strong>{" "}
              {formatPKR(enriched?.vendorPaid ?? 0)}
            </p>
            <p>
              <strong>Still owed to vendor:</strong>{" "}
              {formatPKR(enriched?.vendorPending ?? 0)}
            </p>
            <p>
              <strong>Profit on this record:</strong>{" "}
              {enriched?.vendorProfit == null
                ? "—"
                : formatPKR(enriched.vendorProfit)}
            </p>
            <p className="note">
              Sale total minus vendor cost. Vendor payments count as an
              expense in Profit &amp; Loss.
            </p>
          </div>
        </section>
      )}

      {vendor && record.vendor_cost != null && (
        <section className="section">
          <h2>Pay vendor</h2>
          <div className="card">
            <VendorPaymentForm
              recordId={record.id}
              vendorId={vendor.id}
              pending={enriched?.vendorPending ?? 0}
            />
          </div>
        </section>
      )}

      {vendor && (
        <section className="section">
          <h2>Vendor payment history</h2>
          {myVendorPayments.length === 0 ? (
            <p>No vendor payments yet.</p>
          ) : (
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th className="num">Amount</th>
                    <th>Method</th>
                    <th>Reference</th>
                    <th>Note</th>
                    <th>Status</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {myVendorPayments.map((p) => (
                    <tr
                      key={p.id}
                      className={p.status === "voided" ? "voided" : undefined}
                    >
                      <td>{formatDate(p.payment_date)}</td>
                      <td className="num">{formatPKR(p.amount)}</td>
                      <td>{p.method ?? "—"}</td>
                      <td>{p.reference ?? "—"}</td>
                      <td>{p.note ?? "—"}</td>
                      <td>
                        {p.status === "voided"
                          ? `Voided${p.void_reason ? ` — ${p.void_reason}` : ""}`
                          : "Active"}
                      </td>
                      <td>
                        {p.status === "active" && (
                          <VoidPaymentForm paymentId={p.id} kind="vendor" />
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      <section className="section">
        <h2>Payment history</h2>
        {payments.length === 0 ? (
          <p>No payments yet.</p>
        ) : (
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th className="num">Amount</th>
                  <th>Method</th>
                  <th>Reference</th>
                  <th>Note</th>
                  <th>Status</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {payments.map((p) => (
                  <tr key={p.id} className={p.status === "voided" ? "voided" : undefined}>
                    <td>{formatDate(p.payment_date)}</td>
                    <td className="num">{formatPKR(p.amount)}</td>
                    <td>{p.method ?? "—"}</td>
                    <td>{p.reference ?? "—"}</td>
                    <td>{p.note ?? "—"}</td>
                    <td>
                      {p.status === "voided"
                        ? `Voided${p.void_reason ? ` — ${p.void_reason}` : ""}`
                        : "Active"}
                    </td>
                    <td>
                      {p.status === "active" && (
                        <VoidPaymentForm paymentId={p.id} />
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="section">
        <h2>Delete record</h2>
        <div className="card">
          <p>
            Deletes this record permanently. A record with received
            payments cannot be deleted — void its payments first.
          </p>
          <DeleteButton kind="record" id={record.id} returnTo={listPath} />
        </div>
      </section>
    </div>
  );
}
