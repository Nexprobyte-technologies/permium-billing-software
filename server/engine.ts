import type {
  BusinessWorkspace,
  Invoice,
  InvoiceLine,
  InvoiceStatus,
  PaymentMethod,
  PaymentRecord,
  Product,
  RecurringFrequency,
  RecurringInvoice,
  RecurringRunLog,
  StoreData,
} from './types.ts';

function allocateId(store: StoreData): number {
  const id = store.nextRecordId;
  store.nextRecordId += 1;
  return id;
}

export const NON_STOCK_DOC_TYPES = new Set([
  'Quotation / Estimate',
  'Proforma Invoice',
  'Sales Order',
  'Delivery Challan',
]);

export function todayIso(offsetDays = 0): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + offsetDays);
  return d.toISOString().slice(0, 10);
}

export function addDaysIso(isoDate: string, days: number): string {
  const base = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(base.getTime())) {
    return todayIso(days);
  }
  base.setUTCDate(base.getUTCDate() + days);
  return base.toISOString().slice(0, 10);
}

export function advanceFrequencyDate(isoDate: string, frequency: RecurringFrequency): string {
  const base = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(base.getTime())) {
    return todayIso(1);
  }
  switch (frequency) {
    case 'Daily':
      base.setUTCDate(base.getUTCDate() + 1);
      break;
    case 'Weekly':
      base.setUTCDate(base.getUTCDate() + 7);
      break;
    case 'Monthly':
      base.setUTCMonth(base.getUTCMonth() + 1);
      break;
    case 'Quarterly':
      base.setUTCMonth(base.getUTCMonth() + 3);
      break;
    case 'Yearly':
      base.setUTCFullYear(base.getUTCFullYear() + 1);
      break;
  }
  return base.toISOString().slice(0, 10);
}

export function ean13CheckDigit(firstTwelve: string): string {
  let sum = 0;
  for (let i = 0; i < 12; i += 1) {
    const digit = Number(firstTwelve[i]) || 0;
    sum += digit * (i % 2 === 0 ? 1 : 3);
  }
  return String((10 - (sum % 10)) % 10);
}

export function generateUniqueBarcode(existingCodes: string[]): string {
  const set = new Set(existingCodes.filter(Boolean));
  for (let attempt = 0; attempt < 120; attempt += 1) {
    let body = '89';
    for (let i = 0; i < 10; i += 1) {
      body += String(Math.floor(Math.random() * 10));
    }
    const candidate = body + ean13CheckDigit(body);
    if (!set.has(candidate)) {
      return candidate;
    }
  }
  const fallback = `89${String(Date.now()).slice(-10)}`.slice(0, 12);
  return fallback + ean13CheckDigit(fallback);
}

export function isNonGstType(docType: string): boolean {
  return docType.includes('Non-GST') || docType === 'Cash Memo Non-GST';
}

export interface CalculatedTotals {
  rows: Array<
    InvoiceLine & {
      name: string;
      hsn: string;
      gross: number;
      discAmt: number;
      taxable: number;
      tax: number;
      amount: number;
    }
  >;
  gross: number;
  itemDisc: number;
  invDisc: number;
  taxable: number;
  tax: number;
  cgst: number;
  sgst: number;
  igst: number;
  roundOff: number;
  total: number;
}

