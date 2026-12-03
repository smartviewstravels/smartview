// Data layer for Smart View Travel.
//
// Two backends, one interface:
//   - Supabase (real backend) when NEXT_PUBLIC_SUPABASE_URL and
//     SUPABASE_SERVICE_ROLE_KEY are set.
//   - Local JSON file (data/db.json, gitignored) for local dev / demo when
//     Supabase is not configured. Same shapes, same rules, same function
//     names — the app code above this layer never knows which is in use.
//
// SAFE DEFAULT (guide §9): overpayments are BLOCKED. addPayment throws when
// the amount is more than the record's remaining balance. This rule is
// enforced here, in both backends, so no UI path can bypass it.

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { promises as fs } from "fs";
import path from "path";
import { randomUUID } from "crypto";
import type {
  Customer,
  DateType,
  Expense,
  ExpenseCategory,
  FinanceRecord,
  FinanceType,
  Payment,
  PaymentMethod,
  Profile,
  Vendor,
  VendorPayment,
} from "./types";
import { sumActivePayments, sumActiveVendorPayments } from "./calc";

export function isSupabaseConfigured(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
      process.env.SUPABASE_SERVICE_ROLE_KEY,
  );
}

// ---------------------------------------------------------------------------
// Store interface
// ---------------------------------------------------------------------------

export interface CreateRecordInput {
  customer_id: string;
  type: FinanceType;
  tour_name?: string | null;
  total_amount: number;
  /** Required when type = 'combined'. */
  umrah_amount?: number | null;
  /** Required when type = 'combined'. */
  ticket_amount?: number | null;
  next_payment_date?: string | null;
  vendor_id?: string | null;
  vendor_reference?: string | null;
  vendor_cost?: number | null;
  // Booking details (all optional; forms send only the ones their
  // record type uses).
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

export interface AddPaymentInput {
  finance_record_id: string;
  amount: number;
  payment_date: string; // YYYY-MM-DD
  method?: PaymentMethod | null;
  reference?: string | null;
  note?: string | null;
}

export interface AddVendorPaymentInput {
  finance_record_id: string;
  amount: number;
  payment_date: string; // YYYY-MM-DD
  method?: PaymentMethod | null;
  reference?: string | null;
  note?: string | null;
}

export interface AddExpenseInput {
  name: string;
  amount: number;
  expense_date: string; // YYYY-MM-DD
  category: ExpenseCategory;
  description?: string | null;
}

export interface Store {
  listCustomers(): Promise<Customer[]>;
  getCustomer(id: string): Promise<Customer | null>;
  createCustomer(data: {
    name: string;
    phone?: string | null;
    cnic_passport?: string | null;
  }): Promise<Customer>;

  listRecords(type?: FinanceType): Promise<FinanceRecord[]>;
  getRecord(id: string): Promise<FinanceRecord | null>;
  createRecord(data: CreateRecordInput): Promise<FinanceRecord>;
  updateRecordDueDate(
    id: string,
    next_payment_date: string | null,
  ): Promise<FinanceRecord>;
  /**
   * Edit a record (correct a wrong entry). Changing the total is
   * refused when the new total is less than the amount already
   * received — that money is real and must be voided first.
   * Changing the vendor cost is refused the same way: the new cost
   * may not be less than the amount already paid to the vendor.
   */
  updateRecord(
    id: string,
    data: {
      customer_id?: string;
      tour_name?: string | null;
      total_amount?: number;
      umrah_amount?: number | null;
      ticket_amount?: number | null;
      next_payment_date?: string | null;
      vendor_id?: string | null;
      vendor_reference?: string | null;
      vendor_cost?: number | null;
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
    },
  ): Promise<FinanceRecord>;
  /**
   * Delete a record. Refuses when the record has received (active)
   * payments — void those first, so received money never vanishes
   * silently from profit. Also refuses when the record has active
   * vendor payments. Voided payments (client and vendor) are removed
   * with the record.
   */
  deleteRecord(id: string): Promise<void>;

  listPayments(recordId?: string): Promise<Payment[]>;
  addPayment(data: AddPaymentInput): Promise<Payment>;
  voidPayment(id: string, reason: string): Promise<Payment>;

  listExpenses(): Promise<Expense[]>;
  addExpense(data: AddExpenseInput): Promise<Expense>;
  /** Expenses have no dependents, so delete is unconditional. */
  deleteExpense(id: string): Promise<void>;
  /** Edit an expense (name, amount, date, category, description). */
  updateExpense(id: string, data: AddExpenseInput): Promise<Expense>;

  listCustomers(): Promise<Customer[]>;
  getCustomer(id: string): Promise<Customer | null>;
  createCustomer(data: {
    name: string;
    phone?: string | null;
    cnic_passport?: string | null;
  }): Promise<Customer>;
  /**
   * Delete a customer. Refuses when the customer still has finance
   * records — delete those first, so no record loses its customer.
   */
  deleteCustomer(id: string): Promise<void>;
  /** Edit a customer (name, phone, CNIC / passport). */
  updateCustomer(
    id: string,
    data: {
      name: string;
      phone?: string | null;
      cnic_passport?: string | null;
    },
  ): Promise<Customer>;

  listProfiles(): Promise<Profile[]>;

  listVendors(): Promise<Vendor[]>;
  getVendor(id: string): Promise<Vendor | null>;
  createVendor(data: {
    name: string;
    company_name?: string | null;
    phone?: string | null;
    email?: string | null;
    city?: string | null;
    mobile?: string | null;
    office_address?: string | null;
  }): Promise<Vendor>;
  /**
   * Delete a vendor. Refuses when the vendor still has finance
   * records — delete those first, so no record loses its vendor.
   */
  deleteVendor(id: string): Promise<void>;
  /** Edit a vendor (name, company name, phone, email, city, mobile, office address). */
  updateVendor(
    id: string,
    data: {
      name: string;
      company_name?: string | null;
      phone?: string | null;
      email?: string | null;
      city?: string | null;
      mobile?: string | null;
      office_address?: string | null;
    },
  ): Promise<Vendor>;

