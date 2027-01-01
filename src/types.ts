import type { HardwareSettings } from '../server/hardware.ts';
export type {
  HardwareSettings,
  PrinterProfile,
  PrinterConnectionType,
  PrinterRole,
  ScannerProfile,
  ScannerMode,
  ScannerSuffix,
} from '../server/hardware.ts';

export type RoleName = 'Owner' | 'Manager' | 'Cashier' | 'Accountant';

export type PermissionKey =
  | 'createBills'
  | 'editInventory'
  | 'viewReports'
  | 'managePurchases'
  | 'gstReports';

export type RolePermissionsMatrix = Record<RoleName, Record<PermissionKey, boolean>>;

export type TaxMode = 'GST' | 'NON-GST';

export type InvoiceTemplateName =
  | 'Premium Gradient'
  | 'Classic A4'
  | 'Minimal'
  | 'Thermal 80mm'
  | 'Thermal 58mm';

export type QuotationStatus = 'Sent' | 'Viewed' | 'Accepted' | 'Rejected';
export type PurchaseKind = 'Purchase Invoice' | 'Purchase Order' | 'Purchase Return';
export type RecurringFrequency = 'Daily' | 'Weekly' | 'Monthly' | 'Quarterly' | 'Yearly';
export type RecurringStatus = 'Active' | 'Paused';
export type PaymentDirection = 'Inbound' | 'Outbound';
export type PaymentRecordStatus = 'Settled' | 'Partial';
export type InvoiceStatus = 'Paid' | 'Partial' | 'Due' | 'Overdue';
export type PaymentMethod = 'Cash' | 'UPI' | 'Card' | 'Bank Transfer' | 'Credit';

export type ViewId =
  | 'dashboard'
  | 'billing'
  | 'manual-billing'
  | 'quotations'
  | 'automated'
  | 'payments'
  | 'inventory'
  | 'purchase'
  | 'customers'
  | 'finance'
  | 'gst'
  | 'ai'
  | 'hardware'
  | 'diagnostics'
  | 'settings';

export interface PublicUser {
  id: number;
  name: string;
  businessName: string;
  mobile: string;
  email: string;
  twoFactorEnabled: boolean;
  createdAt: string;
}

export interface BusinessProfile {
  id: number;
  ownerUserId: number;
  brandName: string;
  logo: string;
  taxMode: TaxMode;
  gstin: string;
  phone: string;
  email: string;
  address: string;
  state: string;
  invoicePrefix: string;
  currency: string;
  accent: string;
  active: boolean;
  owner: string;
  city: string;
  users: number;
  invoiceTemplate: InvoiceTemplateName;
  rolePermissions: RolePermissionsMatrix;
  hardware?: HardwareSettings;
}

export interface Product {
  id: number;
  name: string;
  sku: string;
  barcode: string;
  altBarcodes?: string[];
  hsn: string;
  cat: string;
  buy: number;
  sell: number;
  gst: number;
  stock: number;
  reorder: number;
  sold30: number;
  lastSoldDays: number;
  unit: string;
  image?: string;
}

export interface Customer {
  id: number;
  name: string;
  phone: string;
  city: string;
  gstin: string;
  credit: number;
  due: number;
  lifetime: number;
  lastBuyDays: number;
  points: number;
}

export interface Supplier {
  id: number;
  name: string;
  phone: string;
  city: string;
  gstin: string;
  due: number;
  orders: number;
}

export interface InvoiceLine {
  pid: number;
  qty: number;
  rate: number;
  disc: number;
  gst?: number;
  name?: string;
  hsn?: string;
  sku?: string;
}

export type BillLine = InvoiceLine;

export interface ComputedInvoiceRow extends InvoiceLine {
  name: string;
  hsn: string;
  gst: number;
  gross: number;
  discAmt: number;
  taxable: number;
  tax: number;
  amount: number;
}

export interface Invoice {
  id: number;
  no: string;
  type: string;
  customerId?: number;
  customer: string;
  phone: string;
  date: string;
  dueDate: string;
  lines: InvoiceLine[];
  taxable: number;
  cgst: number;
  sgst: number;
  igst: number;
  total: number;
  paid: number;
  method: PaymentMethod;
  inter: boolean;
  inclusive?: boolean;
  status: InvoiceStatus;
  recurringId?: number;
  notes?: string;
}

export interface HeldBill {
  id: number;
  lines: InvoiceLine[];
  type: string;
  custId: number;
  customer: string;
  createdAt: string;
}

export interface Quotation {
  id: number;
  no: string;
  customerId?: number;
  customer: string;
  phone: string;
  date: string;
  expiry: string;
  status: QuotationStatus;
  lines: InvoiceLine[];
  total: number;
  margin: number;
  nonGst: boolean;
}

export interface Purchase {
  id: number;
  no: string;
  supplierId?: number;
  supplier: string;
  date: string;
  item: string;
  qty: number;
  amount: number;
  paid: number;
  kind: PurchaseKind;
}

export interface Expense {
  id: number;
  label: string;
  cat: string;
  date: string;
  amount: number;
}

export interface RecurringInvoice {
  id: number;
  title: string;
  customerId?: number;
  customerName: string;
  invoiceType: string;
  lines: InvoiceLine[];
  inter: boolean;
  inclusive: boolean;
  frequency: RecurringFrequency;
  startDate: string;
  nextRunDate: string;
  dueDays: number;
  autoIssue: boolean;
  status: RecurringStatus;
  lastRunDate?: string;
  runsCompleted: number;
}

export interface RecurringRunLog {
  id: number;
  recurringId: number;
  scheduleTitle: string;
  invoiceId: number;
  invoiceNo: string;
  customerName: string;
  amount: number;
  runDate: string;
  trigger: 'Auto' | 'Manual';
}

export interface PaymentRecord {
  id: number;
  direction: PaymentDirection;
  partyType: 'Customer' | 'Supplier';
  partyId?: number;
  partyName: string;
  invoiceId?: number;
  invoiceNo?: string;
  purchaseId?: number;
  purchaseNo?: string;
  amount: number;
  method: PaymentMethod;
  reference: string;
  notes: string;
  paidAt: string;
  dueDate?: string;
  status: PaymentRecordStatus;
}

export interface BusinessWorkspace {
  profile: BusinessProfile;
  products: Product[];
  customers: Customer[];
  suppliers: Supplier[];
  invoices: Invoice[];
  heldBills: HeldBill[];
  quotes: Quotation[];
  purchases: Purchase[];
  expenses: Expense[];
  recurringInvoices: RecurringInvoice[];
  recurringLogs: RecurringRunLog[];
  payments: PaymentRecord[];
}
