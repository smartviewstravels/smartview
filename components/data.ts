// Shared data-loading helpers for pages (server only).
// Speed (2026-12-18): each page loads ONLY the tables it shows, all in
// one parallel wave. Before, every page downloaded all six tables
// (customers, records, payments, expenses, vendors, vendor payments)
// even when it displayed none of them.
import { getStore } from "@/lib/store";
import { withTotals } from "@/lib/calc";
import type {
  Customer,
  Expense,
  FinanceRecord,
  FinanceType,
  OpeningBalance,
  Payment,
  RecordWithTotals,
  Vendor,
  VendorPayment,
} from "@/lib/types";

export interface LoadedData {
  customers: Customer[];
  records: RecordWithTotals[];
  payments: Payment[];
  expenses: Expense[];
  openingBalances: OpeningBalance[];
  vendors: Vendor[];
  vendorPayments: VendorPayment[];
}

function enrich(
  rawRecords: FinanceRecord[],
  customers: Customer[],
  payments: Payment[],
  vendors: Vendor[],
  vendorPayments: VendorPayment[],
): RecordWithTotals[] {
  const customersById = new Map(customers.map((c) => [c.id, c] as const));
  const vendorsById = new Map(vendors.map((v) => [v.id, v] as const));
  const paymentsByRecord = new Map<string, Payment[]>();
  for (const p of payments) {
    const list = paymentsByRecord.get(p.finance_record_id) ?? [];
    list.push(p);
    paymentsByRecord.set(p.finance_record_id, list);
  }
  const vendorPaymentsByRecord = new Map<string, VendorPayment[]>();
  for (const p of vendorPayments) {
    const list = vendorPaymentsByRecord.get(p.finance_record_id) ?? [];
    list.push(p);
    vendorPaymentsByRecord.set(p.finance_record_id, list);
  }
  return withTotals(
    rawRecords,
    customersById,
    paymentsByRecord,
    vendorsById,
    vendorPaymentsByRecord,
  );
}

/** Dashboard / Profit & Loss: genuinely needs everything. */
export async function loadAll(): Promise<LoadedData> {
  const store = getStore();
  const [
    customers,
    rawRecords,
    payments,
    expenses,
    openingBalances,
    vendors,
    vendorPayments,
  ] = await Promise.all([
    store.listCustomers(),
    store.listRecordsSlim(),
    store.listPayments(),
    store.listExpenses(),
    store.listOpeningBalances(),
    store.listVendors(),
    store.listVendorPayments(),
  ]);
  return {
    customers,
    records: enrich(rawRecords, customers, payments, vendors, vendorPayments),
    payments,
    expenses,
    openingBalances,
    vendors,
    vendorPayments,
  };
}

/** Ticket / Umrah / Combined / Tours list pages: no expenses table. */
export async function loadList(type: FinanceType) {
  const store = getStore();
  const [customers, rawRecords, payments, vendors, vendorPayments] =
    await Promise.all([
      store.listCustomers(),
      store.listRecords(type),
      store.listPaymentsForType(type),
      store.listVendors(),
      store.listVendorPaymentsForType(type),
    ]);
  return {
    customers,
    records: enrich(rawRecords, customers, payments, vendors, vendorPayments),
    vendors,
  };
}

/** Customers page: counts only — customers + raw records. */
export async function loadCustomersPage() {
  const store = getStore();
  const [customers, records] = await Promise.all([
    store.listCustomers(),
    store.listRecordRefs(),
  ]);
  return { customers, records };
}

/** Notifications: reminders need customer + pending only. */
export async function loadNotifications() {
  const store = getStore();
  const [customers, rawRecords, payments] = await Promise.all([
    store.listCustomers(),
    store.listRecordsSlim(),
    store.listPayments(),
  ]);
  return { records: enrich(rawRecords, customers, payments, [], []) };
}

/** Vendors list: vendors + raw records + vendor payments. */
export async function loadVendorsPage() {
  const store = getStore();
  const [vendors, records, vendorPayments] = await Promise.all([
    store.listVendors(),
    store.listRecordRefs(),
    store.listVendorPayments(),
  ]);
  return { vendors, records, vendorPayments };
}

/** One vendor: only that vendor's records and payments. */
export async function loadVendorDetail(vendorId: string) {
  const store = getStore();
  const [vendor, rawRecords, vendorPayments, customers] = await Promise.all([
    store.getVendor(vendorId),
    store.listRecords(undefined, { vendorId }),
    store.listVendorPaymentsByVendor(vendorId),
    store.listCustomers(),
  ]);
  return {
    vendor,
    records: vendor
      ? enrich(rawRecords, customers, [], [vendor], vendorPayments)
      : [],
    vendorPayments,
  };
}

/** One customer's statement: only that customer's records + payments. */
export async function loadStatement(customerId: string) {
  const store = getStore();
  const [customer, rawRecords] = await Promise.all([
    store.getCustomer(customerId),
    store.listRecords(undefined, { customerId }),
  ]);
  const payments = await store.listPaymentsForRecords(
    rawRecords.map((r) => r.id),
  );
  return {
    customer,
    records: customer
      ? enrich(rawRecords, [customer], payments, [], [])
      : [],
    payments,
  };
}

/** A record's customer, looked up from the loaded customers list. */
export function findCustomer(
  customers: Customer[],
  record: FinanceRecord,
): Customer | undefined {
  return customers.find((c) => c.id === record.customer_id);
}

export { enrich as enrichRecords };