  listVendorPayments(recordId?: string): Promise<VendorPayment[]>;
  listVendorPaymentsByVendor(vendorId: string): Promise<VendorPayment[]>;
  addVendorPayment(data: AddVendorPaymentInput): Promise<VendorPayment>;
  voidVendorPayment(id: string, reason: string): Promise<VendorPayment>;
}

export function getStore(): Store {
  return isSupabaseConfigured() ? new SupabaseStore() : new LocalStore();
}

// ---------------------------------------------------------------------------
// Local JSON backend (dev / demo only)
// ---------------------------------------------------------------------------

export interface LocalDb {
  customers: Customer[];
  finance_records: FinanceRecord[];
  payments: Payment[];
  expenses: Expense[];
  vendors: Vendor[];
  vendor_payments: VendorPayment[];
  profiles: Profile[];
  /** Demo admin login for local mode ONLY. Never used with Supabase. */
  local_admin: {
    email: string;
    password_hash: string;
    salt: string;
  } | null;
  sessions: { token: string; created_at: string }[];
}

const LOCAL_DB_PATH = path.join(process.cwd(), "data", "db.json");

export function emptyLocalDb(): LocalDb {
  return {
    customers: [],
    finance_records: [],
    payments: [],
    expenses: [],
    vendors: [],
    vendor_payments: [],
    profiles: [],
    local_admin: null,
    sessions: [],
  };
}

export async function readLocalDb(): Promise<LocalDb> {
  try {
    const raw = await fs.readFile(LOCAL_DB_PATH, "utf-8");
    const parsed = JSON.parse(raw) as Partial<LocalDb>;
    return { ...emptyLocalDb(), ...parsed };
  } catch {
    return emptyLocalDb();
  }
}

export async function writeLocalDb(db: LocalDb): Promise<void> {
  await fs.mkdir(path.dirname(LOCAL_DB_PATH), { recursive: true });
  await fs.writeFile(LOCAL_DB_PATH, JSON.stringify(db, null, 2), "utf-8");
}

function nowISO(): string {
  return new Date().toISOString();
}

/**
 * Fill booking-detail fields with null when a stored row predates them
 * (old local db.json rows, or a Supabase table the fields SQL has not
 * reached yet), so the rest of the app always sees the full shape.
 */
function normalizeRecord(row: FinanceRecord): FinanceRecord {
  return {
    ...row,
    passenger_name: row.passenger_name ?? null,
    pnr_no: row.pnr_no ?? null,
    ticket_no: row.ticket_no ?? null,
    sector: row.sector ?? null,
    airline: row.airline ?? null,
    adults: row.adults ?? null,
    children: row.children ?? null,
    infants: row.infants ?? null,
    total_passengers: row.total_passengers ?? null,
    package_duration: row.package_duration ?? null,
    transport: row.transport ?? null,
    makkah_hotel: row.makkah_hotel ?? null,
    madina_hotel: row.madina_hotel ?? null,
    travel_date: row.travel_date ?? null,
    flight_date: row.flight_date ?? null,
    return_date: row.return_date ?? null,
    date_type: row.date_type ?? null,
    country: row.country ?? null,
  };
}

function normalizeVendor(row: Vendor): Vendor {
  return {
    ...row,
    email: row.email ?? null,
    city: row.city ?? null,
    mobile: row.mobile ?? null,
    office_address: row.office_address ?? null,
  };
}

/** True when Supabase rejected a write because a booking-detail column
 *  does not exist yet (the fields SQL has not run on that database). */
function isMissingColumnError(error: { code?: string; message?: string }): boolean {
  if (error.code === "PGRST204" || error.code === "42703") return true;
  const msg = (error.message ?? "").toLowerCase();
  return msg.includes("column") && (msg.includes("does not exist") || msg.includes("could not find"));
}

/** Record columns that existed before the booking-detail fields. */
const LEGACY_RECORD_KEYS = [
  "customer_id",
  "type",
  "tour_name",
  "total_amount",
  "umrah_amount",
  "ticket_amount",
  "next_payment_date",
  "vendor_id",
  "vendor_reference",
  "vendor_cost",
  "status",
  "updated_at",
] as const;

function legacyRecordSubset(
  row: Record<string, unknown>,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of LEGACY_RECORD_KEYS) {
    if (key in row) out[key] = row[key];
  }
  return out;
}

