// Shared types for Smart View Travel.
// Field names match the SQL setup file (tt-travel-finance-setup.sql) exactly.

export type FinanceType = "ticket" | "umrah" | "combined" | "tour";

export type PaymentMethod = "Cash" | "Bank Transfer" | "Other";

export type ExpenseCategory =
  | "Office"
  | "Transport"
  | "Marketing"
  | "Staff"
  | "Other";

export const FINANCE_TYPES: FinanceType[] = [
  "ticket",
  "umrah",
  "combined",
  "tour",
];

export const FINANCE_TYPE_LABELS: Record<FinanceType, string> = {
  ticket: "Ticket",
  umrah: "Umrah",
  combined: "Umrah + Ticket",
  tour: "Tour",
};

export const PAYMENT_METHODS: PaymentMethod[] = [
  "Cash",
  "Bank Transfer",
  "Other",
];

/** Umrah date kind: a fixed group departure date, or a return-date package. */
export type DateType = "fixed" | "return";

export const DATE_TYPES: DateType[] = ["fixed", "return"];

export const DATE_TYPE_LABELS: Record<DateType, string> = {
  fixed: "Fixed date",
  return: "Return date",
};

export const EXPENSE_CATEGORIES: ExpenseCategory[] = [
  "Office",
  "Transport",
  "Marketing",
  "Staff",
  "Other",
];

export interface Customer {
  id: string;
  name: string;
  phone: string | null;
  cnic_passport: string | null;
  /** Idempotency key from the add form; one key = one entry (duplicate guard). */
  client_key?: string | null;
  created_at: string;
  updated_at: string;
}

export interface FinanceRecord {
  id: string;
  customer_id: string;
  type: FinanceType;
  /** Tour / city name. Only used when type = 'tour'. */
  tour_name: string | null;
  total_amount: number;
  /** The vendor this record was bought from, if any. */
  vendor_id: string | null;
  /** The vendor's reference number for this purchase. */
  vendor_reference: string | null;
  /** What the business paid (or owes) the vendor for this record. */
  vendor_cost: number | null;
  /** Umrah component. Only used when type = 'combined'. */
  umrah_amount: number | null;
  /** Ticket component. Only used when type = 'combined'. */
  ticket_amount: number | null;
  /** YYYY-MM-DD. One next payment date per record. */
  next_payment_date: string | null;
  // Booking details (added 2026-12-03, all optional). Which ones a form
  // shows depends on the record type; unused ones stay null.
  /** Passenger name. Used on combined records. */
  passenger_name: string | null;
  /** Airline PNR / booking reference. Ticket + combined. */
  pnr_no: string | null;
  /** Ticket number. Ticket only. */
  ticket_no: string | null;
  /** Route sector, e.g. "LHE-JED". Ticket + combined. */
  sector: string | null;
  /** Airline name. Ticket + combined. */
  airline: string | null;
  /** Passenger counts. Umrah, combined and tour. */
  adults: number | null;
  children: number | null;
  infants: number | null;
  /** Total passengers. Tour only. */
  total_passengers: number | null;
  /** Package length, e.g. "21 days". Umrah + combined. */
  package_duration: string | null;
  /** Ground transport, e.g. "Bus". Umrah only. */
  transport: string | null;
  /** Hotel names. Umrah + combined. */
  makkah_hotel: string | null;
  madina_hotel: string | null;
  /** YYYY-MM-DD travel dates. Umrah + combined. */
  travel_date: string | null;
  flight_date: string | null;
  return_date: string | null;
  /** Fixed date or return-date package. Umrah + combined. */
  date_type: DateType | null;
  /** Destination country. Tour only. */
  country: string | null;
  status: "open" | "paid";
  /** Idempotency key from the add form; one key = one entry (duplicate guard). */
  client_key?: string | null;
  created_at: string;
  updated_at: string;
}

export interface Payment {
  id: string;
  finance_record_id: string;
  amount: number;
  /** YYYY-MM-DD */
  payment_date: string;
  method: PaymentMethod | null;
  reference: string | null;
  note: string | null;
  status: "active" | "voided";
  void_reason: string | null;
  voided_at: string | null;
  /** Idempotency key from the add form; one key = one entry (duplicate guard). */
  client_key?: string | null;
  created_at: string;
}

export interface Expense {
  id: string;
  name: string;
  amount: number;
  /** YYYY-MM-DD */
  expense_date: string;
  category: ExpenseCategory;
  description: string | null;
  /** Idempotency key from the add form; one key = one entry (duplicate guard). */
  client_key?: string | null;
  created_at: string;
}

/** A vendor (supplier) the business buys tickets / packages from. */
export interface Vendor {
  id: string;
  name: string;
  company_name: string | null;
  phone: string | null;
  email: string | null;
  city: string | null;
  mobile: string | null;
  office_address: string | null;
  /** Idempotency key from the add form; one key = one entry (duplicate guard). */
  client_key?: string | null;
  created_at: string;
  updated_at: string;
}

/** A payment made to a vendor for a finance record's vendor cost. */
export interface VendorPayment {
  id: string;
  finance_record_id: string;
  vendor_id: string;
  amount: number;
  /** YYYY-MM-DD */
  payment_date: string;
  method: PaymentMethod | null;
  reference: string | null;
  note: string | null;
  status: "active" | "voided";
  void_reason: string | null;
  voided_at: string | null;
  /** Idempotency key from the add form; one key = one entry (duplicate guard). */
  client_key?: string | null;
  created_at: string;
}

/** Where opening capital sits. */
export type OpeningAccount = "Cash" | "Bank";

export const OPENING_ACCOUNTS: OpeningAccount[] = ["Cash", "Bank"];

/**
 * Opening balance: capital the owner put into the business before
 * starting entries (e.g. PKR 500,000). It is starting cash, NOT income:
 * it counts in the cash balance and never in profit.
 */
export interface OpeningBalance {
  id: string;
  amount: number;
  /** YYYY-MM-DD */
  balance_date: string;
  account: OpeningAccount;
  note: string | null;
  /** Idempotency key from the add form; one key = one entry (duplicate guard). */
  client_key?: string | null;
  created_at: string;
  updated_at: string;
}

export interface Profile {
  id: string;
  email: string;
  display_name: string | null;
  created_at: string;
}

/** A finance record joined with its customer, payments and computed figures. */
export interface RecordWithTotals extends FinanceRecord {
  customer: Customer;
  payments: Payment[];
  received: number;
  pending: number;
  /** The vendor this record was bought from, if any. */
  vendor: Vendor | null;
  /** Active vendor payments made for this record. */
  vendorPaid: number;
  /** Still owed to the vendor for this record (never negative). */
  vendorPending: number;
  /** total_amount − vendor_cost when a vendor cost exists, else null. */
  vendorProfit: number | null;
}

export interface TypeTotals {
  received: number;
  pending: number;
  count: number;
}

export interface Totals {
  totalReceived: number;
  totalPending: number;
  totalExpenses: number;
  /** Active vendor payments in the period (counted as expense in P&L). */
  totalVendorPayments: number;
  profit: number;
  byType: Record<FinanceType, TypeTotals>;
}

/** Cash position (all time). Opening capital is in cash, never in profit. */
export interface CashSummary {
  openingBalance: number;
  cashIn: number;
  cashOut: number;
  /** openingBalance + cashIn - cashOut */
  cashBalance: number;
}

export interface ReminderItem {
  record: FinanceRecord;
  customer: Customer;
  pending: number;
  next_payment_date: string;
  overdue: boolean;
  /** Days from today to the due date. Negative when overdue. */
  dueInDays: number;
}
