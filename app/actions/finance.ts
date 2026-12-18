'use server';

// Server actions for Smart View Travel.
// Every action: requireAdmin() first, validate inputs, return
// { ok, error? } (never throw user-facing errors), revalidatePath the
// affected pages. Overpayment blocking lives in the store — its error
// message is surfaced unchanged.

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getStore } from "@/lib/store";
import { requireAdmin } from "@/lib/auth";
import { todayPKT } from "@/lib/format";
import {
  DATE_TYPES,
  EXPENSE_CATEGORIES,
  FINANCE_TYPES,
  OPENING_ACCOUNTS,
  PAYMENT_METHODS,
  type DateType,
  type ExpenseCategory,
  type FinanceType,
  type OpeningAccount,
  type PaymentMethod,
} from "@/lib/types";

export interface ActionResult {
  ok: boolean;
  error?: string;
  /** Id of the created record/customer/payment, when one was created. */
  id?: string;
}

function fail(error: string): ActionResult {
  return { ok: false, error };
}

function str(formData: FormData, key: string): string {
  const v = formData.get(key);
  return typeof v === "string" ? v.trim() : "";
}

function num(formData: FormData, key: string): number {
  return Number(str(formData, key));
}

function isDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(value + "T12:00:00");
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

function errorMessage(err: unknown): string {
  const msg = err instanceof Error ? err.message : "Something went wrong.";
  // Foreign-key rejection (speed: saves no longer pre-check that the
  // chosen customer/vendor still exists — the database enforces it in
  // the same insert, saving a whole roundtrip wave per save).
  if (/foreign key|violates foreign/i.test(msg)) {
    if (/vendor/i.test(msg)) return "Selected vendor not found.";
    if (/customer/i.test(msg)) return "Selected customer not found.";
    return "That record no longer exists. Refresh and try again.";
  }
  return msg;
}

/** Revalidate every module list (used when the record type is not
 *  read back just for revalidation — revalidatePath only marks pages
 *  stale, it does not fetch them). */
function revalidateAllLists(recordId?: string): void {
  revalidatePath("/");
  revalidatePath("/tickets");
  revalidatePath("/umrah");
  revalidatePath("/combined");
  revalidatePath("/tours");
  revalidatePath("/profit-loss");
  revalidatePath("/customers");
  if (recordId) revalidatePath(`/records/${recordId}`);
}

/**
 * Duplicate guard (2026-12-18): every add form sends a client_key that
 * identifies ONE intended entry. Submits carrying the same key — rapid
 * clicks on a slow connection, Enter pressed twice, a retried request —
 * share a single execution here, and the store/database unique index on
 * client_key is the final backstop. A failed attempt frees the key so
 * the user can correct the form and save again.
 */
const inFlightCreates = new Map<string, Promise<ActionResult>>();

function clientKey(formData: FormData): string | null {
  const key = str(formData, "client_key");
  return /^[A-Za-z0-9:_-]{8,128}$/.test(key) ? key : null;
}

async function runCreateOnce(
  action: string,
  formData: FormData,
  run: () => Promise<ActionResult>,
): Promise<ActionResult> {
  const key = clientKey(formData);
  if (!key) return run();
  const mapKey = `${action}:${key}`;
  const existing = inFlightCreates.get(mapKey);
  if (existing) return existing;
  const promise = run();
  inFlightCreates.set(mapKey, promise);
  try {
    const result = await promise;
    if (!result.ok) inFlightCreates.delete(mapKey);
    return result;
  } catch (err) {
    inFlightCreates.delete(mapKey);
    throw err;
  }
}

/** Optional text field: trimmed value or null. */
function optText(formData: FormData, key: string): string | null {
  return str(formData, key) || null;
}

/** Optional whole-number count (passengers). Empty = null. */
function optCount(
  formData: FormData,
  key: string,
  label: string,
): { value: number | null; error?: string } {
  const raw = str(formData, key);
  if (!raw) return { value: null };
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 0) {
    return { value: null, error: `${label} must be a whole number, zero or more.` };
  }
  return { value: n };
}