class LocalStore implements Store {
  async listCustomers(): Promise<Customer[]> {
    const db = await readLocalDb();
    return db.customers
      .slice()
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  async getCustomer(id: string): Promise<Customer | null> {
    const db = await readLocalDb();
    return db.customers.find((c) => c.id === id) ?? null;
  }

  async createCustomer(data: {
    name: string;
    phone?: string | null;
    cnic_passport?: string | null;
  }): Promise<Customer> {
    const db = await readLocalDb();
    const customer: Customer = {
      id: randomUUID(),
      name: data.name.trim(),
      phone: data.phone?.trim() || null,
      cnic_passport: data.cnic_passport?.trim() || null,
      created_at: nowISO(),
      updated_at: nowISO(),
    };
    db.customers.push(customer);
    await writeLocalDb(db);
    return customer;
  }

  async deleteCustomer(id: string): Promise<void> {
    const db = await readLocalDb();
    const index = db.customers.findIndex((c) => c.id === id);
    if (index === -1) throw new Error("Customer not found.");
    if (db.finance_records.some((r) => r.customer_id === id)) {
      throw new Error(
        "This customer has finance records. Delete those records first.",
      );
    }
    db.customers.splice(index, 1);
    await writeLocalDb(db);
  }

  async updateCustomer(
    id: string,
    data: {
      name: string;
      phone?: string | null;
      cnic_passport?: string | null;
    },
  ): Promise<Customer> {
    const db = await readLocalDb();
    const customer = db.customers.find((c) => c.id === id);
    if (!customer) throw new Error("Customer not found.");
    customer.name = data.name.trim();
    customer.phone = data.phone?.trim() || null;
    customer.cnic_passport = data.cnic_passport?.trim() || null;
    customer.updated_at = nowISO();
    await writeLocalDb(db);
    return customer;
  }

  async listRecords(type?: FinanceType): Promise<FinanceRecord[]> {
    const db = await readLocalDb();
    const rows = type
      ? db.finance_records.filter((r) => r.type === type)
      : db.finance_records;
    return rows
      .map(normalizeRecord)
      .slice()
      .sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
  }

  async getRecord(id: string): Promise<FinanceRecord | null> {
    const db = await readLocalDb();
    const row = db.finance_records.find((r) => r.id === id);
    return row ? normalizeRecord(row) : null;
  }

  async createRecord(data: CreateRecordInput): Promise<FinanceRecord> {
    const db = await readLocalDb();
    const record = buildRecord(data);
    db.finance_records.push(record);
    await writeLocalDb(db);
    return record;
  }

  async updateRecordDueDate(
    id: string,
    next_payment_date: string | null,
  ): Promise<FinanceRecord> {
    const db = await readLocalDb();
    const record = db.finance_records.find((r) => r.id === id);
    if (!record) throw new Error("Record not found.");
    record.next_payment_date = next_payment_date || null;
    record.updated_at = nowISO();
    await writeLocalDb(db);
    return record;
  }

  async deleteRecord(id: string): Promise<void> {
    const db = await readLocalDb();
    const index = db.finance_records.findIndex((r) => r.id === id);
    if (index === -1) throw new Error("Record not found.");
    const payments = db.payments.filter((p) => p.finance_record_id === id);
    if (sumActivePayments(payments) > 0) {
      throw new Error(
        "This record has received payments. Void the payments first, then delete the record.",
      );
    }
    const vendorPayments = db.vendor_payments.filter(
      (p) => p.finance_record_id === id,
    );
    if (sumActiveVendorPayments(vendorPayments) > 0) {
      throw new Error(
        "This record has vendor payments. Void the vendor payments first, then delete the record.",
      );
    }
    // Only voided payments can remain — remove them with the record.
    db.payments = db.payments.filter((p) => p.finance_record_id !== id);
    db.vendor_payments = db.vendor_payments.filter(
      (p) => p.finance_record_id !== id,
    );
    db.finance_records.splice(index, 1);
    await writeLocalDb(db);
  }

  async updateRecord(
    id: string,
    data: {
      customer_id?: string;
      tour_name?: string | null;
      total_amount?: number;
      umrah_amount?: number | null;
      ticket_amount?: number | null;
      next_payment_date?: string | null;
      vendor_id?: string | null;
      vendor_reference?: string | null;
      vendor_cost?: number | null;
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
    },
  ): Promise<FinanceRecord> {
    const db = await readLocalDb();
    const record = db.finance_records.find((r) => r.id === id);
    if (!record) throw new Error("Record not found.");
    const payments = db.payments.filter((p) => p.finance_record_id === id);
    const received = sumActivePayments(payments);
    let total = record.total_amount;
    if (record.type === "combined") {
      const umrah = data.umrah_amount ?? record.umrah_amount ?? 0;
      const ticket = data.ticket_amount ?? record.ticket_amount ?? 0;
      if (umrah < 0 || ticket < 0)
        throw new Error("Amounts cannot be negative.");
      total = umrah + ticket;
      if (total <= 0)
        throw new Error("Combined total must be more than zero.");
      record.umrah_amount = umrah;
      record.ticket_amount = ticket;
    } else if (data.total_amount !== undefined) {
      if (data.total_amount <= 0)
        throw new Error("Total amount must be more than zero.");
      total = data.total_amount;
    }
    if (total < received) {
      throw new Error(
        `Total cannot be less than the amount already received (PKR ${Math.round(received).toLocaleString("en-PK")}). Void a payment first if the total is wrong.`,
      );
    }
    record.total_amount = total;
    if (data.customer_id) record.customer_id = data.customer_id;
    if (data.tour_name !== undefined)
      record.tour_name = data.tour_name?.trim() || null;
    if (data.next_payment_date !== undefined)
      record.next_payment_date = data.next_payment_date || null;
    // Vendor cost guard (mirrors the total/received guard): the new cost
    // may not be less than the amount already paid to the vendor, and it
    // may not be removed while vendor payments exist.
    const vendorPayments = db.vendor_payments.filter(
      (p) => p.finance_record_id === id,
    );
    const vendorPaid = sumActiveVendorPayments(vendorPayments);
    const newVendorCost =
      data.vendor_cost !== undefined
        ? data.vendor_cost
        : record.vendor_cost;
    if (newVendorCost !== null && newVendorCost !== undefined) {
      if (newVendorCost < 0)
        throw new Error("Vendor cost cannot be negative.");
      if (newVendorCost < vendorPaid) {
        throw new Error(
          `Vendor cost cannot be less than the amount already paid to the vendor (PKR ${Math.round(vendorPaid).toLocaleString("en-PK")}). Void a vendor payment first if the vendor cost is wrong.`,
        );
      }
    } else if (vendorPaid > 0) {
      throw new Error(
        "This record has vendor payments. Void the vendor payments first, then remove the vendor cost.",
      );
    }
    // The vendor may not change while ACTIVE vendor payments exist — those
    // payments belong to the vendor on the record. Voided payments do not
    // block the change (they carry no money).
    if (
      data.vendor_id !== undefined &&
      data.vendor_id !== record.vendor_id &&
      vendorPaid > 0
    ) {
      throw new Error(
        "This record has vendor payments. Void the vendor payments first, then change the vendor.",
      );
    }
    if (data.vendor_id !== undefined)
      record.vendor_id = data.vendor_id || null;
    if (data.vendor_reference !== undefined)
      record.vendor_reference = data.vendor_reference?.trim() || null;
    if (data.vendor_cost !== undefined)
      record.vendor_cost = data.vendor_cost;
    // Booking details: applied only when sent, so an edit form without
    // them never wipes stored details.
    if (data.passenger_name !== undefined)
      record.passenger_name = data.passenger_name?.trim() || null;
    if (data.pnr_no !== undefined)
      record.pnr_no = data.pnr_no?.trim() || null;
    if (data.ticket_no !== undefined)
      record.ticket_no = data.ticket_no?.trim() || null;
    if (data.sector !== undefined)
      record.sector = data.sector?.trim() || null;
    if (data.airline !== undefined)
      record.airline = data.airline?.trim() || null;
    if (data.adults !== undefined) record.adults = data.adults;
    if (data.children !== undefined) record.children = data.children;
    if (data.infants !== undefined) record.infants = data.infants;
    if (data.total_passengers !== undefined)
      record.total_passengers = data.total_passengers;
    if (data.package_duration !== undefined)
      record.package_duration = data.package_duration?.trim() || null;
    if (data.transport !== undefined)
      record.transport = data.transport?.trim() || null;
    if (data.makkah_hotel !== undefined)
      record.makkah_hotel = data.makkah_hotel?.trim() || null;
    if (data.madina_hotel !== undefined)
      record.madina_hotel = data.madina_hotel?.trim() || null;
    if (data.travel_date !== undefined)
      record.travel_date = data.travel_date || null;
    if (data.flight_date !== undefined)
      record.flight_date = data.flight_date || null;
    if (data.return_date !== undefined)
      record.return_date = data.return_date || null;
    if (data.date_type !== undefined) record.date_type = data.date_type;
    if (data.country !== undefined)
      record.country = data.country?.trim() || null;
    record.updated_at = nowISO();
    syncRecordStatus(db, record);
    await writeLocalDb(db);
    return normalizeRecord(record);
  }

  async listPayments(recordId?: string): Promise<Payment[]> {
    const db = await readLocalDb();
    const rows = recordId
      ? db.payments.filter((p) => p.finance_record_id === recordId)
      : db.payments;
    return rows
      .slice()
      .sort((a, b) =>
        a.payment_date === b.payment_date
          ? a.created_at < b.created_at
            ? 1
            : -1
          : a.payment_date < b.payment_date
            ? 1
            : -1,
      );
  }

  async addPayment(data: AddPaymentInput): Promise<Payment> {
    const db = await readLocalDb();
    const record = db.finance_records.find(
      (r) => r.id === data.finance_record_id,
    );
    if (!record) throw new Error("Record not found.");
    const existing = db.payments.filter(
      (p) => p.finance_record_id === record.id,
    );
    assertPaymentAllowed(record, existing, data.amount);
    const payment: Payment = {
      id: randomUUID(),
      finance_record_id: record.id,
      amount: data.amount,
      payment_date: data.payment_date,
      method: data.method ?? null,
      reference: data.reference?.trim() || null,
      note: data.note?.trim() || null,
      status: "active",
      void_reason: null,
      voided_at: null,
      created_at: nowISO(),
    };
    db.payments.push(payment);
    syncRecordStatus(db, record);
    await writeLocalDb(db);
    return payment;
  }

  async voidPayment(id: string, reason: string): Promise<Payment> {
    const db = await readLocalDb();
    const payment = db.payments.find((p) => p.id === id);
    if (!payment) throw new Error("Payment not found.");
    if (payment.status === "voided")
      throw new Error("This payment is already voided.");
    if (!reason.trim()) throw new Error("A reason is required to void a payment.");
    payment.status = "voided";
    payment.void_reason = reason.trim();
    payment.voided_at = nowISO();
    const record = db.finance_records.find(
      (r) => r.id === payment.finance_record_id,
    );
    if (record) syncRecordStatus(db, record);
    await writeLocalDb(db);
    return payment;
  }

  async listVendors(): Promise<Vendor[]> {
    const db = await readLocalDb();
    return db.vendors
      .map(normalizeVendor)
      .slice()
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  async getVendor(id: string): Promise<Vendor | null> {
    const db = await readLocalDb();
    const row = db.vendors.find((v) => v.id === id);
    return row ? normalizeVendor(row) : null;
  }

  async createVendor(data: {
    name: string;
    company_name?: string | null;
    phone?: string | null;
    email?: string | null;
    city?: string | null;
    mobile?: string | null;
    office_address?: string | null;
  }): Promise<Vendor> {
    const db = await readLocalDb();
    const vendor: Vendor = {
      id: randomUUID(),
      name: data.name.trim(),
      company_name: data.company_name?.trim() || null,
      phone: data.phone?.trim() || null,
      email: data.email?.trim() || null,
      city: data.city?.trim() || null,
      mobile: data.mobile?.trim() || null,
      office_address: data.office_address?.trim() || null,
      created_at: nowISO(),
      updated_at: nowISO(),
    };
    db.vendors.push(vendor);
    await writeLocalDb(db);
    return vendor;
  }

  async deleteVendor(id: string): Promise<void> {
    const db = await readLocalDb();
    const index = db.vendors.findIndex((v) => v.id === id);
    if (index === -1) throw new Error("Vendor not found.");
    if (db.finance_records.some((r) => r.vendor_id === id)) {
      throw new Error(
        "This vendor has finance records. Delete those records first.",
      );
    }
    db.vendors.splice(index, 1);
    await writeLocalDb(db);
  }

  async updateVendor(
    id: string,
    data: {
      name: string;
      company_name?: string | null;
      phone?: string | null;
      email?: string | null;
      city?: string | null;
      mobile?: string | null;
      office_address?: string | null;
    },
  ): Promise<Vendor> {
    const db = await readLocalDb();
    const vendor = db.vendors.find((v) => v.id === id);
    if (!vendor) throw new Error("Vendor not found.");
    vendor.name = data.name.trim();
    vendor.company_name = data.company_name?.trim() || null;
    vendor.phone = data.phone?.trim() || null;
    vendor.email = data.email?.trim() || null;
    vendor.city = data.city?.trim() || null;
    vendor.mobile = data.mobile?.trim() || null;
    vendor.office_address = data.office_address?.trim() || null;
    vendor.updated_at = nowISO();
    await writeLocalDb(db);
    return normalizeVendor(vendor);
  }

  async listVendorPayments(recordId?: string): Promise<VendorPayment[]> {
    const db = await readLocalDb();
    const rows = recordId
      ? db.vendor_payments.filter((p) => p.finance_record_id === recordId)
      : db.vendor_payments;
    return rows.slice().sort(sortVendorPayments);
  }

  async listVendorPaymentsByVendor(
    vendorId: string,
  ): Promise<VendorPayment[]> {
    const db = await readLocalDb();
    return db.vendor_payments
      .filter((p) => p.vendor_id === vendorId)
      .slice()
      .sort(sortVendorPayments);
  }

  async addVendorPayment(
    data: AddVendorPaymentInput,
  ): Promise<VendorPayment> {
    const db = await readLocalDb();
    const record = db.finance_records.find(
      (r) => r.id === data.finance_record_id,
    );
    if (!record) throw new Error("Record not found.");
    if (!record.vendor_id)
      throw new Error(
        "This record has no vendor. Add a vendor to the record first.",
      );
    if (record.vendor_cost == null)
      throw new Error(
        "This record has no vendor cost. Add a vendor cost to the record first.",
      );
    const existing = db.vendor_payments.filter(
      (p) => p.finance_record_id === record.id,
    );
    assertVendorPaymentAllowed(record, existing, data.amount);
    const payment: VendorPayment = {
      id: randomUUID(),
      finance_record_id: record.id,
      vendor_id: record.vendor_id,
      amount: data.amount,
      payment_date: data.payment_date,
      method: data.method ?? null,
      reference: data.reference?.trim() || null,
      note: data.note?.trim() || null,
      status: "active",
      void_reason: null,
      voided_at: null,
      created_at: nowISO(),
    };
    db.vendor_payments.push(payment);
    await writeLocalDb(db);
    return payment;
  }

  async voidVendorPayment(
    id: string,
    reason: string,
  ): Promise<VendorPayment> {
    const db = await readLocalDb();
    const payment = db.vendor_payments.find((p) => p.id === id);
    if (!payment) throw new Error("Vendor payment not found.");
    if (payment.status === "voided")
      throw new Error("This vendor payment is already voided.");
    if (!reason.trim())
      throw new Error("A reason is required to void a vendor payment.");
    payment.status = "voided";
    payment.void_reason = reason.trim();
    payment.voided_at = nowISO();
    await writeLocalDb(db);
    return payment;
  }

  async listExpenses(): Promise<Expense[]> {
    const db = await readLocalDb();
    return db.expenses
      .slice()
      .sort((a, b) =>
        a.expense_date === b.expense_date
          ? a.created_at < b.created_at
            ? 1
            : -1
          : a.expense_date < b.expense_date
            ? 1
            : -1,
      );
  }

  async addExpense(data: AddExpenseInput): Promise<Expense> {
    const db = await readLocalDb();
    const expense: Expense = {
      id: randomUUID(),
      name: data.name.trim(),
      amount: data.amount,
      expense_date: data.expense_date,
      category: data.category,
      description: data.description?.trim() || null,
      created_at: nowISO(),
    };
    db.expenses.push(expense);
    await writeLocalDb(db);
    return expense;
  }

  async deleteExpense(id: string): Promise<void> {
    const db = await readLocalDb();
    const index = db.expenses.findIndex((e) => e.id === id);
    if (index === -1) throw new Error("Expense not found.");
    db.expenses.splice(index, 1);
    await writeLocalDb(db);
  }

  async updateExpense(id: string, data: AddExpenseInput): Promise<Expense> {
    const db = await readLocalDb();
    const expense = db.expenses.find((e) => e.id === id);
    if (!expense) throw new Error("Expense not found.");
    expense.name = data.name.trim();
    expense.amount = data.amount;
    expense.expense_date = data.expense_date;
    expense.category = data.category;
    expense.description = data.description?.trim() || null;
    await writeLocalDb(db);
    return expense;
  }

  async listProfiles(): Promise<Profile[]> {
    const db = await readLocalDb();
    return db.profiles.slice();
  }
}

/** Keep finance_records.status in step with the balance: 'paid' when the
 *  remaining balance is zero, 'open' otherwise (e.g. after a void). */
function syncRecordStatus(db: LocalDb, record: FinanceRecord): void {
  const payments = db.payments.filter(
    (p) => p.finance_record_id === record.id,
  );
  const remaining = record.total_amount - sumActivePayments(payments);
  record.status = remaining === 0 ? "paid" : "open";
  record.updated_at = nowISO();
}

/** Shared record-building + validation used by both backends. */
function buildRecord(data: CreateRecordInput): FinanceRecord {
  if (!data.customer_id) throw new Error("Customer is required.");
  if (data.type === "tour" && !data.tour_name?.trim())
    throw new Error("Tour / city name is required.");
  if (data.vendor_cost !== undefined && data.vendor_cost !== null) {
    if (data.vendor_cost < 0)
      throw new Error("Vendor cost cannot be negative.");
  }
  const vendor_id = data.vendor_id || null;
  const vendor_reference = data.vendor_reference?.trim() || null;
  const vendor_cost = data.vendor_cost ?? null;
  // Booking details: trimmed text or null, counts as given (the action
  // layer validates them before they reach the store).
  const details = {
    passenger_name: data.passenger_name?.trim() || null,
    pnr_no: data.pnr_no?.trim() || null,
    ticket_no: data.ticket_no?.trim() || null,
    sector: data.sector?.trim() || null,
    airline: data.airline?.trim() || null,
    adults: data.adults ?? null,
    children: data.children ?? null,
    infants: data.infants ?? null,
    total_passengers: data.total_passengers ?? null,
    package_duration: data.package_duration?.trim() || null,
    transport: data.transport?.trim() || null,
    makkah_hotel: data.makkah_hotel?.trim() || null,
    madina_hotel: data.madina_hotel?.trim() || null,
    travel_date: data.travel_date || null,
    flight_date: data.flight_date || null,
    return_date: data.return_date || null,
    date_type: data.date_type ?? null,
    country: data.country?.trim() || null,
  };
  if (data.type === "combined") {
    const umrah = data.umrah_amount ?? 0;
    const ticket = data.ticket_amount ?? 0;
    if (umrah < 0 || ticket < 0)
      throw new Error("Amounts cannot be negative.");
    if (umrah + ticket <= 0)
      throw new Error("Combined total must be more than zero.");
    return {
      id: randomUUID(),
      customer_id: data.customer_id,
      type: "combined",
      tour_name: null,
      total_amount: umrah + ticket,
      umrah_amount: umrah,
      ticket_amount: ticket,
      next_payment_date: data.next_payment_date || null,
      vendor_id,
      vendor_reference,
      vendor_cost,
      ...details,
      status: "open",
      created_at: nowISO(),
      updated_at: nowISO(),
    };
  }
  if (data.total_amount < 0)
    throw new Error("Total amount cannot be negative.");
  return {
    id: randomUUID(),
    customer_id: data.customer_id,
    type: data.type,
    tour_name: data.type === "tour" ? data.tour_name!.trim() : null,
    total_amount: data.total_amount,
    umrah_amount: null,
    ticket_amount: null,
    next_payment_date: data.next_payment_date || null,
    vendor_id,
    vendor_reference,
    vendor_cost,
    ...details,
    status: "open",
    created_at: nowISO(),
    updated_at: nowISO(),
  };
}

/** Overpayment rule: a payment may never exceed the remaining balance. */
function assertPaymentAllowed(
  record: FinanceRecord,
  existing: Payment[],
  amount: number,
): void {
  if (!Number.isFinite(amount) || amount <= 0)
    throw new Error("Payment amount must be more than zero.");
  const remaining =
    record.total_amount - sumActivePayments(existing);
  if (amount > remaining) {
    throw new Error(
      `Payment of PKR ${Math.round(amount).toLocaleString("en-PK")} is more than the remaining balance of PKR ${Math.round(remaining).toLocaleString("en-PK")}. Overpayments are blocked.`,
    );
  }
}

/** Newest vendor payment first (same ordering as client payments). */
function sortVendorPayments(a: VendorPayment, b: VendorPayment): number {
  return a.payment_date === b.payment_date
    ? a.created_at < b.created_at
      ? 1
      : -1
    : a.payment_date < b.payment_date
      ? 1
      : -1;
}

/** Overpayment rule for vendors: a vendor payment may never exceed the
 *  amount still owed to the vendor (vendor_cost − active vendor payments). */
function assertVendorPaymentAllowed(
  record: FinanceRecord,
  existing: VendorPayment[],
  amount: number,
): void {
  if (!Number.isFinite(amount) || amount <= 0)
    throw new Error("Vendor payment amount must be more than zero.");
  const remaining =
    (record.vendor_cost ?? 0) - sumActiveVendorPayments(existing);
  if (amount > remaining) {
    throw new Error(
      `Vendor payment of PKR ${Math.round(amount).toLocaleString("en-PK")} is more than the remaining vendor balance of PKR ${Math.round(remaining).toLocaleString("en-PK")}. Overpayments are blocked.`,
    );
  }
}

// ---------------------------------------------------------------------------
// Supabase backend (real backend)
// ---------------------------------------------------------------------------

function supabaseAdmin(): SupabaseClient {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key)
    throw new Error("Supabase is not configured (missing env values).");
  return createClient(url, key, { auth: { persistSession: false } });
}

class SupabaseStore implements Store {
  async listCustomers(): Promise<Customer[]> {
    const { data, error } = await supabaseAdmin()
      .from("customers")
      .select("*")
      .order("name", { ascending: true });
    if (error) throw new Error(error.message);
    return (data ?? []) as Customer[];
  }

