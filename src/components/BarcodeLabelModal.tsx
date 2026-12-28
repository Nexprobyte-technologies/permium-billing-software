import { useEffect, useMemo, useState } from 'react';
import { Bluetooth, Copy, Download, Image as ImageIcon, Printer, X } from 'lucide-react';
import type { BusinessWorkspace, Product } from '../types';
import { normalizeHardwareSettings } from '../../server/hardware.ts';
import {
  LABEL_SIZE_PRESETS,
  LABEL_TEMPLATES,
  applyLabelSizePreset,
  applyLabelTemplate,
  getLabelContentMetrics,
  getProductLabelCode,
  loadLabelSettings,
  saveLabelSettings,
  validateLabelProducts,
  validateLabelSettings,
  type BarcodeLabelSettings,
  type LabelSizePreset,
} from '../lib/barcodeLabel';
import {
  disconnectPrinter,
  getDefaultLabelPrinter,
  getLabelPrinters,
  isBluetoothPrinterConnected,
  isWebBluetoothSupported,
  sendEscPosBytes,
  verifyPrinterConnection,
} from '../lib/printer';
import { buildBarcodeLabelsPdf } from '../lib/labelPdf';
import {
  buildBarcodeLabelsEscPos,
  downloadBarcodeLabelPng,
} from '../lib/labelImage';
import { useHardwareRuntime } from '../lib/hardwareRuntime';
import { downloadBytesFile } from '../lib/printer';
import { copyTextSafely, formatINR } from '../lib/billing';
import { BarcodeLabelCard, BarcodeLabelPrintPortal } from './BarcodeLabel';
import './BarcodeLabel.css';

interface BarcodeLabelModalProps {
  products: Product[];
  business: BusinessWorkspace;
  singleProduct?: Product | null;
  bulkMode?: boolean;
  notify: (msg: string) => void;
  onClose: () => void;
}

const fieldLabel =
  'block text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1';
const inputCls =
  'w-full px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100';

interface BulkRowState {
  selected: boolean;
  copies: number;
}