/** Optional YYYY-MM-DD date field. Empty = null. */
function optDate(
  formData: FormData,
  key: string,
  label: string,
): { value: string | null; error?: string } {
  const raw = str(formData, key);
  if (!raw) return { value: null };
  if (!isDate(raw)) return { value: null, error: `${label} must be a valid date.` };
  return { value: raw };
}

/** Booking-detail fields, typed to match the store inputs. */
interface RecordDetails {
  passenger_name?: string | null;
  pnr_no?: string | null;
  ticket_no?: string | null;
  sector?: string | null;
  airline?: string | null;
  adults?: number | null;
  children?: number | null;
  infants?: number | null;
  total_passengers?: number | null;
  package_duration?: string | null;
  transport?: string | null;
  makkah_hotel?: string | null;
  madina_hotel?: string | null;
  travel_date?: string | null;
  flight_date?: string | null;
  return_date?: string | null;
  date_type?: DateType | null;
  country?: string | null;
}

/**
 * Booking-detail fields for one record type (all optional). Each form
 * sends only its type's fields; anything invalid fails with a plain
 * message before anything is saved.
 */
function parseRecordDetails(
  formData: FormData,
  type: FinanceType,
): { details?: RecordDetails; error?: string } {
  const details: RecordDetails = {};

  const counts: Array<["adults" | "children" | "infants", string]> = [
    ["adults", "Adults"],
    ["children", "Children"],
    ["infants", "Infants"],
  ];
  const dates: Array<
    ["travel_date" | "flight_date" | "return_date", string]
  > = [
    ["travel_date", "Travel date"],
    ["flight_date", "Flight date"],
    ["return_date", "Return date"],
  ];

  if (type === "ticket" || type === "combined") {
    details.pnr_no = optText(formData, "pnr_no");
    details.sector = optText(formData, "sector");
    details.airline = optText(formData, "airline");
  }
  if (type === "ticket") {
    details.ticket_no = optText(formData, "ticket_no");
  }
  if (type === "combined") {
    details.passenger_name = optText(formData, "passenger_name");
  }
  if (type === "umrah" || type === "combined" || type === "tour") {
    for (const [key, label] of counts) {
      const parsed = optCount(formData, key, label);
      if (parsed.error) return { error: parsed.error };
      details[key] = parsed.value;
    }
  }
  if (type === "umrah" || type === "combined") {
    details.package_duration = optText(formData, "package_duration");
    details.makkah_hotel = optText(formData, "makkah_hotel");
    details.madina_hotel = optText(formData, "madina_hotel");
    const dateType = str(formData, "date_type");
    if (dateType && !DATE_TYPES.includes(dateType as DateType)) {
      return { error: "Please choose a valid date type." };
    }
    details.date_type = dateType ? (dateType as DateType) : null;
    for (const [key, label] of dates) {
      if (type === "combined" && key === "flight_date") continue;
      const parsed = optDate(formData, key, label);
      if (parsed.error) return { error: parsed.error };
      details[key] = parsed.value;
    }
  }
  if (type === "umrah") {
    details.transport = optText(formData, "transport");
  }
  if (type === "tour") {
    details.country = optText(formData, "country");
    const total = optCount(formData, "total_passengers", "Total passengers");
    if (total.error) return { error: total.error };
    details.total_passengers = total.value;
  }
  return { details };
}

/** Revalidate every page that shows this record type. */
function revalidateRecordPages(type: FinanceType, recordId?: string): void {
  const listPath =
    type === "ticket"
      ? "/tickets"
      : type === "umrah"
        ? "/umrah"
        : type === "combined"
          ? "/combined"
          : "/tours";
  revalidatePath("/");
  revalidatePath(listPath);
  revalidatePath("/profit-loss");
  revalidatePath("/customers");
  if (recordId) revalidatePath(`/records/${recordId}`);
}

// ---------------------------------------------------------------------------
// Customers
// ---------------------------------------------------------------------------