  async getCustomer(id: string): Promise<Customer | null> {
    const { data, error } = await supabaseAdmin()
      .from("customers")
      .select("*")
      .eq("id", id)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return (data as Customer | null) ?? null;
  }

  async createCustomer(data: {
    name: string;
    phone?: string | null;
    cnic_passport?: string | null;
  }): Promise<Customer> {
    const { data: row, error } = await supabaseAdmin()
      .from("customers")
      .insert({
        name: data.name.trim(),
        phone: data.phone?.trim() || null,
        cnic_passport: data.cnic_passport?.trim() || null,
      })
      .select("*")
      .single();
    if (error) throw new Error(error.message);
    return row as Customer;
  }

  async deleteCustomer(id: string): Promise<void> {
    const sb = supabaseAdmin();
    const customer = await this.getCustomer(id);
    if (!customer) throw new Error("Customer not found.");
    const { data: records, error: readError } = await sb
      .from("finance_records")
      .select("id")
      .eq("customer_id", id)
      .limit(1);
    if (readError) throw new Error(readError.message);
    if ((records ?? []).length > 0) {
      throw new Error(
        "This customer has finance records. Delete those records first.",
      );
    }
    const { error } = await sb.from("customers").delete().eq("id", id);
    if (error) throw new Error(error.message);
  }

