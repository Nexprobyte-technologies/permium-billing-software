import { handleLocalRequest } from './localBackend';
import type {
  BusinessWorkspace,
  Invoice,
  PaymentMethod,
  PaymentRecord,
  Product,
  PublicUser,
  Purchase,
  PurchaseKind,
  Quotation,
  QuotationStatus,
  RecurringFrequency,
  RecurringInvoice,
  RecurringRunLog,
  RoleName,
  Supplier,
  Customer,
  Expense,
  HeldBill,
  InvoiceLine,
  BusinessProfile,
} from '../types';

let inMemoryToken: string | null = null;
let inMemoryRole: RoleName = 'Owner';

export function getSessionToken(): string | null {
  return inMemoryToken;
}

export function setSessionToken(token: string | null): void {
  inMemoryToken = token;
}

export function getActiveRole(): RoleName {
  return inMemoryRole;
}

export function setActiveRole(role: RoleName): void {
  inMemoryRole = role;
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (!headers.has('Content-Type') && init.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (inMemoryToken) {
    headers.set('Authorization', `Bearer ${inMemoryToken}`);
    headers.set('x-workspace-role', inMemoryRole);
  }

  const method = (init.method || 'GET').toUpperCase();
  const parseBody = (): Record<string, unknown> => {
    if (typeof init.body !== 'string' || !init.body) return {};
    try {
      return JSON.parse(init.body) as Record<string, unknown>;
    } catch {
      return {};
    }
  };
  const local = (): T =>
    handleLocalRequest<T>(path, method, parseBody(), inMemoryToken, inMemoryRole);

  let res: Response;
  try {
    res = await fetch(path, { ...init, headers });
  } catch {
    return local();
  }

  const contentType = res.headers.get('content-type') || '';
  if (!contentType.toLowerCase().includes('application/json')) {
    return local();
  }

  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const message = typeof data.error === 'string' ? data.error : `Request failed (${res.status})`;
    throw new Error(message);
  }
  return data as T;
}

