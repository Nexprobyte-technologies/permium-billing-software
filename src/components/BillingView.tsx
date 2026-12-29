import { useEffect, useRef, useState } from 'react';
import {
  Barcode,
  Check,
  Package,
  PauseCircle,
  PlayCircle,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { api } from '../lib/api';
import ScannerInput from './ScannerInput';
import { barcodeScanner, type ScanEvent } from '../lib/barcodeScanner';
import { normalizeHardwareSettings } from '../../server/hardware.ts';
import {
  findProductByCode,
  normalizeScannedCode,
  searchProducts,
} from '../lib/productLookup';
import {
  formatPrintResult,
  getDefaultReceiptPrinter,
  printInvoiceDirect,
} from '../lib/printer';
import {
  addDeviceLog,
  setLastScan,
  updateLastScanLookup,
} from '../lib/hardwareRuntime';
import {
  computeInvoiceTotals,
  formatDisplayDate,
  formatINR,
  getBillModeLabel,
  GST_RATES,
  INVOICE_TYPES,
  isNonGstType,
  PAYMENT_METHODS,
  todayIso,
  toGstVariant,
  toNonGstVariant,
} from '../lib/billing';
import type {
  BusinessWorkspace,
  Invoice,
  InvoiceLine,
  PaymentMethod,
  RoleName,
  TaxMode,
  ViewId,
} from '../types';

interface BillingViewProps {
  workspace: BusinessWorkspace;
  activeRole: RoleName;
  onUpdateWorkspace: (biz: BusinessWorkspace) => void;
  onPreviewInvoice: (inv: Invoice) => void;
  notify: (msg: string) => void;
  cashierName?: string;
  onNavigate?: (view: ViewId) => void;
}

export default function BillingView({
  workspace,
  activeRole,
  onUpdateWorkspace,
  onPreviewInvoice,
  notify,
  cashierName,
  onNavigate,
}: BillingViewProps) {
  const { profile, products, customers, invoices, heldBills } = workspace;
  const canCreateBills = profile.rolePermissions?.[activeRole]?.createBills ?? true;

  const [docType, setDocType] = useState<string>(
    profile.taxMode === 'NON-GST' ? 'Non-GST Invoice' : 'GST Tax Invoice'
  );
  const [customerId, setCustomerId] = useState<number>(0);
  const [lines, setLines] = useState<InvoiceLine[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [quickCmd, setQuickCmd] = useState('');
  const [interState, setInterState] = useState(false);
  const [taxInclusive, setTaxInclusive] = useState(false);
  const [invDiscPct, setInvDiscPct] = useState(0);
  const [invDiscAmt, setInvDiscAmt] = useState(0);
  const [method, setMethod] = useState<PaymentMethod>('UPI');
  const [paidInput, setPaidInput] = useState('');
  const [dueDate, setDueDate] = useState(todayIso(-14));
  const [notes, setNotes] = useState('');
  const [bannerNote, setBannerNote] = useState('');
  const [notFoundCode, setNotFoundCode] = useState('');
  const [saving, setSaving] = useState(false);
  const scannerInputRef = useRef<HTMLInputElement | null>(null);
  const lastHandledScanRef = useRef<{ code: string; at: number }>({ code: '', at: 0 });
  const autoScanTimerRef = useRef<number | null>(null);
  const autoBarcodeHealRef = useRef(false);
  const hardware = normalizeHardwareSettings(profile.hardware);

  useEffect(() => {
    barcodeScanner.applyHardwareSettings(hardware);
  }, [profile.hardware]);

  useEffect(() => {
    if (!hardware.autoFocusScanner) return undefined;
    const refocus = () => {
      const el = scannerInputRef.current;
      if (!el) return;
      const active = document.activeElement;
      if (!active || active === document.body) el.focus();
    };
    const onPointerDown = () => window.setTimeout(refocus, 0);
    const timer = window.setTimeout(refocus, 80);
    window.addEventListener('focus', refocus);
    window.addEventListener('pointerdown', onPointerDown);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('focus', refocus);
      window.removeEventListener('pointerdown', onPointerDown);
    };
  }, [hardware.autoFocusScanner]);

  useEffect(() => {
    if (autoBarcodeHealRef.current) return;
    const canEditInv = profile.rolePermissions?.[activeRole]?.editInventory ?? true;
    if (!canEditInv) return;
    if (!products.some((p) => !String(p.barcode || '').trim())) return;
    autoBarcodeHealRef.current = true;
    api
      .generateAllBarcodes(profile.id)
      .then((res) => {
        onUpdateWorkspace(res.business);
        if (res.generated > 0) {
          notify(`Saved barcode for ${res.generated} product(s)`);
        }
      })
      .catch(() => {
        autoBarcodeHealRef.current = false;
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile.id, activeRole, products]);

  const selectedCustomer = customers.find((c) => c.id === customerId);
  const isNonGst = isNonGstType(docType);
  const totals = computeInvoiceTotals(lines, products, {
    inter: interState,
    inclusive: taxInclusive,
    invDiscPct,
    invDiscAmt,
    isNonGst,
  });
  const paidAmount = paidInput === '' ? totals.total : Math.max(0, Number(paidInput) || 0);

  const searchMatches = searchProducts(products, searchTerm, 6);

  const addProductLine = (prod: (typeof products)[number], qty = 1) => {
    setLines((prev) => {
      const existing = prev.find((l) => l.pid === prod.id);
      if (existing) {
        return prev.map((l) => (l.pid === prod.id ? { ...l, qty: l.qty + qty } : l));
      }
      return [...prev, { pid: prod.id, qty, rate: prod.sell, disc: 0, gst: prod.gst }];
    });
    setSearchTerm('');
  };

  const handleToggleBillMode = (mode: TaxMode) => {
    setDocType((curr) => (mode === 'GST' ? toGstVariant(curr) : toNonGstVariant(curr)));
    setBannerNote(
      mode === 'NON-GST'
        ? 'Non-GST mode active: tax is forced to 0 for every line.'
        : 'GST mode active: tax is calculated from each item GST rate.'
    );
  };

  const keepScannerFocus = () => {
    const active = document.activeElement;
    if (
      scannerInputRef.current &&
      (active === scannerInputRef.current || active === document.body || !active)
    ) {
      window.setTimeout(() => scannerInputRef.current?.focus(), 0);
    }
  };

  const handleScannedCode = (rawCode: string, event?: ScanEvent) => {
    const code = normalizeScannedCode(rawCode);
    if (!code) return;
    barcodeScanner.cancelPendingScan();
    setSearchTerm('');
    const now = Date.now();
    const isManual = event?.source === 'manual';
    if (
      !isManual &&
      lastHandledScanRef.current.code === code &&
      now - lastHandledScanRef.current.at < 400
    ) {
      return;
    }
    lastHandledScanRef.current = { code, at: now };
    const exact = findProductByCode(products, code);
    if (exact) {
      addProductLine(exact, 1);
      setNotFoundCode('');
      setBannerNote(`Scanned "${code}": ${exact.name} added to cart.`);
      notify(`Scanned: ${exact.name} added`);
      updateLastScanLookup(exact.id, exact.name);
      addDeviceLog(event?.scannerId || 'billing-scanner', 'info', `Barcode matched product #${exact.id}`);
      keepScannerFocus();
      return;
    }
    setNotFoundCode(code);
    setBannerNote(
      `Product Not Found for barcode "${code}". No product has this barcode, SKU or alternate barcode. You can look it up in Inventory or add it there.`,
    );
    notify(`Product Not Found: ${code}`);
    updateLastScanLookup(undefined, undefined);
    addDeviceLog(event?.scannerId || 'billing-scanner', 'error', `No exact product match for scanned barcode`);
    keepScannerFocus();
  };

  useEffect(() => {
    if (autoScanTimerRef.current !== null) {
      window.clearTimeout(autoScanTimerRef.current);
      autoScanTimerRef.current = null;
    }
    const code = normalizeScannedCode(searchTerm);
    if (!code || code.length < 3) return undefined;
    if (!findProductByCode(products, code)) return undefined;
    autoScanTimerRef.current = window.setTimeout(() => {
      autoScanTimerRef.current = null;
      handleScannedCode(code, {
        code,
        source: 'scanner-input',
        scannerId: 'billing-scanner',
        at: Date.now(),
      });
    }, 140);
    return () => {
      if (autoScanTimerRef.current !== null) {
        window.clearTimeout(autoScanTimerRef.current);
        autoScanTimerRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchTerm, products]);

  const handleScanOrAdd = () => {
    const code = normalizeScannedCode(searchTerm);
    if (!code) return;
    const exact = findProductByCode(products, code);
    if (exact) {
      handleScannedCode(code, {
        code,
        source: 'manual',
        scannerId: 'billing-scanner',
        at: Date.now(),
      });
      return;
    }
    setNotFoundCode(code);
    setBannerNote(
      `Product Not Found for "${code}". No exact barcode/SKU match. Pick a matching suggestion below or open Inventory.`,
    );
    setLastScan({ code, source: 'manual', scannerId: 'billing-scanner', found: false });
    addDeviceLog('billing-scanner', 'error', 'Manual lookup did not match any product exactly');
  };

  const handleQuickCommandAdd = () => {
    const cmd = quickCmd.trim();
    if (!cmd) return;
    const parts = cmd
      .split(/,| and /i)
      .map((s) => s.trim())
      .filter(Boolean);
    const addedLabels: string[] = [];

    parts.forEach((part) => {
      const qtyMatch = part.match(/(\d+)\s*(?:x\s*)?(.*)/i);
      const qty = qtyMatch ? Math.max(1, Number(qtyMatch[1]) || 1) : 1;
      const phrase = (qtyMatch ? qtyMatch[2] : part).replace(/^add\s+/i, '').trim().toLowerCase();
      if (!phrase) return;
      const found = products.find(
        (p) =>
          p.name.toLowerCase().includes(phrase) ||
          phrase.split(/\s+/).some((w) => w.length > 2 && p.name.toLowerCase().includes(w))
      );
      if (found) {
        addProductLine(found, qty);
        addedLabels.push(`${qty} x ${found.name}`);
      }
    });

    if (addedLabels.length > 0) {
      setBannerNote(`Quick entry added: ${addedLabels.join(', ')}`);
      setQuickCmd('');
    } else {
      setBannerNote('No matching items found. Try: "Add 2 Rice and 1 USB cable".');
    }
  };

  const handleSaveDocument = async () => {
    if (!canCreateBills) {
      notify(`Role ${activeRole} does not have permission to create bills.`);
      return;
    }
    if (lines.length === 0) {
      setBannerNote('Add at least one item before saving.');
      return;
    }

    setSaving(true);
    try {
      if (docType.includes('Quotation')) {
        const res = await api.createQuotation(profile.id, {
          type: docType,
          customerId,
          lines,
          inter: interState,
          inclusive: taxInclusive,
          invDiscPct,
          invDiscAmt,
        });
        onUpdateWorkspace(res.business);
        setLines([]);
        setBannerNote('');
        notify(`Quotation ${res.quote.no} saved (stock unchanged).`);
        return;
      }

      const custName = selectedCustomer ? selectedCustomer.name : 'Walk-in Customer';
      const duplicate = invoices.find(
        (inv) =>
          inv.customer === custName && inv.total === totals.total && inv.date === todayIso(0)
      );

      const res = await api.createInvoice(profile.id, {
        type: docType,
        customerId,
        lines,
        inter: interState,
        inclusive: taxInclusive,
        invDiscPct,
        invDiscAmt,
        method,
        paidAmount,
        dueDate,
        notes: notes.trim(),
      });
      onUpdateWorkspace(res.business);
      setLines([]);
      setPaidInput('');
      setInvDiscPct(0);
      setInvDiscAmt(0);
      setNotes('');
      setBannerNote(
        duplicate
          ? `Saved ${res.invoice.no}. Notice: similar bill (${duplicate.no}) exists today for this customer and amount.`
          : ''
      );
      notify(`${res.invoice.no} saved · stock & payment ledger updated`);
      onPreviewInvoice(res.invoice);

      // Optional direct thermal print after save. Printing failures never
      // create another sale or change stock/payment data.
      if (hardware.autoPrintAfterSave) {
        const defaultPrinter = getDefaultReceiptPrinter(hardware);
        if (defaultPrinter?.directPrintEnabled) {
          try {
            const result = await printInvoiceDirect(
              res.invoice,
              res.business.profile,
              res.business.products,
              defaultPrinter,
              cashierName,
            );
            notify(
              result.ok
                ? `${res.invoice.no} receipt: ${formatPrintResult(result)}`
                : `Receipt print failed (invoice still saved): ${result.message}`,
            );
          } catch (printErr) {
            const message =
              printErr instanceof Error ? printErr.message : 'Direct print failed.';
            addDeviceLog(defaultPrinter.id, 'error', message);
            notify(`Receipt print failed (invoice still saved): ${message}`);
          }
        }
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to save bill.');
    } finally {
      setSaving(false);
    }
  };

  const handleHoldBill = async () => {
    if (!canCreateBills) {
      notify(`Role ${activeRole} does not have permission to create bills.`);
      return;
    }
    if (lines.length === 0) {
      setBannerNote('Nothing to hold — add items first.');
      return;
    }
    try {
      const res = await api.holdBill(profile.id, {
        lines,
        type: docType,
        custId: customerId,
        customer: selectedCustomer?.name || 'Walk-in Customer',
      });
      onUpdateWorkspace(res.business);
      setLines([]);
      notify('Bill held — resume anytime');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not hold bill.');
    }
  };

  const handleResumeHeld = async (heldId: number) => {
    const target = heldBills.find((h) => h.id === heldId);
    if (!target) return;
    setLines(target.lines);
    setDocType(target.type);
    setCustomerId(target.custId);
    try {
      const res = await api.deleteHeldBill(profile.id, heldId);
      onUpdateWorkspace(res.business);
      notify('Held bill resumed');
    } catch {
      notify('Held bill loaded');
    }
  };

  return (
    <div className="billing-page grid xl:grid-cols-3 gap-4 items-start">
      <section className="xl:col-span-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 sm:p-5 min-w-0">
        <div className="flex flex-wrap items-center gap-2 sm:gap-3 mb-4">
          <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Bill mode:
          </span>
          <div className="inline-flex p-1 rounded-lg bg-slate-100 dark:bg-slate-800 gap-1">
            {(['GST', 'NON-GST'] as const).map((mode) => {
              const active = getBillModeLabel(docType) === mode;
              return (
                <button
                  key={mode}
                  type="button"
                  aria-pressed={active}
                  onClick={() => handleToggleBillMode(mode)}
                  className={`px-3 py-1.5 min-h-[38px] rounded-md text-xs font-semibold transition-colors ${
                    active
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
                  }`}
                >
                  {mode}
                </button>
              );
            })}
          </div>
          <span
            className={`text-xs font-semibold ${
              isNonGst ? 'text-emerald-600 dark:text-emerald-400' : 'text-sky-600 dark:text-sky-400'
            }`}
          >
            {isNonGst ? 'Tax = 0 · No Tax Applicable' : 'GST applies · CGST/SGST or IGST'}
          </span>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {INVOICE_TYPES.map((typeName) => (
            <button
              key={typeName}
              type="button"
              onClick={() => setDocType(typeName)}
              className={`px-2.5 py-2 rounded-lg border text-[11px] sm:text-xs font-medium transition-colors ${
                docType === typeName
                  ? 'bg-blue-600 border-blue-600 text-white'
                  : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              {typeName}
            </button>
          ))}
        </div>

        <div className="grid sm:grid-cols-3 gap-3 mt-5">
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
              Customer
            </label>
            <select
              value={customerId}
              onChange={(e) => setCustomerId(Number(e.target.value))}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm outline-none focus:border-blue-600"
            >
              <option value={0}>Walk-in Customer</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            {selectedCustomer && (
              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                Due {formatINR(selectedCustomer.due)} · Limit {formatINR(selectedCustomer.credit)} ·{' '}
                {selectedCustomer.points} pts
              </div>
            )}
          </div>

          <div className="sm:col-span-2">
            <label
              htmlFor="billing-scanner-input"
              className="block text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1"
            >
              Scanner / barcode / product search
            </label>
            <div className="flex gap-2">
              <ScannerInput
                id="billing-scanner-input"
                scannerId="billing-scanner"
                inputRef={scannerInputRef}
                value={searchTerm}
                onChange={setSearchTerm}
                onScan={handleScannedCode}
                autoFocus={hardware.autoFocusScanner}
                placeholder="Scan barcode (Code 128 / EAN-13 / QR) or search name, SKU..."
                className="flex-1 min-w-0 px-3 py-2.5 sm:py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm outline-none focus:border-blue-600"
              />
              <button
                type="button"
                onClick={handleScanOrAdd}
                className="inline-flex items-center gap-1.5 px-3 py-2.5 sm:py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
              >
                <Barcode size={15} />
                <span>Add</span>
              </button>
            </div>

            {searchMatches.length > 0 && (
              <div className="mt-1.5 border border-slate-200 dark:border-slate-700 rounded-lg divide-y divide-slate-100 dark:divide-slate-800">
                {searchMatches.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => addProductLine(m, 1)}
                    className="w-full flex items-center justify-between gap-2 px-3 py-2 text-xs text-left hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    <span className="flex items-center gap-2 font-medium truncate">
                      <Package size={13} className="text-slate-400 shrink-0" />
                      <span className="truncate">{m.name}</span>
                    </span>
                    <span className="font-mono tabular-nums text-slate-500 shrink-0">
                      {formatINR(m.sell)} · stock {m.stock}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-2 mt-3">
          <input
            value={quickCmd}
            onChange={(e) => setQuickCmd(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleQuickCommandAdd();
              }
            }}
            placeholder='Quick command: e.g. "2 Coffee, 1 Rice"'
            aria-label="Quick command entry"
            className="flex-1 min-w-0 px-3 py-2.5 sm:py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs outline-none focus:border-blue-600"
          />
          <button
            type="button"
            onClick={handleQuickCommandAdd}
            className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
          >
            Quick add
          </button>
        </div>

        {bannerNote && (
          <div className="mt-3 p-3 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs font-medium text-amber-800 dark:text-amber-200">
            <div>{bannerNote}</div>
            {notFoundCode && (
              <div className="flex flex-wrap items-center gap-2 mt-2">
                {onNavigate && (
                  <button
                    type="button"
                    onClick={() => onNavigate('inventory')}
                    className="px-2.5 py-1.5 rounded-lg border border-amber-300 dark:border-amber-700 bg-white/60 dark:bg-slate-900/40 font-semibold hover:bg-white dark:hover:bg-slate-800"
                  >
                    Open Inventory to add / look up
                  </button>
                )}
                {onNavigate && (
                  <button
                    type="button"
                    onClick={() => onNavigate('diagnostics')}
                    className="px-2.5 py-1.5 rounded-lg border border-amber-300 dark:border-amber-700 bg-white/60 dark:bg-slate-900/40 font-semibold hover:bg-white dark:hover:bg-slate-800"
                  >
                    Open Device Diagnostics
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setNotFoundCode('');
                    setBannerNote('');
                    scannerInputRef.current?.focus();
                  }}
                  className="px-2.5 py-1.5 rounded-lg border border-amber-300 dark:border-amber-700 font-semibold"
                >
                  Dismiss
                </button>
              </div>
            )}
          </div>
        )}

        <div className="sm:hidden mt-4 space-y-2.5">
          {totals.rows.map((row, idx) => (
            <div
              key={`${row.pid}-${idx}`}
              className="rounded-xl border border-slate-200 dark:border-slate-800 p-3"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-semibold text-slate-900 dark:text-slate-100 break-words">
                    {row.name}
                  </div>
                  {!isNonGst && row.hsn && (
                    <div className="text-[10px] text-slate-500 font-mono mt-0.5">HSN {row.hsn}</div>
                  )}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="font-mono tabular-nums font-bold">{formatINR(row.amount)}</span>
                  <button
                    type="button"
                    aria-label={`Remove ${row.name}`}
                    onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                    className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-rose-600"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2 mt-2.5">
                <label className="block">
                  <span className="block text-[10px] font-semibold uppercase tracking-wider text-slate-500 mb-1">
                    Qty
                  </span>
                  <input
                    type="number"
                    min={1}
                    aria-label={`Quantity for ${row.name}`}
                    value={row.qty}
                    onChange={(e) =>
                      setLines((prev) =>
                        prev.map((l, i) =>
                          i === idx ? { ...l, qty: Math.max(1, Number(e.target.value) || 1) } : l
                        )
                      )
                    }
                    className="w-full px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-right font-mono tabular-nums"
                  />
                </label>
                <label className="block">
                  <span className="block text-[10px] font-semibold uppercase tracking-wider text-slate-500 mb-1">
                    Rate ₹
                  </span>
                  <input
                    type="number"
                    min={0}
                    aria-label={`Rate for ${row.name}`}
                    value={row.rate}
                    onChange={(e) =>
                      setLines((prev) =>
                        prev.map((l, i) =>
                          i === idx ? { ...l, rate: Math.max(0, Number(e.target.value) || 0) } : l
                        )
                      )
                    }
                    className="w-full px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-right font-mono tabular-nums"
                  />
                </label>
                <label className="block">
                  <span className="block text-[10px] font-semibold uppercase tracking-wider text-slate-500 mb-1">
                    Disc %
                  </span>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    aria-label={`Discount percent for ${row.name}`}
                    value={row.disc}
                    onChange={(e) =>
                      setLines((prev) =>
                        prev.map((l, i) =>
                          i === idx
                            ? { ...l, disc: Math.min(100, Math.max(0, Number(e.target.value) || 0)) }
                            : l
                        )
                      )
                    }
                    className="w-full px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-right font-mono tabular-nums"
                  />
                </label>
                {!isNonGst && (
                  <label className="block">
                    <span className="block text-[10px] font-semibold uppercase tracking-wider text-slate-500 mb-1">
                      GST %
                    </span>
                    <select
                      aria-label={`GST rate for ${row.name}`}
                      value={row.gst}
                      onChange={(e) =>
                        setLines((prev) =>
                          prev.map((l, i) => (i === idx ? { ...l, gst: Number(e.target.value) } : l))
                        )
                      }
                      className="w-full px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums"
                    >
                      {GST_RATES.map((r) => (
                        <option key={r} value={r}>
                          {r}%
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </div>
            </div>
          ))}
          {lines.length === 0 && (
            <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-800 py-6 px-4 text-center text-xs text-slate-500">
              No items yet — search or scan a barcode above.
            </div>
          )}
        </div>

        <div className="hidden sm:block overflow-x-auto scrollthin mt-4">
          <table className="w-full text-xs border-collapse min-w-[600px]">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 uppercase tracking-wider text-[11px]">
                <th className="text-left py-2 pr-2 font-semibold">Item</th>
                <th className="text-right py-2 px-2 font-semibold">Qty</th>
                <th className="text-right py-2 px-2 font-semibold">Rate ₹</th>
                <th className="text-right py-2 px-2 font-semibold">Disc %</th>
                {!isNonGst && <th className="text-right py-2 px-2 font-semibold">GST %</th>}
                <th className="text-right py-2 px-2 font-semibold">Amount</th>
                <th className="py-2 pl-2"></th>
              </tr>
            </thead>
            <tbody>
              {totals.rows.map((row, idx) => (
                <tr key={`${row.pid}-${idx}`} className="border-b border-slate-100 dark:border-slate-800">
                  <td className="py-2 pr-2">
                    <div className="font-semibold text-slate-900 dark:text-slate-100">{row.name}</div>
                    {!isNonGst && row.hsn && (
                      <div className="text-[11px] text-slate-500 font-mono">HSN {row.hsn}</div>
                    )}
                  </td>
                  <td className="py-2 px-2 text-right">
                    <input
                      type="number"
                      min={1}
                      aria-label={`Quantity for ${row.name}`}
                      value={row.qty}
                      onChange={(e) =>
                        setLines((prev) =>
                          prev.map((l, i) =>
                            i === idx ? { ...l, qty: Math.max(1, Number(e.target.value) || 1) } : l
                          )
                        )
                      }
                      className="w-[70px] px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-right font-mono tabular-nums"
                    />
                  </td>
                  <td className="py-2 px-2 text-right">
                    <input
                      type="number"
                      min={0}
                      aria-label={`Rate for ${row.name}`}
                      value={row.rate}
                      onChange={(e) =>
                        setLines((prev) =>
                          prev.map((l, i) =>
                            i === idx ? { ...l, rate: Math.max(0, Number(e.target.value) || 0) } : l
                          )
                        )
                      }
                      className="w-[90px] px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-right font-mono tabular-nums"
                    />
                  </td>
                  <td className="py-2 px-2 text-right">
                    <input
                      type="number"
                      min={0}
                      max={100}
                      aria-label={`Discount percent for ${row.name}`}
                      value={row.disc}
                      onChange={(e) =>
                        setLines((prev) =>
                          prev.map((l, i) =>
                            i === idx
                              ? { ...l, disc: Math.min(100, Math.max(0, Number(e.target.value) || 0)) }
                              : l
                          )
                        )
                      }
                      className="w-[68px] px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-right font-mono tabular-nums"
                    />
                  </td>
                  {!isNonGst && (
                    <td className="py-2 px-2 text-right">
                      <select
                        aria-label={`GST rate for ${row.name}`}
                        value={row.gst}
                        onChange={(e) =>
                          setLines((prev) =>
                            prev.map((l, i) => (i === idx ? { ...l, gst: Number(e.target.value) } : l))
                          )
                        }
                        className="w-[74px] px-1.5 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums"
                      >
                        {GST_RATES.map((r) => (
                          <option key={r} value={r}>
                            {r}%
                          </option>
                        ))}
                      </select>
                    </td>
                  )}
                  <td className="py-2 px-2 text-right font-mono tabular-nums font-semibold">
                    {formatINR(row.amount)}
                  </td>
                  <td className="py-2 pl-2 text-right">
                    <button
                      type="button"
                      aria-label={`Remove ${row.name}`}
                      onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                      className="p-1.5 rounded border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-rose-600"
                    >
                      <Trash2 size={14} />
                    </button>
                  </td>
                </tr>
              ))}
              {lines.length === 0 && (
                <tr>
                  <td colSpan={isNonGst ? 6 : 7} className="py-6 text-center text-slate-500">
                    No items yet — search or scan a barcode above.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {products.length > 0 && (
          <div className="mt-5">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-2">
              Quick add:
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              {products.slice(0, 6).map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => addProductLine(p, 1)}
                  className="quick-product-card border border-slate-200 dark:border-slate-700 text-xs"
                >
                  <span className="inline-flex items-center justify-center w-7 h-7 rounded-lg bg-violet-50">
                    <Plus size={13} />
                  </span>
                  <span className="leading-snug">{p.name.split(' ').slice(0, 3).join(' ')}</span>
                  <span className="text-[11px] font-mono tabular-nums text-slate-500">
                    {formatINR(p.sell)}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}

        {heldBills.length > 0 && (
          <div className="mt-4 p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-2">
              Held bills
            </div>
            <div className="space-y-1.5">
              {heldBills.map((hb) => (
                <div key={hb.id} className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs">
                  <span className="min-w-0 break-words">
                    {hb.type} · {hb.lines.length} item(s) · {hb.customer}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleResumeHeld(hb.id)}
                    className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-700 font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 sm:shrink-0 self-start sm:self-auto"
                  >
                    <PlayCircle size={13} />
                    <span>Resume</span>
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 sm:p-5 xl:sticky xl:top-20 min-w-0">
        <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">{docType}</h2>
        <p className="text-xs text-slate-500 mt-0.5">
          Auto number on save · {formatDisplayDate(todayIso(0))}
        </p>

        {!isNonGst ? (
          <div className="grid grid-cols-2 gap-2 mt-4">
            <button
              type="button"
              onClick={() => setInterState(false)}
              className={`py-1.5 px-2 rounded-lg border text-xs font-semibold ${
                !interState
                  ? 'bg-blue-50 dark:bg-blue-950/60 border-blue-600 text-blue-700 dark:text-blue-300'
                  : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
              }`}
            >
              CGST + SGST
            </button>
            <button
              type="button"
              onClick={() => setInterState(true)}
              className={`py-1.5 px-2 rounded-lg border text-xs font-semibold ${
                interState
                  ? 'bg-blue-50 dark:bg-blue-950/60 border-blue-600 text-blue-700 dark:text-blue-300'
                  : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
              }`}
            >
              IGST (inter-state)
            </button>
            <button
              type="button"
              onClick={() => setTaxInclusive(false)}
              className={`py-1.5 px-2 rounded-lg border text-xs font-semibold ${
                !taxInclusive
                  ? 'bg-blue-50 dark:bg-blue-950/60 border-blue-600 text-blue-700 dark:text-blue-300'
                  : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
              }`}
            >
              Tax exclusive
            </button>
            <button
              type="button"
              onClick={() => setTaxInclusive(true)}
              className={`py-1.5 px-2 rounded-lg border text-xs font-semibold ${
                taxInclusive
                  ? 'bg-blue-50 dark:bg-blue-950/60 border-blue-600 text-blue-700 dark:text-blue-300'
                  : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
              }`}
            >
              Tax inclusive
            </button>
          </div>
        ) : (
          <div className="mt-4 p-2.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs font-medium text-emerald-700 dark:text-emerald-300">
            No Tax Applicable · GST, CGST, SGST, and IGST are all ₹0 on this bill.
          </div>
        )}

        <div className="grid grid-cols-2 gap-3 mt-4">
          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1">
              Invoice disc %
            </label>
            <input
              type="number"
              min={0}
              max={100}
              value={invDiscPct}
              onChange={(e) => setInvDiscPct(Math.max(0, Number(e.target.value) || 0))}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono tabular-nums"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1">
              Invoice disc ₹
            </label>
            <input
              type="number"
              min={0}
              value={invDiscAmt}
              onChange={(e) => setInvDiscAmt(Math.max(0, Number(e.target.value) || 0))}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono tabular-nums"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1">
              Payment method
            </label>
            <select
              value={method}
              onChange={(e) => setMethod(e.target.value as PaymentMethod)}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
            >
              {PAYMENT_METHODS.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1">
              Amount paid ₹
            </label>
            <input
              type="number"
              min={0}
              placeholder={String(totals.total)}
              value={paidInput}
              onChange={(e) => setPaidInput(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono tabular-nums"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1">
              Due date
            </label>
            <input
              type="date"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
            />
          </div>
          <div className="col-span-2">
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1">
              Notes
            </label>
            <input
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Optional note"
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
            />
          </div>
        </div>

        <div className="mt-4 space-y-1.5 text-xs">
          <div className="flex justify-between">
            <span className="text-slate-500">Subtotal</span>
            <span className="font-mono tabular-nums font-semibold">{formatINR(totals.gross)}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-500">Item discount</span>
            <span className="font-mono tabular-nums font-semibold">- {formatINR(totals.itemDisc)}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-500">Invoice discount</span>
            <span className="font-mono tabular-nums font-semibold">- {formatINR(totals.invDisc)}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-500">Taxable value</span>
            <span className="font-mono tabular-nums font-semibold">{formatINR(totals.taxable)}</span>
          </div>
          {!isNonGst &&
            (interState ? (
              <div className="flex justify-between">
                <span className="text-slate-500">IGST</span>
                <span className="font-mono tabular-nums font-semibold">{formatINR(totals.igst)}</span>
              </div>
            ) : (
              <>
                <div className="flex justify-between">
                  <span className="text-slate-500">CGST</span>
                  <span className="font-mono tabular-nums font-semibold">{formatINR(totals.cgst)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">SGST</span>
                  <span className="font-mono tabular-nums font-semibold">{formatINR(totals.sgst)}</span>
                </div>
              </>
            ))}
          <div className="flex justify-between">
            <span className="text-slate-500">GST total</span>
            <span className="font-mono tabular-nums font-semibold">
              {isNonGst ? '₹0 · Non-GST' : formatINR(totals.tax)}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-500">Round-off</span>
            <span className="font-mono tabular-nums font-semibold">
              {totals.roundOff >= 0 ? '+ ' : '- '}
              {formatINR(Math.abs(totals.roundOff))}
            </span>
          </div>

          <div className="bill-grand-total flex justify-between items-baseline pt-2.5 mt-2 border-t border-slate-200 dark:border-slate-800">
            <span className="font-bold text-sm">Grand total</span>
            <span className="text-xl font-bold font-mono tabular-nums text-blue-600 dark:text-blue-400">
              {formatINR(totals.total)}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-500">Due after payment</span>
            <span
              className={`font-mono tabular-nums font-semibold ${
                totals.total - paidAmount > 0
                  ? 'text-rose-600 dark:text-rose-400'
                  : 'text-emerald-600 dark:text-emerald-400'
              }`}
            >
              {formatINR(Math.max(0, totals.total - paidAmount))}
            </span>
          </div>
        </div>

        <button
          type="button"
          disabled={saving || !canCreateBills}
          onClick={handleSaveDocument}
          className="bill-pay-btn w-full mt-4 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-semibold"
        >
          <Check size={16} />
          <span>
            {saving
              ? 'Saving...'
              : docType.includes('Quotation')
              ? 'Save Quotation'
              : 'Save & Generate Invoice'}
          </span>
        </button>

        <div className="grid grid-cols-2 gap-2 mt-2">
          <button
            type="button"
            disabled={!canCreateBills}
            onClick={handleHoldBill}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
          >
            <PauseCircle size={14} />
            <span>Hold bill</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setLines([]);
              setPaidInput('');
              setBannerNote('');
              setNotes('');
              notify('Bill cleared');
            }}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X size={14} />
            <span>Cancel bill</span>
          </button>
        </div>

        <p className="text-[11px] text-slate-500 mt-3 leading-relaxed">
          Saving deducts stock (except quotations / proforma / orders), updates customer due, dashboard metrics,
          payment ledger, and GST preparation.
        </p>
      </section>
    </div>
  );
}