async function createCustomerInner(
  formData: FormData,
): Promise<ActionResult> {
  await requireAdmin();
  const name = str(formData, "name");
  if (!name) return fail("Customer name is required.");
  try {
    const customer = await getStore().createCustomer({
      name,
      phone: str(formData, "phone") || null,
      cnic_passport: str(formData, "cnic_passport") || null,
      client_key: clientKey(formData),
    });
    revalidatePath("/customers");
    revalidatePath("/");
    return { ok: true, id: customer.id };
  } catch (err) {
    return fail(errorMessage(err));
  }
}

export async function deleteCustomer(
  formData: FormData,
): Promise<ActionResult> {
  await requireAdmin();
  const customerId = str(formData, "customer_id") || str(formData, "id");
  if (!customerId) return fail("Customer is required.");
  try {
    await getStore().deleteCustomer(customerId);
    revalidatePath("/customers");
    revalidatePath("/");
    return { ok: true };
  } catch (err) {
    return fail(errorMessage(err));
  }
}

export async function updateCustomer(
  formData: FormData,
): Promise<ActionResult> {
  await requireAdmin();
  const customerId = str(formData, "customer_id") || str(formData, "id");
  if (!customerId) return fail("Customer is required.");
  const name = str(formData, "name");
  if (!name) return fail("Customer name is required.");
  try {
    await getStore().updateCustomer(customerId, {
      name,
      phone: str(formData, "phone") || null,
      cnic_passport: str(formData, "cnic_passport") || null,
    });
    revalidatePath("/customers");
    revalidatePath("/");
    revalidatePath("/tickets");
    revalidatePath("/umrah");
    revalidatePath("/combined");
    revalidatePath("/tours");
    return { ok: true };
  } catch (err) {
    return fail(errorMessage(err));
  }
}

// ---------------------------------------------------------------------------
// Records
// ---------------------------------------------------------------------------
//
// Form fields (the record pages use these names):
//   customer_id | new_customer_name, new_customer_phone, new_customer_cnic
//   type, total_amount | umrah_amount + ticket_amount (combined),
//   tour_name (tours), next_payment_date (YYYY-MM-DD, optional)

async function createRecordInner(formData: FormData): Promise<ActionResult> {
  await requireAdmin();
  const type = str(formData, "type") as FinanceType;
  if (!FINANCE_TYPES.includes(type)) return fail("Please choose a service type.");

  const nextPaymentDate = str(formData, "next_payment_date");
  if (nextPaymentDate && !isDate(nextPaymentDate)) {
    return fail("Next payment date must be a valid date.");
  }

  try {
    const store = getStore();
    const key = clientKey(formData);

    // Duplicate submit: the store insert is idempotent on client_key
    // (unique index returns the existing record; the inline customer
    // dedupes on its own key), so no pre-check roundtrip is needed.
    // Customer: existing id OR a new name (created inline).
    let customerId = str(formData, "customer_id");
    const vendorIdEarly = str(formData, "vendor_id") || null;
    // No existence pre-check wave (speed): the customer/vendor came
    // from this page's own dropdowns, and the database foreign key
    // rejects a stale id in the insert itself (plain message above).
    // Local demo mode checks existence in the store instead.
    if (!customerId) {
      const newName = str(formData, "new_customer_name");
      if (!newName) {
        return fail("Choose a customer or enter a new customer name.");
      }
      const created = await store.createCustomer({
        name: newName,
        phone: str(formData, "new_customer_phone") || null,
        cnic_passport: str(formData, "new_customer_cnic") || null,
        client_key: key ? `${key}:customer` : null,
      });
      customerId = created.id;
    }

    if (type === "tour" && !str(formData, "tour_name")) {
      return fail("Tour / city name is required.");
    }

    const parsedDetails = parseRecordDetails(formData, type);
    if (parsedDetails.error) return fail(parsedDetails.error);
    const details = parsedDetails.details ?? {};

    // Vendor (optional): foreign key enforces existence on insert.
    const vendorId = vendorIdEarly;
    const vendorCostRaw = str(formData, "vendor_cost");
    let vendorCost: number | null = null;
    if (vendorCostRaw) {
      vendorCost = num(formData, "vendor_cost");
      if (!Number.isFinite(vendorCost) || vendorCost < 0) {
        return fail("Vendor cost must be zero or more.");
      }
    }

    if (type === "combined") {
      const umrah = num(formData, "umrah_amount");
      const ticket = num(formData, "ticket_amount");
      if (!Number.isFinite(umrah) || !Number.isFinite(ticket)) {
        return fail("Umrah and ticket amounts must be numbers.");
      }
      if (umrah < 0 || ticket < 0) return fail("Amounts cannot be negative.");
      if (umrah + ticket <= 0) {
        return fail("Combined total must be more than zero.");
      }
      const record = await store.createRecord({
        client_key: key,
        customer_id: customerId,
        type,
        total_amount: umrah + ticket,
        umrah_amount: umrah,
        ticket_amount: ticket,
        next_payment_date: nextPaymentDate || null,
        vendor_id: vendorId,
        vendor_reference: str(formData, "vendor_reference") || null,
        vendor_cost: vendorCost,
        ...details,
      });
      revalidateRecordPages(type, record.id);
      return { ok: true, id: record.id };
    }

    const total = num(formData, "total_amount");
    if (!Number.isFinite(total) || total <= 0) {
      return fail("Total amount must be more than zero.");
    }
    const record = await store.createRecord({
      client_key: key,
      customer_id: customerId,
      type,
      tour_name: type === "tour" ? str(formData, "tour_name") : null,
      total_amount: total,
      next_payment_date: nextPaymentDate || null,
      vendor_id: vendorId,
      vendor_reference: str(formData, "vendor_reference") || null,
      vendor_cost: vendorCost,
      ...details,
    });
    revalidateRecordPages(type, record.id);
    return { ok: true, id: record.id };
  } catch (err) {
    return fail(errorMessage(err));
  }
}