export const api = {
  signup(payload: {
    name: string;
    businessName: string;
    mobile: string;
    email: string;
    password: string;
  }) {
    return request<{
      token: string;
      role: RoleName;
      user: PublicUser;
      businesses: BusinessWorkspace[];
    }>('/api/auth/signup', { method: 'POST', body: JSON.stringify(payload) });
  },

  login(payload: { email: string; password: string }) {
    return request<{
      token: string;
      role: RoleName;
      user: PublicUser;
      businesses: BusinessWorkspace[];
    }>('/api/auth/login', { method: 'POST', body: JSON.stringify(payload) });
  },

  me() {
    return request<{ user: PublicUser; role: RoleName; businesses: BusinessWorkspace[] }>(
      '/api/auth/me'
    );
  },

  logout() {
    return request<{ ok: true }>('/api/auth/logout', { method: 'POST' });
  },

  setTwoFactor(enabled: boolean) {
    return request<{ user: PublicUser }>('/api/auth/2fa', {
      method: 'PATCH',
      body: JSON.stringify({ enabled }),
    });
  },

  createBusiness(payload: {
    brandName: string;
    owner: string;
    logo: string;
    taxMode: 'GST' | 'NON-GST';
    gstin: string;
    phone: string;
    email: string;
    address: string;
    state: string;
    invoicePrefix: string;
    currency: string;
    firstProduct?: {
      name: string;
      sku: string;
      hsn: string;
      buy: number;
      sell: number;
      gst: number;
      stock: number;
    } | null;
  }) {
    return request<{ business: BusinessWorkspace }>('/api/businesses', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  getBusiness(bizId: number) {
    return request<{ business: BusinessWorkspace }>(`/api/businesses/${bizId}`);
  },

  updateProfile(bizId: number, patch: Partial<BusinessProfile>) {
    return request<{ business: BusinessWorkspace }>(`/api/businesses/${bizId}/profile`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
  },

  addProduct(
    bizId: number,
    payload: {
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
      image?: string;
    }
  ) {
    return request<{ product: Product; business: BusinessWorkspace }>(
      `/api/businesses/${bizId}/products`,
      { method: 'POST', body: JSON.stringify(payload) }
    );
  },

  updateProduct(
    bizId: number,
    pid: number,
    payload: {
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
      image?: string;
    }
  ) {
    return request<{ product: Product; business: BusinessWorkspace }>(
      `/api/businesses/${bizId}/products/${pid}`,
      { method: 'PATCH', body: JSON.stringify(payload) }
    );
  },

  deleteProduct(bizId: number, pid: number) {
    return request<{ business: BusinessWorkspace }>(
      `/api/businesses/${bizId}/products/${pid}`,
      { method: 'DELETE' }
    );
  },

  importProducts(
    bizId: number,
    items: Array<{
      name: string;
      qty: number;
      buy: number;
      sell: number;
      gst: number;
      cat: string;
      barcode: string;
    }>
  ) {
    return request<{
      added: number;
      updated: number;
      duplicateNames: string[];
      business: BusinessWorkspace;
    }>(`/api/businesses/${bizId}/products/import`, {
      method: 'POST',
      body: JSON.stringify({ items }),
    });
  },

  generateAllBarcodes(bizId: number) {
    return request<{ generated: number; business: BusinessWorkspace }>(
      `/api/businesses/${bizId}/products/generate-barcodes`,
      { method: 'POST' }
    );
  },

  adjustStock(bizId: number, pid: number, delta: number) {
    return request<{ product: Product; business: BusinessWorkspace }>(
      `/api/businesses/${bizId}/products/${pid}/adjust-stock`,
      { method: 'POST', body: JSON.stringify({ delta }) }
    );
  },

  addCustomer(
    bizId: number,
    payload: { name: string; phone: string; city: string; gstin: string; credit: number }
  ) {
    return request<{ customer: Customer; business: BusinessWorkspace }>(
      `/api/businesses/${bizId}/customers`,
      { method: 'POST', body: JSON.stringify(payload) }
    );
  },

  collectCustomerDue(
    bizId: number,
    cid: number,
    payload: { amount?: number; method?: PaymentMethod; reference?: string; notes?: string }
  ) {
    return request<{ customer: Customer; business: BusinessWorkspace }>(
      `/api/businesses/${bizId}/customers/${cid}/collect`,
      { method: 'POST', body: JSON.stringify(payload) }
    );
  },

  addSupplier(
    bizId: number,
    payload: { name: string; phone: string; city: string; gstin: string }
  ) {
    return request<{ supplier: Supplier; business: BusinessWorkspace }>(
      `/api/businesses/${bizId}/suppliers`,
      { method: 'POST', body: JSON.stringify(payload) }
    );
  },

  settleSupplierDue(
    bizId: number,
    sid: number,
    payload: { amount?: number; method?: PaymentMethod; reference?: string; notes?: string }
  ) {
    return request<{ supplier: Supplier; business: BusinessWorkspace }>(
      `/api/businesses/${bizId}/suppliers/${sid}/settle`,
      { method: 'POST', body: JSON.stringify(payload) }
    );
  },

  addPurchase(
    bizId: number,
    payload: {
      supplierId: number;
      productId: number;
      qty: number;
      rate: string;
      kind: PurchaseKind;
      paid: string;
    }
  ) {
    return request<{ purchase: Purchase; business: BusinessWorkspace }>(
      `/api/businesses/${bizId}/purchases`,
      { method: 'POST', body: JSON.stringify(payload) }
    );
  },

  addExpense(bizId: number, payload: { label: string; cat: string; amount: number; date?: string }) {
    return request<{ expense: Expense; business: BusinessWorkspace }>(
      `/api/businesses/${bizId}/expenses`,
      { method: 'POST', body: JSON.stringify(payload) }
    );
  },

  deleteExpense(bizId: number, eid: number) {
    return request<{ business: BusinessWorkspace }>(
      `/api/businesses/${bizId}/expenses/${eid}`,
      { method: 'DELETE' }
    );
  },

  createInvoice(
    bizId: number,
    payload: {
      type: string;
      customerId?: number;
      lines: InvoiceLine[];
      inter: boolean;
      inclusive: boolean;
      invDiscPct: number;
      invDiscAmt: number;
      method: PaymentMethod;
      paidAmount?: number;
      dueDate?: string;
      notes?: string;
    }
  ) {
    return request<{ invoice: Invoice; business: BusinessWorkspace }>(
      `/api/businesses/${bizId}/invoices`,
      { method: 'POST', body: JSON.stringify(payload) }
    );
  },

  holdBill(
    bizId: number,
    payload: { lines: InvoiceLine[]; type: string; custId: number; customer: string }
  ) {
    return request<{ heldBill: HeldBill; business: BusinessWorkspace }>(
      `/api/businesses/${bizId}/held-bills`,
      { method: 'POST', body: JSON.stringify(payload) }
    );
  },

  deleteHeldBill(bizId: number, hid: number) {
    return request<{ business: BusinessWorkspace }>(
      `/api/businesses/${bizId}/held-bills/${hid}`,
      { method: 'DELETE' }
    );
  },

  createQuotation(
    bizId: number,
    payload: {
      type: string;
      customerId: number;
      lines: InvoiceLine[];
      inter: boolean;
      inclusive: boolean;
      invDiscPct: number;
      invDiscAmt: number;
    }
  ) {
    return request<{ quote: Quotation; business: BusinessWorkspace }>(
      `/api/businesses/${bizId}/quotes`,
      { method: 'POST', body: JSON.stringify(payload) }
    );
  },

  updateQuoteStatus(bizId: number, qid: number, status: QuotationStatus) {
    return request<{ quote: Quotation; business: BusinessWorkspace }>(
      `/api/businesses/${bizId}/quotes/${qid}/status`,
      { method: 'PATCH', body: JSON.stringify({ status }) }
    );
  },

  convertQuote(bizId: number, qid: number) {
    return request<{ invoice: Invoice; quote: Quotation; business: BusinessWorkspace }>(
      `/api/businesses/${bizId}/quotes/${qid}/convert`,
      { method: 'POST' }
    );
  },

  createRecurring(
    bizId: number,
    payload: {
      title: string;
      customerId?: number;
      invoiceType: string;
      lines: InvoiceLine[];
      inter: boolean;
      inclusive: boolean;
      frequency: RecurringFrequency;
      startDate: string;
      nextRunDate: string;
      dueDays: number;
      autoIssue: boolean;
    }
  ) {
    return request<{ schedule: RecurringInvoice; business: BusinessWorkspace }>(
      `/api/businesses/${bizId}/recurring`,
      { method: 'POST', body: JSON.stringify(payload) }
    );
  },

  updateRecurring(
    bizId: number,
    rid: number,
    patch: { status?: 'Active' | 'Paused'; autoIssue?: boolean; frequency?: RecurringFrequency; nextRunDate?: string }
  ) {
    return request<{ schedule: RecurringInvoice; business: BusinessWorkspace }>(
      `/api/businesses/${bizId}/recurring/${rid}`,
      { method: 'PATCH', body: JSON.stringify(patch) }
    );
  },

  deleteRecurring(bizId: number, rid: number) {
    return request<{ business: BusinessWorkspace }>(
      `/api/businesses/${bizId}/recurring/${rid}`,
      { method: 'DELETE' }
    );
  },

  runRecurringNow(bizId: number, rid: number) {
    return request<{ invoice: Invoice; log: RecurringRunLog; business: BusinessWorkspace }>(
      `/api/businesses/${bizId}/recurring/${rid}/run`,
      { method: 'POST' }
    );
  },

  processDueRecurring(bizId: number) {
    return request<{ executed: number; logs: RecurringRunLog[]; business: BusinessWorkspace }>(
      `/api/businesses/${bizId}/recurring/process-due`,
      { method: 'POST' }
    );
  },

  recordPayment(
    bizId: number,
    payload: {
      direction: 'Inbound' | 'Outbound';
      invoiceId?: number;
      purchaseId?: number;
      partyId?: number;
      partyName?: string;
      amount: number;
      method: PaymentMethod;
      reference: string;
      notes: string;
      paidAt: string;
    }
  ) {
    return request<{ payment: PaymentRecord; business: BusinessWorkspace }>(
      `/api/businesses/${bizId}/payments`,
      { method: 'POST', body: JSON.stringify(payload) }
    );
  },
};