export function computeInvoiceTotals(
  lines: InvoiceLine[],
  products: Product[],
  opts: {
    inter: boolean;
    inclusive: boolean;
    invDiscPct: number;
    invDiscAmt: number;
    isNonGst: boolean;
  },
): CalculatedTotals {
  let taxableSum = 0;
  let taxSum = 0;
  let grossSum = 0;
  let itemDiscSum = 0;

  const rows = lines.map((line) => {
    const prod = products.find((p) => p.id === line.pid);
    const qty = Math.max(1, Number(line.qty) || 1);
    const rate = Math.max(0, Number(line.rate) || 0);
    const disc = Math.min(100, Math.max(0, Number(line.disc) || 0));
    const gross = qty * rate;
    const discAmt = (gross * disc) / 100;
    const netLine = gross - discAmt;
    const gstRate = opts.isNonGst ? 0 : Number(line.gst ?? prod?.gst ?? 0);
    const taxable = opts.inclusive ? netLine / (1 + gstRate / 100) : netLine;
    const tax = opts.inclusive ? netLine - taxable : (taxable * gstRate) / 100;

    grossSum += gross;
    itemDiscSum += discAmt;
    taxableSum += taxable;
    taxSum += tax;

    return {
      pid: line.pid,
      name: line.name || prod?.name || 'Item',
      hsn: line.hsn || prod?.hsn || '-',
      qty,
      rate,
      disc,
      gst: gstRate,
      gross,
      discAmt,
      taxable,
      tax,
      amount: taxable + tax,
    };
  });

  const invDiscPct = Math.min(100, Math.max(0, Number(opts.invDiscPct) || 0));
  const invDiscAmt = Math.max(0, Number(opts.invDiscAmt) || 0);
  const invDisc = (taxableSum * invDiscPct) / 100 + invDiscAmt;
  const factor = taxableSum > 0 ? Math.max(0, taxableSum - invDisc) / taxableSum : 1;
  const finalTaxable = taxableSum * factor;
  const finalTax = taxSum * factor;
  const rawTotal = finalTaxable + finalTax;
  const roundedTotal = Math.round(rawTotal);

  return {
    rows,
    gross: grossSum,
    itemDisc: itemDiscSum,
    invDisc,
    taxable: Number(finalTaxable.toFixed(2)),
    tax: Number(finalTax.toFixed(2)),
    cgst: opts.inter ? 0 : Number((finalTax / 2).toFixed(2)),
    sgst: opts.inter ? 0 : Number((finalTax / 2).toFixed(2)),
    igst: opts.inter ? Number(finalTax.toFixed(2)) : 0,
    roundOff: Number((roundedTotal - rawTotal).toFixed(2)),
    total: roundedTotal,
  };
}

export function deriveInvoiceStatus(total: number, paid: number, dueDate?: string): InvoiceStatus {
  if (paid >= total) return 'Paid';
  if (paid > 0) return 'Partial';
  if (dueDate && dueDate < todayIso()) return 'Overdue';
  return 'Due';
}

export function issueInvoiceInWorkspace(
  store: StoreData,
  ws: BusinessWorkspace,
  params: {
    type: string;
    customerId: number;
    date?: string;
    dueDate?: string;
    lines: InvoiceLine[];
    inter: boolean;
    inclusive: boolean;
    invDiscPct: number;
    invDiscAmt: number;
    method: PaymentMethod;
    paidAmount?: number;
    recurringId?: number;
    customerName?: string;
    customerPhone?: string;
    notes?: string;
  },
): Invoice {
  const customer = ws.customers.find((c) => c.id === params.customerId);
  const customerName = customer ? customer.name : params.customerName || 'Walk-in Customer';
  const customerPhone = customer ? customer.phone : params.customerPhone || '';
  const prefix = ws.profile.invoicePrefix || 'INV';
  const nonGst = ws.profile.taxMode === 'NON-GST' || isNonGstType(params.type);

  const totals = computeInvoiceTotals(params.lines, ws.products, {
    inter: params.inter,
    inclusive: params.inclusive,
    invDiscPct: params.invDiscPct,
    invDiscAmt: params.invDiscAmt,
    isNonGst: nonGst,
  });

  const paid = Math.min(
    totals.total,
    Math.max(0, params.paidAmount === undefined ? totals.total : Math.round(params.paidAmount)),
  );
  const dateStr = params.date || todayIso(0);
  const dueDateStr = params.dueDate || addDaysIso(dateStr, 14);
  const status = deriveInvoiceStatus(totals.total, paid);

  const invoice: Invoice = {
    id: allocateId(store),
    no: `${prefix}-${1001 + ws.invoices.length}`,
    type: params.type,
    customerId: customer ? customer.id : 0,
    customer: customerName,
    phone: customerPhone,
    date: dateStr,
    dueDate: dueDateStr,
    lines: totals.rows.map((r) => ({
      pid: r.pid,
      name: r.name,
      hsn: r.hsn,
      qty: r.qty,
      rate: r.rate,
      disc: r.disc,
      gst: r.gst,
    })),
    taxable: totals.taxable,
    cgst: totals.cgst,
    sgst: totals.sgst,
    igst: totals.igst,
    invDiscPct: params.invDiscPct,
    invDiscAmt: params.invDiscAmt,
    roundOff: totals.roundOff,
    total: totals.total,
    paid,
    method: params.method || 'UPI',
    inter: params.inter,
    inclusive: params.inclusive,
    status,
    recurringId: params.recurringId,
    notes: params.notes,
  };

  ws.invoices.unshift(invoice);

  if (!NON_STOCK_DOC_TYPES.has(params.type)) {
    const dir = params.type === 'Credit Note' ? 1 : -1;
    ws.products = ws.products.map((prod) => {
      const matched = invoice.lines.find((l) => l.pid === prod.id);
      if (!matched) return prod;
      return {
        ...prod,
        stock: Math.max(0, prod.stock + dir * matched.qty),
        sold30: prod.sold30 + (dir < 0 ? matched.qty : 0),
        lastSoldDays: 0,
      };
    });
  }

  if (customer) {
    const unpaid = Math.max(0, totals.total - paid);
    ws.customers = ws.customers.map((c) =>
      c.id === customer.id
        ? {
            ...c,
            due: c.due + unpaid,
            lifetime: c.lifetime + totals.total,
            lastBuyDays: 0,
            points: c.points + Math.round(totals.total / 100),
          }
        : c,
    );
  }

  if (paid > 0) {
    const payment: PaymentRecord = {
      id: allocateId(store),
      direction: 'Inbound',
      partyType: 'Customer',
      partyId: customer?.id,
      partyName: customerName,
      invoiceId: invoice.id,
      invoiceNo: invoice.no,
      amount: paid,
      method: invoice.method,
      reference: `RCPT-${invoice.no}`,
      notes: params.recurringId ? 'Automated recurring invoice payment' : 'Initial invoice payment',
      paidAt: dateStr,
      status: paid >= totals.total ? 'Settled' : 'Partial',
    };
    ws.payments.unshift(payment);
  }

  ws.profile.revenue = ws.invoices
    .filter((inv) => !NON_STOCK_DOC_TYPES.has(inv.type))
    .reduce((sum, inv) => sum + inv.total, 0);

  return invoice;
}