// ---------------------------------------------------------------------------
// Payments
// ---------------------------------------------------------------------------

async function addPaymentInner(formData: FormData): Promise<ActionResult> {
  await requireAdmin();
  const recordId = str(formData, "finance_record_id") || str(formData, "record_id");
  if (!recordId) return fail("Record is required.");
  const amount = num(formData, "amount");
  if (!Number.isFinite(amount) || amount <= 0) {
    return fail("Payment amount must be more than zero.");
  }
  const paymentDate = str(formData, "payment_date") || todayPKT();
  if (!isDate(paymentDate)) return fail("Payment date must be a valid date.");
  const method = str(formData, "method") as PaymentMethod;
  if (method && !PAYMENT_METHODS.includes(method)) {
    return fail("Please choose a valid payment method.");
  }
  try {
    const store = getStore();
    // No pre-read wave (speed): the store reads the record itself in
    // its parallel wave and throws "Record not found." / overpayment.
    const payment = await store.addPayment({
      client_key: clientKey(formData),
      finance_record_id: recordId,
      amount,
      payment_date: paymentDate,
      method: method || null,
      reference: str(formData, "reference") || null,
      note: str(formData, "note") || null,
    });
    revalidateAllLists(recordId);
    return { ok: true, id: payment.id };
  } catch (err) {
    return fail(errorMessage(err));
  }
}

export async function voidPayment(formData: FormData): Promise<ActionResult> {
  await requireAdmin();
  const paymentId = str(formData, "payment_id") || str(formData, "id");
  if (!paymentId) return fail("Payment is required.");
  const reason = str(formData, "reason") || str(formData, "void_reason");
  if (!reason) return fail("A reason is required to void a payment.");
  try {
    const store = getStore();
    const payment = await store.getPayment(paymentId);
    if (!payment) return fail("Payment not found.");
    await store.voidPayment(paymentId, reason);
    const record = await store.getRecord(payment.finance_record_id);
    if (record) revalidateRecordPages(record.type, record.id);
    else {
      revalidatePath("/");
      revalidatePath("/profit-loss");
    }
    return { ok: true };
  } catch (err) {
    return fail(errorMessage(err));
  }
}

export async function updateDueDate(formData: FormData): Promise<ActionResult> {
  await requireAdmin();
  const recordId = str(formData, "finance_record_id") || str(formData, "record_id");
  if (!recordId) return fail("Record is required.");
  const date = str(formData, "next_payment_date");
  if (date && !isDate(date)) return fail("Date must be a valid date.");
  try {
    const store = getStore();
    const record = await store.updateRecordDueDate(recordId, date || null);
    revalidateRecordPages(record.type, record.id);
    return { ok: true };
  } catch (err) {
    return fail(errorMessage(err));
  }
}

