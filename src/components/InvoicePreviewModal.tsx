import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Bluetooth, Copy, Download, MessageCircle, Printer, X } from 'lucide-react';
import InvoicePrintContent, { type InvoicePrintMode } from './InvoicePrintContent';
import {
  computeInvoiceTotals,
  copyTextSafely,
  formatDisplayDate,
  formatINR,
  isNonGstType,
  sanitizeWhatsAppUrl,
} from '../lib/billing';
import type { BusinessProfile, Invoice, PrinterProfile, Product } from '../types';
import { normalizeHardwareSettings } from '../../server/hardware.ts';
import {
  disconnectPrinter,
  downloadInvoicePdf,
  formatPrintResult,
  getDefaultLabelPrinter,
  getDefaultReceiptPrinter,
  getReceiptPrinters,
  isBluetoothPrinterConnected,
  isWebBluetoothSupported,
  printInvoiceDirect,
  printInvoiceToPrinters,
  printInvoiceWithDesign,
  verifyPrinterConnection,
} from '../lib/printer';
import { addDeviceLog, useHardwareRuntime } from '../lib/hardwareRuntime';

interface InvoicePreviewModalProps {
  invoice: Invoice;
  products: Product[];
  business: BusinessProfile;
  cashierName?: string;
  onClose: () => void;
  notify: (msg: string) => void;
}