export default function BarcodeLabelModal({
  products,
  business,
  singleProduct,
  bulkMode = false,
  notify,
  onClose,
}: BarcodeLabelModalProps) {
  const { profile } = business;
  const hardware = useMemo(() => normalizeHardwareSettings(profile.hardware), [profile.hardware]);
  const labelPrinters = useMemo(() => getLabelPrinters(hardware), [hardware]);
  const labelPrinter = getDefaultLabelPrinter(hardware);
  const runtime = useHardwareRuntime();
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
    ? isBluetoothPrinterConnected(labelPrinter.id)
    : false;
  const bluetoothState = labelPrinter ? runtime.printerStates[labelPrinter.id] : undefined;
  const isSingle = Boolean(singleProduct) && !bulkMode;

  const [settings, setSettings] = useState<BarcodeLabelSettings>(() =>
    loadLabelSettings(profile.id),
  );
  const [singleCopies, setSingleCopies] = useState(1);
  const [previewId, setPreviewId] = useState<number>(
    singleProduct?.id || products[0]?.id || 0,
  );
  const [bulkRows, setBulkRows] = useState<Record<number, BulkRowState>>(() => {
    const initial: Record<number, BulkRowState> = {};
    for (const p of products) initial[p.id] = { selected: true, copies: 1 };
    return initial;
  });
  const [busy, setBusy] = useState(false);
  const [bluetoothBusy, setBluetoothBusy] = useState(false);

  useEffect(() => {
    saveLabelSettings(profile.id, settings);
  }, [profile.id, settings]);

  useEffect(() => {
    if (isSingle && singleProduct) setPreviewId(singleProduct.id);
  }, [isSingle, singleProduct]);

  const selectedItems = useMemo(() => {
    if (isSingle && singleProduct) {
      return [{ product: singleProduct, copies: Math.max(1, Math.min(500, singleCopies || 1)) }];
    }
    return products
      .filter((p) => bulkRows[p.id]?.selected)
      .map((p) => ({
        product: p,
        copies: Math.max(1, Math.min(500, Math.floor(bulkRows[p.id]?.copies || 1))),
      }));
  }, [isSingle, singleProduct, singleCopies, products, bulkRows]);

  const previewProduct =
    (isSingle ? singleProduct : products.find((p) => p.id === previewId)) ||
    selectedItems[0]?.product ||
    products[0] ||
    null;

  const settingsError = validateLabelSettings(settings);
  const productError = validateLabelProducts(selectedItems.map((item) => item.product));
  const previewCode = previewProduct ? getProductLabelCode(previewProduct) : '';
  const metrics = previewCode ? getLabelContentMetrics(previewCode, settings) : null;
  const warningDots = metrics && metrics.moduleDotsAt203Dpi < 2;

  const updateSettings = (patch: Partial<BarcodeLabelSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
  };

  const selectedLabelCount = selectedItems.reduce((sum, item) => sum + item.copies, 0);

  const validateForAction = (): boolean => {
    if (settingsError) {
      notify(settingsError);
      return false;
    }
    if (productError) {
      notify(productError);
      return false;
    }
    if (selectedItems.length === 0) {
      notify('Select at least one product to print labels.');
      return false;
    }
    if (!labelPrinter) {
      notify(
        'No enabled barcode label printer is configured. Open Hardware / Devices, enable P58D Barcode Label Printer, and save settings.',
      );
      return false;
    }
    return true;
  };

  const handlePrint = () => {
    if (!validateForAction()) return;
    try {
      window.print();
      notify(
        `Print dialog opened for ${selectedLabelCount} label page(s). Select ${
          labelPrinter?.displayName || 'P58D'
        } / ${labelPrinter?.windowsDriverName || 'P58D'} in the Windows dialog. The browser cannot confirm physical printing.`,
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not open the print dialog.');
    }
  };

  const handleDownloadPdf = () => {
    if (!validateForAction()) return;
    setBusy(true);
    try {
      const bytes = buildBarcodeLabelsPdf(selectedItems, settings);
      const safeCode = previewCode.replace(/[^A-Za-z0-9._-]+/g, '-') || 'label';
      const filename = isSingle
        ? `label-${safeCode}.pdf`
        : `barcode-labels-${new Date().toISOString().slice(0, 10)}.pdf`;
      downloadBytesFile(bytes, filename, 'application/pdf');
      notify(
        `Downloaded ${filename} · ${selectedLabelCount} label page(s), ${settings.widthMm} × ${settings.heightMm} mm`,
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Label PDF could not be generated.');
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadImage = async (product?: Product) => {
    const target = product || previewProduct;
    if (!target) {
      notify('No product selected for label image download.');
      return;
    }
    const error = validateLabelSettings(settings) || validateLabelProducts([target]);
    if (error) {
      notify(error);
      return;
    }
    setBusy(true);
    try {
      await downloadBarcodeLabelPng(target, settings);
      const code = getProductLabelCode(target).replace(/[^A-Za-z0-9._-]+/g, '-') || 'label';
      notify(`Downloaded label image label-${code}.png (${settings.widthMm} × ${settings.heightMm} mm)`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Label image could not be generated.');
    } finally {
      setBusy(false);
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
        'Web Bluetooth is not available in this browser. Use Chrome or Edge on localhost/HTTPS, or pair the printer in Windows and use Print Label / browser dialog.',
      );
      return;
    }
    setBluetoothBusy(true);
    try {
      const detail = await verifyPrinterConnection(bluetoothPrinter);
      notify(`Bluetooth connected: ${detail}`);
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
      notify('Bluetooth label printer disconnected.');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Bluetooth disconnect failed.');
    } finally {
      setBluetoothBusy(false);
    }
  };

  const handleBluetoothPrint = async () => {
    if (!validateForAction()) return;
    if (!bluetoothPrinter) {
      notify('No enabled barcode label printer is configured.');
      return;
    }
    if (!isWebBluetoothSupported()) {
      notify(
        'Web Bluetooth is not available in this browser. Use Chrome or Edge on localhost/HTTPS, or pair the printer in Windows and use Print Label / browser dialog.',
      );
      return;
    }
    setBluetoothBusy(true);
    try {
      if (!isBluetoothPrinterConnected(bluetoothPrinter.id)) {
        const detail = await verifyPrinterConnection(bluetoothPrinter);
        notify(`Bluetooth connected: ${detail}`);
      }
      const bytes = buildBarcodeLabelsEscPos(selectedItems, settings);
      const result = await sendEscPosBytes(bluetoothPrinter, bytes);
      if (result.ok) {
        notify(
          `Sent ${selectedLabelCount} label(s) (${bytes.length} bytes) to Bluetooth printer. Check paper output — Bluetooth/GATT write does not confirm physical printing.`,
        );
      } else {
        notify(`Bluetooth label print failed: ${result.message}`);
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Bluetooth label print failed.');
    } finally {
      setBluetoothBusy(false);
    }
  };

  const handleCopyCode = async () => {
    if (!previewCode) {
      notify('No barcode or SKU saved for this product.');
      return;
    }
    const ok = await copyTextSafely(previewCode);
    notify(ok ? `Barcode ${previewCode} copied` : 'Clipboard copy unavailable');
  };

  const selectAll = (selected: boolean) => {
    setBulkRows((prev) => {
      const next: Record<number, BulkRowState> = { ...prev };
      for (const p of products) {
        next[p.id] = { selected, copies: next[p.id]?.copies || 1 };
      }
      return next;
    });
  };

  return (
    <>
      <div
        className="fixed inset-0 z-50 bg-slate-950/70 overflow-y-auto py-6 px-3 no-print"
        onClick={onClose}
      >
        <div
          className="min-h-full flex items-start sm:items-center justify-center"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="w-full max-w-[1000px] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="font-bold text-lg text-slate-900 dark:text-slate-100">
                  {isSingle && singleProduct
                    ? `Barcode Label · ${singleProduct.name}`
                    : 'Bulk Barcode Labels'}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {isSingle && singleProduct
                    ? `Code: ${getProductLabelCode(singleProduct) || 'No barcode / SKU saved'} · Price: ${singleProduct.sell}`
                    : `${products.length} product(s) available · ${selectedLabelCount} label(s) selected`}
                </p>
              </div>
              <button
                type="button"
                aria-label="Close barcode label"
                onClick={onClose}
                className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500"
              >
                <X size={16} />
              </button>
            </div>

            <div
              className={`mt-4 p-3 rounded-lg border text-xs ${
                labelPrinter
                  ? 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
                  : 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200'
              }`}
            >
              <div>
                <b>Barcode label printer:</b>{' '}
                {labelPrinter
                  ? `${labelPrinter.displayName} (${labelPrinter.model || 'P58D / SRS58D'}) · printable ${labelPrinter.printableWidthMm}mm`
                  : 'Not configured / disabled. Enable P58D Barcode Label Printer in Hardware / Devices.'}
                {labelPrinters.length > 1 && ' · Change default in Hardware / Devices.'}
              </div>
              <div className="mt-1">
                <b>Print Label</b> opens the browser / Windows print dialog — select your{' '}
                <b>P58D / SRS58D</b> printer there. For direct Bluetooth printing use the Bluetooth
                panel below (Chrome/Edge BLE GATT + ESC/POS raster). Selecting this profile does not
                mean the printer is connected, and browser printing cannot confirm physical output.
              </div>
            </div>

            <div className="mt-3 p-3 rounded-lg border border-sky-200 dark:border-sky-900 bg-sky-50/60 dark:bg-sky-950/30 text-xs text-slate-700 dark:text-slate-300">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="font-semibold text-slate-900 dark:text-slate-100 inline-flex items-center gap-1.5">
                    <Bluetooth size={13} /> Bluetooth Direct Label Print
                  </div>
                  <div
                    className={`mt-0.5 text-[11px] ${
                      bluetoothState?.status === 'error'
                        ? 'text-rose-700 dark:text-rose-300'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {bluetoothConnected
                      ? `Connected: ${bluetoothState?.detail || 'Bluetooth GATT device connected.'}`
                      : bluetoothState?.status === 'error'
                        ? `Last error: ${bluetoothState.detail}`
                        : 'Not connected. Select your P58D / SRS58D Bluetooth printer in the browser chooser.'}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={bluetoothBusy || !bluetoothPrinter}
                    onClick={handleBluetoothConnect}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white text-xs font-semibold"
                  >
                    <Bluetooth size={13} />
                    {bluetoothBusy ? 'Working…' : bluetoothConnected ? 'Reconnect' : 'Connect Bluetooth'}
                  </button>
                  {bluetoothConnected && (
                    <button
                      type="button"
                      disabled={bluetoothBusy}
                      onClick={handleBluetoothDisconnect}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold disabled:opacity-50"
                    >
                      Disconnect
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={busy || bluetoothBusy || selectedItems.length === 0}
                    onClick={handleBluetoothPrint}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 disabled:opacity-50 text-xs font-semibold"
                  >
                    <Printer size={13} />
                    {isSingle
                      ? `Bluetooth Print${singleCopies > 1 ? ` (${singleCopies})` : ''}`
                      : `Bluetooth Print (${selectedLabelCount})`}
                  </button>
                </div>
              </div>
              <div className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
                Direct Bluetooth sends a 203 DPI ESC/POS raster label (384 dots / 48mm printable
                width) over Web Bluetooth BLE GATT. Classic SPP/COM Bluetooth printers are not
                accessible to web browsers — pair those in Windows and use <b>Print Label</b>{' '}
                (Windows dialog) or a Windows driver + local print bridge. The browser cannot
                confirm physical printing; check the label output.
              </div>
            </div>

            <div className="grid lg:grid-cols-[300px_1fr] gap-5 mt-4">
              <div className="space-y-3">
                <div>
                  <label className={fieldLabel}>Label size</label>
                  <select
                    value={settings.sizePreset}
                    onChange={(e) =>
                      setSettings((prev) =>
                        applyLabelSizePreset(prev, e.target.value as LabelSizePreset),
                      )
                    }
                    className={inputCls}
                  >
                    {LABEL_SIZE_PRESETS.map((preset) => (
                      <option key={preset.id} value={preset.id}>
                        {preset.label}
                      </option>
                    ))}
                    <option value="custom">Custom size</option>
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className={fieldLabel}>Width (mm)</label>
                    <input
                      type="number"
                      min={20}
                      max={58}
                      step={0.5}
                      value={settings.widthMm}
                      onChange={(e) =>
                        updateSettings({
                          sizePreset: 'custom',
                          widthMm: Number(e.target.value) || 55,
                        })
                      }
                      className={inputCls}
                    />
                  </div>
                  <div>
                    <label className={fieldLabel}>Height (mm)</label>
                    <input
                      type="number"
                      min={15}
                      max={120}
                      step={0.5}
                      value={settings.heightMm}
                      onChange={(e) =>
                        updateSettings({
                          sizePreset: 'custom',
                          heightMm: Number(e.target.value) || 30,
                        })
                      }
                      className={inputCls}
                    />
                  </div>
                </div>

                <div>
                  <label className={fieldLabel}>Template</label>
                  <select
                    value={settings.template}
                    onChange={(e) =>
                      setSettings((prev) =>
                        applyLabelTemplate(
                          prev,
                          e.target.value as BarcodeLabelSettings['template'],
                        ),
                      )
                    }
                    className={inputCls}
                  >
                    {LABEL_TEMPLATES.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-2 text-xs">
                  <label className="inline-flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={settings.showName}
                      onChange={(e) => updateSettings({ showName: e.target.checked })}
                    />
                    Product name
                  </label>
                  <label className="inline-flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={settings.showSku}
                      onChange={(e) => updateSettings({ showSku: e.target.checked })}
                    />
                    SKU
                  </label>
                  <label className="inline-flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={settings.showPrice}
                      onChange={(e) => updateSettings({ showPrice: e.target.checked })}
                    />
                    Price
                  </label>
                  <label className="inline-flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={settings.showHumanReadable}
                      onChange={(e) =>
                        updateSettings({ showHumanReadable: e.target.checked })
                      }
                    />
                    Barcode number
                  </label>
                  <label className="inline-flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={settings.bold}
                      onChange={(e) => updateSettings({ bold: e.target.checked })}
                    />
                    Bold text
                  </label>
                </div>

                <div>
                  <label className={fieldLabel}>Alignment</label>
                  <select
                    value={settings.alignment}
                    onChange={(e) =>
                      updateSettings({
                        alignment: e.target.value as BarcodeLabelSettings['alignment'],
                      })
                    }
                    className={inputCls}
                  >
                    <option value="left">Left</option>
                    <option value="center">Center</option>
                    <option value="right">Right</option>
                  </select>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className={fieldLabel}>Barcode mm</label>
                    <input
                      type="number"
                      min={4}
                      max={60}
                      step={0.5}
                      value={settings.barcodeHeightMm}
                      onChange={(e) =>
                        updateSettings({
                          barcodeHeightMm: Number(e.target.value) || 10,
                        })
                      }
                      className={inputCls}
                    />
                  </div>
                  <div>
                    <label className={fieldLabel}>Text pt</label>
                    <input
                      type="number"
                      min={5}
                      max={20}
                      step={0.5}
                      value={settings.textSizePt}
                      onChange={(e) =>
                        updateSettings({ textSizePt: Number(e.target.value) || 8 })
                      }
                      className={inputCls}
                    />
                  </div>
                  <div>
                    <label className={fieldLabel}>Margin mm</label>
                    <input
                      type="number"
                      min={0}
                      max={10}
                      step={0.5}
                      value={settings.marginMm}
                      onChange={(e) =>
                        updateSettings({ marginMm: Number(e.target.value) || 0 })
                      }
                      className={inputCls}
                    />
                  </div>
                </div>

                {isSingle ? (
                  <div>
                    <label className={fieldLabel}>Copies</label>
                    <input
                      type="number"
                      min={1}
                      max={500}
                      value={singleCopies}
                      onChange={(e) =>
                        setSingleCopies(Math.max(1, Math.min(500, Number(e.target.value) || 1)))
                      }
                      className={inputCls}
                    />
                  </div>
                ) : (
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => selectAll(true)}
                      className="flex-1 px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold"
                    >
                      Select all
                    </button>
                    <button
                      type="button"
                      onClick={() => selectAll(false)}
                      className="flex-1 px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold"
                    >
                      Clear
                    </button>
                  </div>
                )}

                {(settingsError || productError) && (
                  <div className="p-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs font-semibold text-rose-700 dark:text-rose-300">
                    {settingsError || productError}
                  </div>
                )}
              </div>

              <div className="space-y-4">
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                    <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Print-ready preview
                    </div>
                    <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                      {settings.widthMm} × {settings.heightMm} mm · 203 DPI · printable max 48mm
                    </div>
                  </div>
                  {previewProduct ? (
                    <div className="barcode-label-preview-frame">
                      <BarcodeLabelCard product={previewProduct} settings={settings} />
                    </div>
                  ) : (
                    <div className="p-4 text-sm text-slate-500">No product selected.</div>
                  )}
                  {previewProduct && !previewCode && (
                    <div className="mt-2 text-xs font-semibold text-rose-600 dark:text-rose-400">
                      No barcode or SKU exists for {previewProduct.name}. Add one in Inventory
                      before printing this label.
                    </div>
                  )}
                  {warningDots && (
                    <div className="mt-2 text-xs font-semibold text-amber-700 dark:text-amber-300">
                      Barcode is very dense at 203 DPI ({metrics?.moduleDotsAt203Dpi.toFixed(2)}{' '}
                      dots/module). Use a shorter barcode or wider label for reliable scanning.
                    </div>
                  )}
                </div>

                {!isSingle && (
                  <div>
                    <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2">
                      Select products &amp; copies
                    </div>
                    <div className="max-h-[260px] overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800">
                      {products.length === 0 && (
                        <div className="p-3 text-xs text-slate-500">
                          No products in this business.
                        </div>
                      )}
                      {products.map((p) => {
                        const row = bulkRows[p.id] || { selected: false, copies: 1 };
                        const code = getProductLabelCode(p);
                        const isPreview = p.id === previewProduct?.id;
                        return (
                          <div
                            key={p.id}
                            className={`flex items-center gap-2 px-2.5 py-2 text-xs ${
                              isPreview ? 'bg-indigo-50/70 dark:bg-indigo-950/30' : ''
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={row.selected}
                              onChange={(e) =>
                                setBulkRows((prev) => ({
                                  ...prev,
                                  [p.id]: { ...row, selected: e.target.checked },
                                }))
                              }
                            />
                            <button
                              type="button"
                              onClick={() => setPreviewId(p.id)}
                              className="flex-1 min-w-0 text-left"
                            >
                              <div className="font-semibold truncate text-slate-800 dark:text-slate-100">
                                {p.name}
                              </div>
                              <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                {code || 'No barcode / SKU saved'}
                              </div>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDownloadImage(p)}
                              title="Download label PNG image"
                              aria-label={`Download PNG image for ${p.name}`}
                              className="p-1.5 rounded border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                            >
                              <ImageIcon size={13} />
                            </button>
                            <label className="flex items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400">
                              Copies
                              <input
                                type="number"
                                min={1}
                                max={500}
                                value={row.copies}
                                onChange={(e) =>
                                  setBulkRows((prev) => ({
                                    ...prev,
                                    [p.id]: {
                                      ...row,
                                      copies: Math.max(
                                        1,
                                        Math.min(500, Number(e.target.value) || 1),
                                      ),
                                    },
                                  }))
                                }
                                className="w-14 px-1.5 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-right font-mono"
                              />
                            </label>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            </div>

            <div className="flex flex-wrap gap-2 mt-5">
              <button
                type="button"
                disabled={busy}
                onClick={handlePrint}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-sm font-semibold"
              >
                <Printer size={15} />
                {isSingle
                  ? `Print Label${singleCopies > 1 ? ` (${singleCopies})` : ''}`
                  : `Print Selected Labels (${selectedLabelCount})`}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={handleDownloadPdf}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-sm font-semibold text-slate-700 dark:text-slate-200 disabled:opacity-50"
              >
                <Download size={15} />
                {isSingle ? 'Download Label PDF' : 'Download Selected Labels PDF'}
              </button>
              <button
                type="button"
                disabled={busy || !previewProduct}
                onClick={() => handleDownloadImage()}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-sm font-semibold text-slate-700 dark:text-slate-200 disabled:opacity-50"
              >
                <ImageIcon size={15} />
                {isSingle ? 'Download Image (PNG)' : 'Download Preview Image (PNG)'}
              </button>
              {isSingle && previewProduct && (
                <button
                  type="button"
                  onClick={handleCopyCode}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-sm font-semibold text-slate-700 dark:text-slate-200"
                >
                  <Copy size={15} /> Copy Barcode
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                className="ml-auto px-4 py-2.5 rounded-lg bg-slate-800 hover:bg-slate-900 text-white text-sm font-semibold"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      </div>

      {previewProduct && selectedItems.length > 0 && (
        <BarcodeLabelPrintPortal items={selectedItems} settings={settings} />
      )}
    </>
  );
}