/**
 * Delete a record. The store refuses when the record has received
 * payments — that message is surfaced as-is. `return_to` (record
 * detail page only) sends the user back to the record's list after a
 * successful delete; only in-app list paths are accepted.
 */
export async function deleteRecord(formData: FormData): Promise<ActionResult> {
  await requireAdmin();
  const recordId = str(formData, "finance_record_id") || str(formData, "record_id");
  if (!recordId) return fail("Record is required.");
  try {
    const store = getStore();
    const record = await store.getRecord(recordId);
    if (!record) return fail("Record not found.");
    await store.deleteRecord(recordId);
    revalidateRecordPages(record.type, recordId);
    const returnTo = str(formData, "return_to");
    const allowed = [
      "/",
      "/tickets",
      "/umrah",
      "/combined",
      "/tours",
      "/customers",
      "/expenses",
      "/profit-loss",
    ];
    if (returnTo && allowed.includes(returnTo)) redirect(returnTo);
    return { ok: true };
  } catch (err) {
    return fail(errorMessage(err));
  }
}

export async function updateRecord(formData: FormData): Promise<ActionResult> {
  await requireAdmin();
  const recordId =
    str(formData, "record_id") || str(formData, "finance_record_id");
  if (!recordId) return fail("Record is required.");
  const nextPaymentDate = str(formData, "next_payment_date");
  if (nextPaymentDate && !isDate(nextPaymentDate)) {
    return fail("Next payment date must be a valid date.");
  }
  try {
    const store = getStore();
    const customerId = str(formData, "customer_id");
    const vendorIdCheck = formData.has("vendor_id")
      ? str(formData, "vendor_id") || null
      : null;
    const [record, existingCustomer, existingVendor] = await Promise.all([
      store.getRecord(recordId),
      customerId ? store.getCustomer(customerId) : Promise.resolve(null),
      vendorIdCheck ? store.getVendor(vendorIdCheck) : Promise.resolve(null),
    ]);
    if (!record) return fail("Record not found.");
    if (customerId && !existingCustomer)
      return fail("Selected customer not found.");
    if (vendorIdCheck && !existingVendor)
      return fail("Selected vendor not found.");
    if (record.type === "tour" && !str(formData, "tour_name")) {
      return fail("Tour / city name is required.");
    }
    const parsedDetails = parseRecordDetails(formData, record.type);
    if (parsedDetails.error) return fail(parsedDetails.error);
    const details = parsedDetails.details ?? {};
    // Vendor fields: only applied when the form sends them, so older
    // edit forms without vendor inputs never wipe vendor data.
    // Empty id / cost = none; a chosen vendor must exist.
    const vendorPatch: {
      vendor_id?: string | null;
      vendor_reference?: string | null;
      vendor_cost?: number | null;
    } = {};
    if (formData.has("vendor_id")) {
      vendorPatch.vendor_id = vendorIdCheck;
    }
    if (formData.has("vendor_reference")) {
      vendorPatch.vendor_reference = str(formData, "vendor_reference") || null;
    }
    if (formData.has("vendor_cost")) {
      const vendorCostRaw = str(formData, "vendor_cost");
      if (vendorCostRaw) {
        const vendorCost = num(formData, "vendor_cost");
        if (!Number.isFinite(vendorCost) || vendorCost < 0) {
          return fail("Vendor cost must be zero or more.");
        }
        vendorPatch.vendor_cost = vendorCost;
      } else {
        vendorPatch.vendor_cost = null;
      }
    }
    let updated;
    if (record.type === "combined") {
      const umrah = num(formData, "umrah_amount");
      const ticket = num(formData, "ticket_amount");
      if (!Number.isFinite(umrah) || !Number.isFinite(ticket)) {
        return fail("Umrah and ticket amounts must be numbers.");
      }
      updated = await store.updateRecord(recordId, {
        customer_id: customerId || undefined,
        umrah_amount: umrah,
        ticket_amount: ticket,
        next_payment_date: nextPaymentDate || null,
        ...vendorPatch,
        ...details,
      });
    } else {
      const total = num(formData, "total_amount");
      if (!Number.isFinite(total)) {
        return fail("Total amount must be a number.");
      }
      updated = await store.updateRecord(recordId, {
        customer_id: customerId || undefined,
        tour_name:
          record.type === "tour" ? str(formData, "tour_name") : undefined,
        total_amount: total,
        next_payment_date: nextPaymentDate || null,
        ...vendorPatch,
        ...details,
      });
    }
    revalidateRecordPages(updated.type, updated.id);
    return { ok: true, id: updated.id };
  } catch (err) {
    return fail(errorMessage(err));
  }
}