export default function InvoicePreviewModal({
  invoice,
  products,
  business,
  cashierName,
  onClose,
  notify,
}: InvoicePreviewModalProps) {
  const hardware = useMemo(() => normalizeHardwareSettings(business.hardware), [business.hardware]);
  const receiptPrinters = useMemo(() => getReceiptPrinters(hardware), [hardware]);
  const defaultPrinter = getDefaultReceiptPrinter(hardware);
  const runtime = useHardwareRuntime();
  const labelPrinter = getDefaultLabelPrinter(hardware);
  const bluetoothPrinter = useMemo(
    () =>
      labelPrinter
        ? {
            ...labelPrinter,
            connectionType: 'web-bluetooth' as const,
            directPrintEnabled: true,
          }
        : null,
    [labelPrinter],
  );
  const bluetoothConnected = labelPrinter
    ? isBluetoothPrinterConnected(labelPrinter.id) ||
      runtime.printerStates[labelPrinter.id]?.status === 'connected'
    : false;
  const bluetoothState = labelPrinter ? runtime.printerStates[labelPrinter.id] : undefined;
  const receiptBluetoothPrinter = useMemo(
    () =>
      defaultPrinter
        ? {
            ...defaultPrinter,
            connectionType: 'web-bluetooth' as const,
            directPrintEnabled: true,
          }
        : null,
    [defaultPrinter],
  );
  const receiptBluetoothConnected = defaultPrinter
    ? isBluetoothPrinterConnected(defaultPrinter.id) ||
      (runtime.printerStates[defaultPrinter.id]?.status === 'connected' &&
        runtime.printerStates[defaultPrinter.id]?.transport === 'web-bluetooth')
    : false;
  const receiptBluetoothState = defaultPrinter
    ? runtime.printerStates[defaultPrinter.id]
    : undefined;
  const defaultPaper: InvoicePrintMode =
    defaultPrinter && defaultPrinter.paperWidthMm <= 58
      ? 'Thermal58'
      : business.invoiceTemplate === 'Thermal 58mm'
        ? 'Thermal58'
        : 'A4';
  const [paperSize, setPaperSize] = useState<InvoicePrintMode>(defaultPaper);
  const [selectedPrinterId, setSelectedPrinterId] = useState<string>(
    defaultPrinter?.id || receiptPrinters[0]?.id || '',
  );
  const [printingBoth, setPrintingBoth] = useState(false);
  const [bluetoothBusy, setBluetoothBusy] = useState(false);
  const [receiptBluetoothBusy, setReceiptBluetoothBusy] = useState(false);
  const [whatsappNumber, setWhatsappNumber] = useState(invoice.phone || '');
  const [directStatus, setDirectStatus] = useState<{ ok: boolean; message: string } | null>(null);

  useEffect(() => {
    if (!selectedPrinterId || !hardware.printers.some((p) => p.id === selectedPrinterId)) {
      setSelectedPrinterId(defaultPrinter?.id || receiptPrinters[0]?.id || '');
    }
  }, [hardware, selectedPrinterId, defaultPrinter, receiptPrinters]);

  const selectedPrinter: PrinterProfile | undefined =
    hardware.printers.find((p) => p.id === selectedPrinterId) || defaultPrinter;
  const is58Selected = Boolean(selectedPrinter && selectedPrinter.paperWidthMm <= 58);

  // POS-58 / 58mm printers must always use the dedicated thermal template.
  useEffect(() => {
    if (is58Selected) setPaperSize('Thermal58');
  }, [selectedPrinterId, is58Selected]);

  // Dynamic @page rule: 58mm roll for thermal, A4 for the normal invoice.
  useEffect(() => {
    let style = document.getElementById('shopiq-invoice-page-style') as HTMLStyleElement | null;
    if (!style) {
      style = document.createElement('style');
      style.id = 'shopiq-invoice-page-style';
      document.head.appendChild(style);
    }
    style.textContent =
      paperSize === 'Thermal58'
        ? '@page { size: 58mm auto; margin: 0; }'
        : '@page { size: A4; margin: 10mm; }';
    return () => {
      style?.remove();
    };
  }, [paperSize]);

  // Only the print portal is visible when printing from the invoice modal.
  useEffect(() => {
    document.body.classList.add('shopiq-print-open');
    return () => {
      document.body.classList.remove('shopiq-print-open');
    };
  }, []);

  const nonGst = isNonGstType(invoice.type);
  const computed = computeInvoiceTotals(invoice.lines, products, {
    inter: invoice.inter,
    inclusive: Boolean(invoice.inclusive),
    invDiscPct: 0,
    invDiscAmt: 0,
    isNonGst: nonGst,
  });

  const addrLine = [business.address, business.state].filter(Boolean).join(', ');
  const contactLine = [
    business.phone ? `Phone: ${business.phone}` : '',
    business.email ? `Email: ${business.email}` : '',
  ]
    .filter(Boolean)
    .join(' · ');
  const gstLine = business.gstin && business.gstin !== 'Non-GST' ? `GSTIN ${business.gstin}` : 'Non-GST';
  const balanceDue = Math.max(0, invoice.total - invoice.paid);

  const plainInvoiceText = [
    `${invoice.type} ${invoice.no}`,
    business.brandName,
    [gstLine, addrLine, contactLine].filter(Boolean).join('\n'),
    `Customer: ${invoice.customer}`,
    `Date: ${formatDisplayDate(invoice.date)} | Due Date: ${formatDisplayDate(invoice.dueDate)} | Status: ${invoice.status}`,
    computed.rows.map((r) => `${r.name} x${r.qty} @ ${formatINR(r.rate)} = ${formatINR(r.amount)}`).join('\n'),
    `Taxable: ${formatINR(invoice.taxable)} CGST: ${formatINR(invoice.cgst)} SGST: ${formatINR(invoice.sgst)} IGST: ${formatINR(invoice.igst)}`,
    `Total: ${formatINR(invoice.total)} Paid: ${formatINR(invoice.paid)} Due: ${formatINR(balanceDue)}`,
    invoice.notes ? `Notes: ${invoice.notes}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const handleCopyText = async () => {
    const ok = await copyTextSafely(plainInvoiceText);
    notify(ok ? 'Invoice text copied to clipboard' : 'Clipboard copy unavailable');
  };

  const handleDownloadPdf = () => {
    try {
      downloadInvoicePdf(
        invoice,
        business,
        products,
        cashierName,
        selectedPrinter?.paperWidthMm || 58,
      );
      notify(`Invoice PDF downloaded (${invoice.no})`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'PDF download failed');
    }
  };

  const handleBluetoothConnect = async () => {
    if (!bluetoothPrinter) {
      notify(
        'No enabled barcode label printer is configured. Enable P58D Barcode Label Printer in Hardware / Devices first.',
      );
      return;
    }
    if (!isWebBluetoothSupported()) {
      notify(
        'Web Bluetooth is not available in this browser. Use Chrome or Edge on localhost/HTTPS, or pair the printer in Windows and use the browser print dialog.',
      );
      return;
    }
    setBluetoothBusy(true);
    try {
      const detail = await verifyPrinterConnection(bluetoothPrinter);
      notify(`P58D Bluetooth connected: ${detail}`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Bluetooth connection failed.');
    } finally {
      setBluetoothBusy(false);
    }
  };

  const handleBluetoothDisconnect = async () => {
    if (!bluetoothPrinter) return;
    setBluetoothBusy(true);
    try {
      await disconnectPrinter(bluetoothPrinter);
      notify('P58D Bluetooth printer disconnected.');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Bluetooth disconnect failed.');
    } finally {
      setBluetoothBusy(false);
    }
  };

  const handleBluetoothPrint = async () => {
    if (!bluetoothPrinter) {
      notify(
        'No enabled barcode label printer is configured. Enable P58D Barcode Label Printer in Hardware / Devices first.',
      );
      return;
    }
    if (!isWebBluetoothSupported()) {
      notify(
        'Web Bluetooth is not available in this browser. Use Chrome or Edge on localhost/HTTPS, or pair the printer in Windows and use the browser print dialog.',
      );
      return;
    }
    setBluetoothBusy(true);
    setDirectStatus(null);
    try {
      if (!isBluetoothPrinterConnected(bluetoothPrinter.id)) {
        const detail = await verifyPrinterConnection(bluetoothPrinter);
        notify(`P58D Bluetooth connected: ${detail}`);
      }
      const receiptDesign = defaultPrinter || bluetoothPrinter;
      const result = await printInvoiceWithDesign(
        invoice,
        business,
        products,
        bluetoothPrinter,
        receiptDesign,
        cashierName,
      );
      const message = `P58D Bluetooth: ${formatPrintResult(result)}`;
      setDirectStatus({ ok: result.ok, message });
      notify(`${invoice.no}: ${message}`);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Bluetooth print failed.';
      addDeviceLog(bluetoothPrinter.id, 'error', message);
      setDirectStatus({ ok: false, message });
      notify(`P58D Bluetooth print failed: ${message}`);
    } finally {
      setBluetoothBusy(false);
    }
  };

  const handleReceiptBluetoothConnect = async () => {
    if (!receiptBluetoothPrinter || !defaultPrinter) {
      notify(
        'No enabled receipt printer is configured. Enable POSIFLOW 58mm Receipt Printer in Hardware / Devices first.',
      );
      return;
    }
    if (!isWebBluetoothSupported()) {
      notify(
        'Web Bluetooth is not available in this browser. Use Chrome or Edge on localhost/HTTPS, or pair the printer in Windows and use the browser print dialog.',
      );
      return;
    }
    setReceiptBluetoothBusy(true);
    try {
      const detail = await verifyPrinterConnection(receiptBluetoothPrinter);
      notify(`${defaultPrinter.displayName} Bluetooth connected: ${detail}`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Bluetooth connection failed.');
    } finally {
      setReceiptBluetoothBusy(false);
    }
  };

  const handleReceiptBluetoothDisconnect = async () => {
    if (!receiptBluetoothPrinter) return;
    setReceiptBluetoothBusy(true);
    try {
      await disconnectPrinter(receiptBluetoothPrinter);
      notify(`${defaultPrinter?.displayName || 'Receipt printer'} Bluetooth disconnected.`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Bluetooth disconnect failed.');
    } finally {
      setReceiptBluetoothBusy(false);
    }
  };

  const handleReceiptBluetoothPrint = async () => {
    if (!receiptBluetoothPrinter || !defaultPrinter) {
      notify(
        'No enabled receipt printer is configured. Enable POSIFLOW 58mm Receipt Printer in Hardware / Devices first.',
      );
      return;
    }
    if (!isWebBluetoothSupported()) {
      notify(
        'Web Bluetooth is not available in this browser. Use Chrome or Edge on localhost/HTTPS, or pair the printer in Windows and use the browser print dialog.',
      );
      return;
    }
    setReceiptBluetoothBusy(true);
    setDirectStatus(null);
    try {
      if (!isBluetoothPrinterConnected(defaultPrinter.id)) {
        const detail = await verifyPrinterConnection(receiptBluetoothPrinter);
        notify(`${defaultPrinter.displayName} Bluetooth connected: ${detail}`);
      }
      const result = await printInvoiceDirect(
        invoice,
        business,
        products,
        receiptBluetoothPrinter,
        cashierName,
      );
      const message = `${defaultPrinter.displayName} Bluetooth: ${formatPrintResult(result)}`;
      setDirectStatus({ ok: result.ok, message });
      notify(`${invoice.no}: ${message}`);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Bluetooth print failed.';
      addDeviceLog(defaultPrinter.id, 'error', message);
      setDirectStatus({ ok: false, message });
      notify(`Receipt Bluetooth print failed: ${message}`);
    } finally {
      setReceiptBluetoothBusy(false);
    }
  };

  const handlePrintBoth = async () => {
    const receiptTarget = defaultPrinter;
    if (!receiptTarget) {
      const message =
        'No enabled receipt printer is configured. Enable POSIFLOW 58mm Receipt Printer in Hardware / Devices.';
      setDirectStatus({ ok: false, message });
      notify(message);
      return;
    }
    setPrintingBoth(true);
    setDirectStatus(null);
    try {
      const effectiveTargets = [receiptTarget];
      const outcome = await printInvoiceToPrinters(
        invoice,
        business,
        products,
        effectiveTargets,
        cashierName,
      );
      const parts: string[] = [];
      const failed: string[] = [];
      for (const { printer, result } of outcome.directResults) {
        parts.push(`${printer.displayName}: ${formatPrintResult(result)}`);
        if (!result.ok) failed.push(printer.displayName);
      }
      const browserNames = outcome.browserPrinters.map((p) => p.displayName);
      if (outcome.browserPrinters.length > 0) {
        setPaperSize('Thermal58');
        await new Promise((resolve) => window.setTimeout(resolve, 80));
        for (let i = 0; i < outcome.browserPrinters.length; i += 1) {
          const printer = outcome.browserPrinters[i];
          notify(
            `Print dialog ${i + 1}/${outcome.browserPrinters.length}: select "${printer.displayName}" and confirm.`,
          );
          await new Promise((resolve) => window.setTimeout(resolve, 60));
          window.print();
        }
        parts.push(
          `Browser/Windows print dialog opened for: ${browserNames.join(', ')} (select each printer in the dialog; the browser cannot confirm physical output).`,
        );
      }
      const ok = failed.length === 0 && outcome.directResults.length > 0;
      const message = parts.join(' | ');
      setDirectStatus({ ok, message });
      notify(`${invoice.no}: ${message}`);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Print Both failed.';
      addDeviceLog(defaultPrinter?.id || 'invoice-print', 'error', message);
      setDirectStatus({ ok: false, message });
      notify(`Print Both failed: ${message}`);
    } finally {
      setPrintingBoth(false);
    }
  };

  const whatsappUrl = sanitizeWhatsAppUrl(whatsappNumber, plainInvoiceText);

  return (
    <>
    <div
      className="fixed inset-0 z-50 overflow-y-auto overflow-x-hidden bg-slate-950/70 p-3 sm:p-4"
      onClick={onClose}
    >
      <div className="min-h-full flex items-start sm:items-center justify-center">
      <div
        className="w-full max-w-[700px] min-w-0"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="no-print flex flex-wrap items-center gap-2 mb-3">
          <span className="text-xs font-semibold uppercase tracking-wider text-white">
            Print template
          </span>
          <button
            type="button"
            disabled={is58Selected}
            onClick={() => setPaperSize('A4')}
            title={is58Selected ? 'POS-58 selected: thermal 58mm template is used automatically' : undefined}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
              paperSize === 'A4'
                ? 'bg-white text-slate-900'
                : 'bg-slate-800 text-slate-200 disabled:opacity-40'
            }`}
          >
            A4 Print
          </button>
          <button
            type="button"
            onClick={() => setPaperSize('Thermal58')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
              paperSize === 'Thermal58'
                ? 'bg-white text-slate-900'
                : 'bg-slate-800 text-slate-200'
            }`}
          >
            Thermal 58mm Print
          </button>
          {is58Selected && (
            <span className="text-[11px] text-emerald-300">
              POS-58 detected: using 58mm thermal template (48mm printable).
            </span>
          )}
        </div>

        <div className="no-print flex flex-wrap items-center gap-2 mb-3 p-3 rounded-xl bg-slate-900/80 border border-slate-700">
          <label
            htmlFor="invoice-printer-select"
            className="text-xs font-semibold uppercase tracking-wider text-white"
          >
            Printer
          </label>
          <select
            id="invoice-printer-select"
            value={selectedPrinter?.id || ''}
            onChange={(e) => setSelectedPrinterId(e.target.value)}
            className="min-w-0 max-w-full px-2.5 py-1.5 rounded-lg bg-white text-slate-900 text-xs font-semibold"
          >
            {(defaultPrinter ? [defaultPrinter] : []).map((p) => (
              <option key={p.id} value={p.id}>
                {p.displayName}
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={printingBoth}
            onClick={handlePrintBoth}
            title={
              defaultPrinter
                ? `Print the invoice bill to ${defaultPrinter.displayName}`
                : 'Enable POSIFLOW 58mm Receipt Printer in Hardware / Devices'
            }
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-semibold"
          >
            <Printer size={14} />
            {printingBoth ? 'Printing...' : 'Printer'}
          </button>
          {directStatus && (
            <span
              className={`text-[11px] font-semibold ${
                directStatus.ok ? 'text-emerald-300' : 'text-rose-300'
              }`}
            >
              {directStatus.message}
            </span>
          )}
        </div>

        {defaultPrinter && (
          <div className="no-print flex flex-wrap items-center gap-2 mb-3 p-3 rounded-xl bg-indigo-950/50 border border-indigo-700">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-indigo-200">
              <Bluetooth size={13} />
              {defaultPrinter.displayName} · Bluetooth
            </span>
            <span
              className={`min-w-0 break-words text-[11px] ${
                receiptBluetoothState?.status === 'error' ? 'text-rose-300' : 'text-indigo-200'
              }`}
            >
              {receiptBluetoothConnected
                ? `Bluetooth connected: ${receiptBluetoothState?.detail || 'GATT device connected.'}`
                : receiptBluetoothState?.status === 'error'
                  ? `Last error: ${receiptBluetoothState.detail}`
                  : 'Bluetooth not connected. Use Chrome/Edge over localhost/HTTPS.'}
            </span>
            <button
              type="button"
              disabled={receiptBluetoothBusy}
              onClick={handleReceiptBluetoothConnect}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-semibold"
            >
              <Bluetooth size={13} />
              {receiptBluetoothBusy
                ? 'Working...'
                : receiptBluetoothConnected
                  ? 'Reconnect'
                  : 'Connect Bluetooth'}
            </button>
            {receiptBluetoothConnected && (
              <button
                type="button"
                disabled={receiptBluetoothBusy}
                onClick={handleReceiptBluetoothDisconnect}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-indigo-300 text-indigo-100 text-xs font-semibold disabled:opacity-50"
              >
                Disconnect
              </button>
            )}
            <button
              type="button"
              disabled={receiptBluetoothBusy || printingBoth}
              onClick={handleReceiptBluetoothPrint}
              title={`Print this invoice receipt to ${defaultPrinter.displayName} over Bluetooth`}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-600 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-semibold"
            >
              <Printer size={13} />
              {receiptBluetoothBusy ? 'Working...' : 'Print Receipt (Bluetooth)'}
            </button>
          </div>
        )}

        {labelPrinter && (
          <div className="no-print flex flex-wrap items-center gap-2 mb-3 p-3 rounded-xl bg-sky-950/50 border border-sky-700">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-sky-200">
              <Bluetooth size={13} />
              {labelPrinter.displayName}
            </span>
            <span
              className={`min-w-0 break-words text-[11px] ${
                bluetoothState?.status === 'error' ? 'text-rose-300' : 'text-sky-200'
              }`}
            >
              {bluetoothConnected
                ? `Bluetooth connected: ${bluetoothState?.detail || 'GATT device connected.'}`
                : bluetoothState?.status === 'error'
                  ? `Last error: ${bluetoothState.detail}`
                  : 'Bluetooth not connected. Use Chrome/Edge over localhost/HTTPS.'}
            </span>
            <button
              type="button"
              disabled={bluetoothBusy}
              onClick={handleBluetoothConnect}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white text-xs font-semibold"
            >
              <Bluetooth size={13} />
              {bluetoothBusy ? 'Working...' : bluetoothConnected ? 'Reconnect' : 'Connect Bluetooth'}
            </button>
            {bluetoothConnected && (
              <button
                type="button"
                disabled={bluetoothBusy}
                onClick={handleBluetoothDisconnect}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-sky-300 text-sky-100 text-xs font-semibold disabled:opacity-50"
              >
                Disconnect
              </button>
            )}
            <button
              type="button"
              disabled={bluetoothBusy || printingBoth}
              onClick={handleBluetoothPrint}
              title={`Print this invoice bill to ${labelPrinter.displayName} over Bluetooth`}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-600 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-semibold"
            >
              <Printer size={13} />
              {bluetoothBusy ? 'Working...' : 'Print Invoice to P58D (Bluetooth)'}
            </button>
          </div>
        )}

        <div
          className={
            paperSize === 'Thermal58'
              ? 'mx-auto w-fit max-w-full rounded-xl border border-slate-200 bg-white shadow-xl'
              : 'mx-auto w-full'
          }
        >
          <InvoicePrintContent
            invoice={invoice}
            products={products}
            business={business}
            cashierName={cashierName}
            mode={paperSize}
          />
        </div>

        <div className="no-print flex flex-wrap items-center gap-2 mt-4 p-3 rounded-xl bg-slate-900/80 border border-slate-700">
          <label
            htmlFor="invoice-whatsapp-number"
            className="text-xs font-semibold uppercase tracking-wider text-white"
          >
            WhatsApp number
          </label>
          <input
            id="invoice-whatsapp-number"
            type="tel"
            inputMode="tel"
            value={whatsappNumber}
            onChange={(e) => setWhatsappNumber(e.target.value)}
            placeholder="Enter WhatsApp number e.g. 9876543210"
            className="px-2.5 py-1.5 rounded-lg bg-white text-slate-900 text-xs font-semibold w-60"
          />
          {whatsappUrl ? (
            <a
              href={whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
            >
              <MessageCircle size={14} />
              <span>Send Invoice on WhatsApp</span>
            </a>
          ) : (
            <span className="text-[11px] text-amber-300">
              Enter a valid WhatsApp number to send this invoice.
            </span>
          )}
        </div>

        <div className="no-print flex flex-wrap gap-2 mt-4 justify-center">
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white text-slate-900 border border-slate-200 text-xs font-semibold hover:bg-slate-100"
          >
            <Printer size={15} />
            <span>
              {paperSize === 'Thermal58' ? 'Print Thermal 58mm' : 'Print A4'}
            </span>
          </button>
          <button
            type="button"
            onClick={handleDownloadPdf}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white text-slate-900 border border-slate-200 text-xs font-semibold hover:bg-slate-100"
          >
            <Download size={15} />
            <span>Download PDF</span>
          </button>
          <button
            type="button"
            onClick={handleCopyText}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white text-slate-900 border border-slate-200 text-xs font-semibold hover:bg-slate-100"
          >
            <Copy size={15} />
            <span>Copy text</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-900 text-white text-xs font-semibold"
          >
            <X size={15} />
            <span>Close</span>
          </button>
        </div>
      </div>
      </div>
    </div>
    {createPortal(
      <div className="invoice-print-portal" data-paper={paperSize}>
        <InvoicePrintContent
          invoice={invoice}
          products={products}
          business={business}
          cashierName={cashierName}
          mode={paperSize}
        />
      </div>,
      document.body,
    )}
    </>
  );
}