export function executeRecurringSchedule(
  store: StoreData,
  ws: BusinessWorkspace,
  schedule: RecurringInvoice,
  trigger: 'Auto' | 'Manual',
): { invoice: Invoice; log: RecurringRunLog } {
  const runDate = todayIso(0);
  const dueDate = addDaysIso(runDate, Math.max(0, schedule.dueDays));
  const invoice = issueInvoiceInWorkspace(store, ws, {
    type: schedule.invoiceType,
    customerId: schedule.customerId || 0,
    date: runDate,
    dueDate,
    lines: schedule.lines,
    inter: schedule.inter,
    inclusive: schedule.inclusive,
    invDiscPct: 0,
    invDiscAmt: 0,
    method: 'Bank Transfer',
    paidAmount: 0,
    recurringId: schedule.id,
  });

  schedule.lastRunDate = runDate;
  schedule.runsCompleted += 1;
  schedule.nextRunDate = advanceFrequencyDate(
    schedule.nextRunDate && schedule.nextRunDate <= runDate ? schedule.nextRunDate : runDate,
    schedule.frequency,
  );
  if (schedule.nextRunDate <= runDate) {
    schedule.nextRunDate = advanceFrequencyDate(runDate, schedule.frequency);
  }

  const log: RecurringRunLog = {
    id: allocateId(store),
    recurringId: schedule.id,
    scheduleTitle: schedule.title,
    invoiceId: invoice.id,
    invoiceNo: invoice.no,
    customerName: schedule.customerName,
    amount: invoice.total,
    runDate,
    trigger,
  };
  ws.recurringLogs.unshift(log);

  return { invoice, log };
}

export function runDueRecurringForWorkspace(
  store: StoreData,
  ws: BusinessWorkspace,
  includePausedOrFuture = false,
): RecurringRunLog[] {
  const today = todayIso(0);
  const logs: RecurringRunLog[] = [];
  for (const schedule of ws.recurringInvoices) {
    if (schedule.status !== 'Active') continue;
    if (!schedule.autoIssue && !includePausedOrFuture) continue;
    if (schedule.nextRunDate <= today) {
      const { log } = executeRecurringSchedule(store, ws, schedule, 'Auto');
      logs.push(log);
    }
  }
  return logs;
}