// ---------------------------------------------------------------------------
// Vendors
// ---------------------------------------------------------------------------

async function createVendorInner(
  formData: FormData,
): Promise<ActionResult> {
  await requireAdmin();
  const name = str(formData, "name");
  if (!name) return fail("Vendor name is required.");
  try {
    const vendor = await getStore().createVendor({
      client_key: clientKey(formData),
      name,
      company_name: str(formData, "company_name") || null,
      phone: str(formData, "phone") || null,
      email: str(formData, "email") || null,
      city: str(formData, "city") || null,
      mobile: str(formData, "mobile") || null,
      office_address: str(formData, "office_address") || null,
    });
    revalidatePath("/vendors");
    revalidatePath("/");
    return { ok: true, id: vendor.id };
  } catch (err) {
    return fail(errorMessage(err));
  }
}

export async function deleteVendor(
  formData: FormData,
): Promise<ActionResult> {
  await requireAdmin();
  const vendorId = str(formData, "vendor_id") || str(formData, "id");
  if (!vendorId) return fail("Vendor is required.");
  try {
    await getStore().deleteVendor(vendorId);
    revalidatePath("/vendors");
    revalidatePath("/");
    return { ok: true };
  } catch (err) {
    return fail(errorMessage(err));
  }
}

export async function updateVendor(
  formData: FormData,
): Promise<ActionResult> {
  await requireAdmin();
  const vendorId = str(formData, "vendor_id") || str(formData, "id");
  if (!vendorId) return fail("Vendor is required.");
  const name = str(formData, "name");
  if (!name) return fail("Vendor name is required.");
  try {
    await getStore().updateVendor(vendorId, {
      name,
      company_name: str(formData, "company_name") || null,
      phone: str(formData, "phone") || null,
      email: str(formData, "email") || null,
      city: str(formData, "city") || null,
      mobile: str(formData, "mobile") || null,
      office_address: str(formData, "office_address") || null,
    });
    revalidatePath("/vendors");
    revalidatePath("/");
    revalidatePath("/tickets");
    revalidatePath("/umrah");
    revalidatePath("/combined");
    revalidatePath("/tours");
    return { ok: true };
  } catch (err) {
    return fail(errorMessage(err));
  }
}

// ---------------------------------------------------------------------------
// Vendor payments
// ---------------------------------------------------------------------------

async function addVendorPaymentInner(
  formData: FormData,
): Promise<ActionResult> {
  await requireAdmin();
  const recordId = str(formData, "finance_record_id") || str(formData, "record_id");
  if (!recordId) return fail("Record is required.");
  const amount = num(formData, "amount");
  if (!Number.isFinite(amount) || amount <= 0) {
    return fail("Vendor payment amount must be more than zero.");
  }
  const paymentDate = str(formData, "payment_date") || todayPKT();
  if (!isDate(paymentDate)) return fail("Payment date must be a valid date.");
  const method = str(formData, "method") as PaymentMethod;
  if (method && !PAYMENT_METHODS.includes(method)) {
    return fail("Please choose a valid payment method.");
  }
  try {
    const store = getStore();
    // No pre-read wave (speed): the store reads the record itself and
    // throws when it has no vendor / no vendor cost, and on
    // overpayment — surface its message as-is.
    const payment = await store.addVendorPayment({
      client_key: clientKey(formData),
      finance_record_id: recordId,
      amount,
      payment_date: paymentDate,
      method: method || null,
      reference: str(formData, "reference") || null,
      note: str(formData, "note") || null,
    });
    revalidateAllLists(recordId);
    revalidatePath("/vendors");
    // revalidatePath("/vendors") only refreshes the list page — the
    // vendor's own detail page needs its literal path too, or its
    // totals stay stale after paying from that page.
    revalidatePath(`/vendors/${payment.vendor_id}`);
    return { ok: true, id: payment.id };
  } catch (err) {
    return fail(errorMessage(err));
  }
}