  async updateCustomer(
    id: string,
    data: {
      name: string;
      phone?: string | null;
      cnic_passport?: string | null;
    },
  ): Promise<Customer> {
    const { data: row, error } = await supabaseAdmin()
      .from("customers")
      .update({
        name: data.name.trim(),
        phone: data.phone?.trim() || null,
        cnic_passport: data.cnic_passport?.trim() || null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", id)
      .select("*")
      .single();
    if (error) throw new Error(error.message);
    return row as Customer;
  }

  async listRecords(type?: FinanceType): Promise<FinanceRecord[]> {
    let q = supabaseAdmin()
      .from("finance_records")
      .select("*")
      .order("created_at", { ascending: false });
    if (type) q = q.eq("type", type);
    const { data, error } = await q;
    if (error) throw new Error(error.message);
    return ((data ?? []) as FinanceRecord[]).map(normalizeRecord);
  }

  async getRecord(id: string): Promise<FinanceRecord | null> {
    const { data, error } = await supabaseAdmin()
      .from("finance_records")
      .select("*")
      .eq("id", id)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return data ? normalizeRecord(data as FinanceRecord) : null;
  }

  async createRecord(data: CreateRecordInput): Promise<FinanceRecord> {
    // Reuse the same validation + combined-total rule as local mode.
    const built = buildRecord(data);
    const { id, created_at, updated_at, ...insert } = built;
    void id;
    void created_at;
    void updated_at;
    const sb = supabaseAdmin();
    let { data: row, error } = await sb
      .from("finance_records")
      .insert(insert)
      .select("*")
      .single();
    if (error && isMissingColumnError(error)) {
      // The booking-detail columns are not on this database yet (fields
      // SQL not run) — save the record without them rather than fail.
      ({ data: row, error } = await sb
        .from("finance_records")
        .insert(legacyRecordSubset(insert as Record<string, unknown>))
        .select("*")
        .single());
    }
    if (error) throw new Error(error.message);
    return normalizeRecord(row as FinanceRecord);
  }

  async updateRecordDueDate(
    id: string,
    next_payment_date: string | null,
  ): Promise<FinanceRecord> {
    const { data: row, error } = await supabaseAdmin()
      .from("finance_records")
      .update({
        next_payment_date: next_payment_date || null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", id)
      .select("*")
      .single();
    if (error) throw new Error(error.message);
    return row as FinanceRecord;
  }

  async deleteRecord(id: string): Promise<void> {
    const sb = supabaseAdmin();
    const record = await this.getRecord(id);
    if (!record) throw new Error("Record not found.");
    const payments = await this.listPayments(id);
    if (sumActivePayments(payments) > 0) {
      throw new Error(
        "This record has received payments. Void the payments first, then delete the record.",
      );
    }
    const vendorPayments = await this.listVendorPayments(id);
    if (sumActiveVendorPayments(vendorPayments) > 0) {
      throw new Error(
        "This record has vendor payments. Void the vendor payments first, then delete the record.",
      );
    }
    // Only voided payments can remain — remove them first, then the
    // record (no reliance on a DB cascade).
    const { error: payError } = await sb
      .from("payments")
      .delete()
      .eq("finance_record_id", id);
    if (payError) throw new Error(payError.message);
    const { error: vendorPayError } = await sb
      .from("vendor_payments")
      .delete()
      .eq("finance_record_id", id);
    if (vendorPayError) throw new Error(vendorPayError.message);
    const { error } = await sb.from("finance_records").delete().eq("id", id);
    if (error) throw new Error(error.message);
  }

  async updateRecord(
    id: string,
    data: {
      customer_id?: string;
      tour_name?: string | null;
      total_amount?: number;
      umrah_amount?: number | null;
      ticket_amount?: number | null;
      next_payment_date?: string | null;
      vendor_id?: string | null;
      vendor_reference?: string | null;
      vendor_cost?: number | null;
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
    },
  ): Promise<FinanceRecord> {
    const record = await this.getRecord(id);
    if (!record) throw new Error("Record not found.");
    const payments = await this.listPayments(id);
    const received = sumActivePayments(payments);
    let total = record.total_amount;
    const patch: Record<string, unknown> = {};
    if (record.type === "combined") {
      const umrah = data.umrah_amount ?? record.umrah_amount ?? 0;
      const ticket = data.ticket_amount ?? record.ticket_amount ?? 0;
      if (umrah < 0 || ticket < 0)
        throw new Error("Amounts cannot be negative.");
      total = umrah + ticket;
      if (total <= 0)
        throw new Error("Combined total must be more than zero.");
      patch.umrah_amount = umrah;
      patch.ticket_amount = ticket;
    } else if (data.total_amount !== undefined) {
      if (data.total_amount <= 0)
        throw new Error("Total amount must be more than zero.");
      total = data.total_amount;
    }
    if (total < received) {
      throw new Error(
        `Total cannot be less than the amount already received (PKR ${Math.round(received).toLocaleString("en-PK")}). Void a payment first if the total is wrong.`,
      );
    }
    patch.total_amount = total;
    if (data.customer_id) patch.customer_id = data.customer_id;
    if (data.tour_name !== undefined)
      patch.tour_name = data.tour_name?.trim() || null;
    if (data.next_payment_date !== undefined)
      patch.next_payment_date = data.next_payment_date || null;
    // Vendor cost guard (mirrors the total/received guard): the new cost
    // may not be less than the amount already paid to the vendor, and it
    // may not be removed while vendor payments exist.
    const vendorPayments = await this.listVendorPayments(id);
    const vendorPaid = sumActiveVendorPayments(vendorPayments);
    const newVendorCost =
      data.vendor_cost !== undefined
        ? data.vendor_cost
        : record.vendor_cost;
    if (newVendorCost !== null && newVendorCost !== undefined) {
      if (newVendorCost < 0)
        throw new Error("Vendor cost cannot be negative.");
      if (newVendorCost < vendorPaid) {
        throw new Error(
          `Vendor cost cannot be less than the amount already paid to the vendor (PKR ${Math.round(vendorPaid).toLocaleString("en-PK")}). Void a vendor payment first if the vendor cost is wrong.`,
        );
      }
    } else if (vendorPaid > 0) {
      throw new Error(
        "This record has vendor payments. Void the vendor payments first, then remove the vendor cost.",
      );
    }
    // The vendor may not change while ACTIVE vendor payments exist — those
    // payments belong to the vendor on the record. Voided payments do not
    // block the change (they carry no money).
    if (
      data.vendor_id !== undefined &&
      data.vendor_id !== record.vendor_id &&
      vendorPaid > 0
    ) {
      throw new Error(
        "This record has vendor payments. Void the vendor payments first, then change the vendor.",
      );
    }
    if (data.vendor_id !== undefined)
      patch.vendor_id = data.vendor_id || null;
    if (data.vendor_reference !== undefined)
      patch.vendor_reference = data.vendor_reference?.trim() || null;
    if (data.vendor_cost !== undefined)
      patch.vendor_cost = data.vendor_cost;
    // Booking details: applied only when sent.
    if (data.passenger_name !== undefined)
      patch.passenger_name = data.passenger_name?.trim() || null;
    if (data.pnr_no !== undefined) patch.pnr_no = data.pnr_no?.trim() || null;
    if (data.ticket_no !== undefined)
      patch.ticket_no = data.ticket_no?.trim() || null;
    if (data.sector !== undefined) patch.sector = data.sector?.trim() || null;
    if (data.airline !== undefined)
      patch.airline = data.airline?.trim() || null;
    if (data.adults !== undefined) patch.adults = data.adults;
    if (data.children !== undefined) patch.children = data.children;
    if (data.infants !== undefined) patch.infants = data.infants;
    if (data.total_passengers !== undefined)
      patch.total_passengers = data.total_passengers;
    if (data.package_duration !== undefined)
      patch.package_duration = data.package_duration?.trim() || null;
    if (data.transport !== undefined)
      patch.transport = data.transport?.trim() || null;
    if (data.makkah_hotel !== undefined)
      patch.makkah_hotel = data.makkah_hotel?.trim() || null;
    if (data.madina_hotel !== undefined)
      patch.madina_hotel = data.madina_hotel?.trim() || null;
    if (data.travel_date !== undefined)
      patch.travel_date = data.travel_date || null;
    if (data.flight_date !== undefined)
      patch.flight_date = data.flight_date || null;
    if (data.return_date !== undefined)
      patch.return_date = data.return_date || null;
    if (data.date_type !== undefined) patch.date_type = data.date_type;
    if (data.country !== undefined)
      patch.country = data.country?.trim() || null;
    patch.updated_at = new Date().toISOString();
    const sb = supabaseAdmin();
    let { data: row, error } = await sb
      .from("finance_records")
      .update(patch)
      .eq("id", id)
      .select("*")
      .single();
    if (error && isMissingColumnError(error)) {
      // Booking-detail columns not on this database yet — save the rest.
      ({ data: row, error } = await sb
        .from("finance_records")
        .update(legacyRecordSubset(patch))
        .eq("id", id)
        .select("*")
        .single());
    }
    if (error) throw new Error(error.message);
    await this.syncStatus(id);
    return (await this.getRecord(id)) ?? normalizeRecord(row as FinanceRecord);
  }

  async listPayments(recordId?: string): Promise<Payment[]> {
    let q = supabaseAdmin()
      .from("payments")
      .select("*")
      .order("payment_date", { ascending: false })
      .order("created_at", { ascending: false });
    if (recordId) q = q.eq("finance_record_id", recordId);
    const { data, error } = await q;
    if (error) throw new Error(error.message);
    return (data ?? []) as Payment[];
  }

  async addPayment(data: AddPaymentInput): Promise<Payment> {
    const sb = supabaseAdmin();
    const record = await this.getRecord(data.finance_record_id);
    if (!record) throw new Error("Record not found.");
    const existing = await this.listPayments(record.id);
    assertPaymentAllowed(record, existing, data.amount);
    const { data: row, error } = await sb
      .from("payments")
      .insert({
        finance_record_id: record.id,
        amount: data.amount,
        payment_date: data.payment_date,
        method: data.method ?? null,
        reference: data.reference?.trim() || null,
        note: data.note?.trim() || null,
        status: "active",
      })
      .select("*")
      .single();
    if (error) throw new Error(error.message);
    await this.syncStatus(record.id);
    return row as Payment;
  }

  async voidPayment(id: string, reason: string): Promise<Payment> {
    if (!reason.trim())
      throw new Error("A reason is required to void a payment.");
    const { data: existing, error: readError } = await supabaseAdmin()
      .from("payments")
      .select("*")
      .eq("id", id)
      .maybeSingle();
    if (readError) throw new Error(readError.message);
    if (!existing) throw new Error("Payment not found.");
    if ((existing as Payment).status === "voided")
      throw new Error("This payment is already voided.");
    const { data: row, error } = await supabaseAdmin()
      .from("payments")
      .update({
        status: "voided",
        void_reason: reason.trim(),
        voided_at: new Date().toISOString(),
      })
      .eq("id", id)
      .select("*")
      .single();
    if (error) throw new Error(error.message);
    await this.syncStatus((row as Payment).finance_record_id);
    return row as Payment;
  }

  async listVendors(): Promise<Vendor[]> {
    const { data, error } = await supabaseAdmin()
      .from("vendors")
      .select("*")
      .order("name", { ascending: true });
    if (error) throw new Error(error.message);
    return ((data ?? []) as Vendor[]).map(normalizeVendor);
  }

  async getVendor(id: string): Promise<Vendor | null> {
    const { data, error } = await supabaseAdmin()
      .from("vendors")
      .select("*")
      .eq("id", id)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return data ? normalizeVendor(data as Vendor) : null;
  }

  async createVendor(data: {
    name: string;
    company_name?: string | null;
    phone?: string | null;
    email?: string | null;
    city?: string | null;
    mobile?: string | null;
    office_address?: string | null;
  }): Promise<Vendor> {
    const sb = supabaseAdmin();
    const insert = {
      name: data.name.trim(),
      company_name: data.company_name?.trim() || null,
      phone: data.phone?.trim() || null,
      email: data.email?.trim() || null,
      city: data.city?.trim() || null,
      mobile: data.mobile?.trim() || null,
      office_address: data.office_address?.trim() || null,
    };
    let { data: row, error } = await sb
      .from("vendors")
      .insert(insert)
      .select("*")
      .single();
    if (error && isMissingColumnError(error)) {
      // Contact-detail columns not on this database yet — save the rest.
      const { email, city, mobile, office_address, ...legacy } = insert;
      void email;
      void city;
      void mobile;
      void office_address;
      ({ data: row, error } = await sb
        .from("vendors")
        .insert(legacy)
        .select("*")
        .single());
    }
    if (error) throw new Error(error.message);
    return normalizeVendor(row as Vendor);
  }

  async deleteVendor(id: string): Promise<void> {
    const sb = supabaseAdmin();
    const vendor = await this.getVendor(id);
    if (!vendor) throw new Error("Vendor not found.");
    const { data: records, error: readError } = await sb
      .from("finance_records")
      .select("id")
      .eq("vendor_id", id)
      .limit(1);
    if (readError) throw new Error(readError.message);
    if ((records ?? []).length > 0) {
      throw new Error(
        "This vendor has finance records. Delete those records first.",
      );
    }
    const { error } = await sb.from("vendors").delete().eq("id", id);
    if (error) throw new Error(error.message);
  }

  async updateVendor(
    id: string,
    data: {
      name: string;
      company_name?: string | null;
      phone?: string | null;
      email?: string | null;
      city?: string | null;
      mobile?: string | null;
      office_address?: string | null;
    },
  ): Promise<Vendor> {
    const sb = supabaseAdmin();
    const patch = {
      name: data.name.trim(),
      company_name: data.company_name?.trim() || null,
      phone: data.phone?.trim() || null,
      email: data.email?.trim() || null,
      city: data.city?.trim() || null,
      mobile: data.mobile?.trim() || null,
      office_address: data.office_address?.trim() || null,
      updated_at: new Date().toISOString(),
    };
    let { data: row, error } = await sb
      .from("vendors")
      .update(patch)
      .eq("id", id)
      .select("*")
      .single();
    if (error && isMissingColumnError(error)) {
      const { email, city, mobile, office_address, ...legacy } = patch;
      void email;
      void city;
      void mobile;
      void office_address;
      ({ data: row, error } = await sb
        .from("vendors")
        .update(legacy)
        .eq("id", id)
        .select("*")
        .single());
    }
    if (error) throw new Error(error.message);
    return normalizeVendor(row as Vendor);
  }

  async listVendorPayments(recordId?: string): Promise<VendorPayment[]> {
    let q = supabaseAdmin()
      .from("vendor_payments")
      .select("*")
      .order("payment_date", { ascending: false })
      .order("created_at", { ascending: false });
    if (recordId) q = q.eq("finance_record_id", recordId);
    const { data, error } = await q;
    if (error) throw new Error(error.message);
    return (data ?? []) as VendorPayment[];
  }

  async listVendorPaymentsByVendor(
    vendorId: string,
  ): Promise<VendorPayment[]> {
    const { data, error } = await supabaseAdmin()
      .from("vendor_payments")
      .select("*")
      .eq("vendor_id", vendorId)
      .order("payment_date", { ascending: false })
      .order("created_at", { ascending: false });
    if (error) throw new Error(error.message);
    return (data ?? []) as VendorPayment[];
  }

  async addVendorPayment(
    data: AddVendorPaymentInput,
  ): Promise<VendorPayment> {
    const sb = supabaseAdmin();
    const record = await this.getRecord(data.finance_record_id);
    if (!record) throw new Error("Record not found.");
    if (!record.vendor_id)
      throw new Error(
        "This record has no vendor. Add a vendor to the record first.",
      );
    if (record.vendor_cost == null)
      throw new Error(
        "This record has no vendor cost. Add a vendor cost to the record first.",
      );
    const existing = await this.listVendorPayments(record.id);
    assertVendorPaymentAllowed(record, existing, data.amount);
    const { data: row, error } = await sb
      .from("vendor_payments")
      .insert({
        finance_record_id: record.id,
        vendor_id: record.vendor_id,
        amount: data.amount,
        payment_date: data.payment_date,
        method: data.method ?? null,
        reference: data.reference?.trim() || null,
        note: data.note?.trim() || null,
        status: "active",
      })
      .select("*")
      .single();
    if (error) throw new Error(error.message);
    return row as VendorPayment;
  }

  async voidVendorPayment(
    id: string,
    reason: string,
  ): Promise<VendorPayment> {
    if (!reason.trim())
      throw new Error("A reason is required to void a vendor payment.");
    const { data: existing, error: readError } = await supabaseAdmin()
      .from("vendor_payments")
      .select("*")
      .eq("id", id)
      .maybeSingle();
    if (readError) throw new Error(readError.message);
    if (!existing) throw new Error("Vendor payment not found.");
    if ((existing as VendorPayment).status === "voided")
      throw new Error("This vendor payment is already voided.");
    const { data: row, error } = await supabaseAdmin()
      .from("vendor_payments")
      .update({
        status: "voided",
        void_reason: reason.trim(),
        voided_at: new Date().toISOString(),
      })
      .eq("id", id)
      .select("*")
      .single();
    if (error) throw new Error(error.message);
    return row as VendorPayment;
  }

  /** 'paid' when the remaining balance is zero, 'open' otherwise. */
  private async syncStatus(recordId: string): Promise<void> {
    const record = await this.getRecord(recordId);
    if (!record) return;
    const payments = await this.listPayments(recordId);
    const remaining = record.total_amount - sumActivePayments(payments);
    const { error } = await supabaseAdmin()
      .from("finance_records")
      .update({
        status: remaining === 0 ? "paid" : "open",
        updated_at: new Date().toISOString(),
      })
      .eq("id", recordId);
    if (error) throw new Error(error.message);
  }

  async listExpenses(): Promise<Expense[]> {
    const { data, error } = await supabaseAdmin()
      .from("expenses")
      .select("*")
      .order("expense_date", { ascending: false })
      .order("created_at", { ascending: false });
    if (error) throw new Error(error.message);
    return (data ?? []) as Expense[];
  }

  async addExpense(data: AddExpenseInput): Promise<Expense> {
    const { data: row, error } = await supabaseAdmin()
      .from("expenses")
      .insert({
        name: data.name.trim(),
        amount: data.amount,
        expense_date: data.expense_date,
        category: data.category,
        description: data.description?.trim() || null,
      })
      .select("*")
      .single();
    if (error) throw new Error(error.message);
    return row as Expense;
  }

  async deleteExpense(id: string): Promise<void> {
    const { error } = await supabaseAdmin()
      .from("expenses")
      .delete()
      .eq("id", id);
    if (error) throw new Error(error.message);
  }

  async updateExpense(id: string, data: AddExpenseInput): Promise<Expense> {
    const { data: row, error } = await supabaseAdmin()
      .from("expenses")
      .update({
        name: data.name.trim(),
        amount: data.amount,
        expense_date: data.expense_date,
        category: data.category,
        description: data.description?.trim() || null,
      })
      .eq("id", id)
      .select("*")
      .single();
    if (error) throw new Error(error.message);
    return row as Expense;
  }

  async listProfiles(): Promise<Profile[]> {
    const { data, error } = await supabaseAdmin()
      .from("profiles")
      .select("*");
    if (error) throw new Error(error.message);
    return (data ?? []) as Profile[];
  }
}