export async function voidVendorPayment(
  formData: FormData,
): Promise<ActionResult> {
  await requireAdmin();
  const paymentId = str(formData, "vendor_payment_id") || str(formData, "id");
  if (!paymentId) return fail("Vendor payment is required.");
  const reason = str(formData, "reason") || str(formData, "void_reason");
  if (!reason) return fail("A reason is required to void a vendor payment.");
  try {
    const store = getStore();
    const payment = await store.getVendorPayment(paymentId);
    if (!payment) return fail("Vendor payment not found.");
    await store.voidVendorPayment(paymentId, reason);
    const record = await store.getRecord(payment.finance_record_id);
    if (record) revalidateRecordPages(record.type, record.id);
    revalidatePath("/vendors");
    revalidatePath(`/vendors/${payment.vendor_id}`);
    revalidatePath("/profit-loss");
    return { ok: true };
  } catch (err) {
    return fail(errorMessage(err));
  }
}

// ---------------------------------------------------------------------------
// Expenses
// ---------------------------------------------------------------------------

async function addExpenseInner(formData: FormData): Promise<ActionResult> {
  await requireAdmin();
  const name = str(formData, "name");
  if (!name) return fail("Expense name is required.");
  const amount = num(formData, "amount");
  if (!Number.isFinite(amount) || amount <= 0) {
    return fail("Expense amount must be more than zero.");
  }
  const expenseDate = str(formData, "expense_date") || todayPKT();
  if (!isDate(expenseDate)) return fail("Expense date must be a valid date.");
  const category = str(formData, "category") as ExpenseCategory;
  if (!EXPENSE_CATEGORIES.includes(category)) {
    return fail("Please choose a valid category.");
  }
  try {
    const expense = await getStore().addExpense({
      client_key: clientKey(formData),
      name,
      amount,
      expense_date: expenseDate,
      category,
      description: str(formData, "description") || null,
    });
    revalidatePath("/expenses");
    revalidatePath("/");
    revalidatePath("/profit-loss");
    return { ok: true, id: expense.id };
  } catch (err) {
    return fail(errorMessage(err));
  }
}

export async function deleteExpense(formData: FormData): Promise<ActionResult> {
  await requireAdmin();
  const expenseId = str(formData, "expense_id") || str(formData, "id");
  if (!expenseId) return fail("Expense is required.");
  try {
    await getStore().deleteExpense(expenseId);
    revalidatePath("/expenses");
    revalidatePath("/");
    revalidatePath("/profit-loss");
    return { ok: true };
  } catch (err) {
    return fail(errorMessage(err));
  }
}

export async function updateExpense(formData: FormData): Promise<ActionResult> {
  await requireAdmin();
  const expenseId = str(formData, "expense_id") || str(formData, "id");
  if (!expenseId) return fail("Expense is required.");
  const name = str(formData, "name");
  if (!name) return fail("Expense name is required.");
  const amount = num(formData, "amount");
  if (!Number.isFinite(amount) || amount <= 0) {
    return fail("Expense amount must be more than zero.");
  }
  const expenseDate = str(formData, "expense_date") || todayPKT();
  if (!isDate(expenseDate)) return fail("Expense date must be a valid date.");
  const category = str(formData, "category") as ExpenseCategory;
  if (!EXPENSE_CATEGORIES.includes(category)) {
    return fail("Please choose a valid category.");
  }
  try {
    await getStore().updateExpense(expenseId, {
      name,
      amount,
      expense_date: expenseDate,
      category,
      description: str(formData, "description") || null,
    });
    revalidatePath("/expenses");
    revalidatePath("/");
    revalidatePath("/profit-loss");
    return { ok: true };
  } catch (err) {
    return fail(errorMessage(err));
  }
}


// ---------------------------------------------------------------------------
// Opening balance (owner capital put in before starting entries).
// Starting cash only — never income, never profit. Cash balance on the
// dashboard / P&L re-derives from these rows, so edit/delete reverses
// the effect automatically.
// ---------------------------------------------------------------------------

function openingBalanceInput(formData: FormData):
  | { error: string }
  | { amount: number; balance_date: string; account: OpeningAccount; note: string | null } {
  const amount = num(formData, "amount");
  if (!Number.isFinite(amount) || amount <= 0) {
    return { error: "Opening balance amount must be more than zero." };
  }
  const balanceDate = str(formData, "balance_date") || todayPKT();
  if (!isDate(balanceDate)) return { error: "Date must be a valid date." };
  const account = str(formData, "account") as OpeningAccount;
  if (!OPENING_ACCOUNTS.includes(account)) {
    return { error: "Please choose Cash or Bank." };
  }
  return {
    amount,
    balance_date: balanceDate,
    account,
    note: str(formData, "note") || null,
  };
}

function revalidateOpeningPages(): void {
  revalidatePath("/");
  revalidatePath("/profit-loss");
}

async function addOpeningBalanceInner(
  formData: FormData,
): Promise<ActionResult> {
  await requireAdmin();
  const input = openingBalanceInput(formData);
  if ("error" in input) return fail(input.error);
  try {
    const row = await getStore().addOpeningBalance({
      client_key: clientKey(formData),
      ...input,
    });
    revalidateOpeningPages();
    return { ok: true, id: row.id };
  } catch (err) {
    return fail(errorMessage(err));
  }
}

export async function updateOpeningBalance(
  formData: FormData,
): Promise<ActionResult> {
  await requireAdmin();
  const id = str(formData, "opening_balance_id") || str(formData, "id");
  if (!id) return fail("Opening balance is required.");
  const input = openingBalanceInput(formData);
  if ("error" in input) return fail(input.error);
  try {
    await getStore().updateOpeningBalance(id, input);
    revalidateOpeningPages();
    return { ok: true, id };
  } catch (err) {
    return fail(errorMessage(err));
  }
}

export async function deleteOpeningBalance(
  formData: FormData,
): Promise<ActionResult> {
  await requireAdmin();
  const id = str(formData, "opening_balance_id") || str(formData, "id");
  if (!id) return fail("Opening balance is required.");
  try {
    await getStore().deleteOpeningBalance(id);
    revalidateOpeningPages();
    return { ok: true };
  } catch (err) {
    return fail(errorMessage(err));
  }
}

// ---------------------------------------------------------------------------
// Create actions, wrapped in the duplicate guard. The inner functions
// above do the work; these exports make sure one client_key can only
// ever create one entry, however many times the form is submitted.
// ---------------------------------------------------------------------------
export async function createCustomer(formData: FormData): Promise<ActionResult> {
  return runCreateOnce("createCustomer", formData, () => createCustomerInner(formData));
}
export async function createRecord(formData: FormData): Promise<ActionResult> {
  return runCreateOnce("createRecord", formData, () => createRecordInner(formData));
}
export async function addPayment(formData: FormData): Promise<ActionResult> {
  return runCreateOnce("addPayment", formData, () => addPaymentInner(formData));
}
export async function createVendor(formData: FormData): Promise<ActionResult> {
  return runCreateOnce("createVendor", formData, () => createVendorInner(formData));
}
export async function addVendorPayment(formData: FormData): Promise<ActionResult> {
  return runCreateOnce("addVendorPayment", formData, () => addVendorPaymentInner(formData));
}
export async function addExpense(formData: FormData): Promise<ActionResult> {
  return runCreateOnce("addExpense", formData, () => addExpenseInner(formData));
}
export async function addOpeningBalance(formData: FormData): Promise<ActionResult> {
  return runCreateOnce("addOpeningBalance", formData, () =>
    addOpeningBalanceInner(formData),
  );
}
