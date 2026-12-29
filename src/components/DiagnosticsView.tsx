import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Check,
  Play,
  RefreshCw,
  ScanBarcode,
  Sparkles,
  Trash2,
} from 'lucide-react';
import ScannerInput from './ScannerInput';
import type { BusinessWorkspace, ViewId } from '../types';
import { normalizeHardwareSettings } from '../../server/hardware.ts';
import { barcodeScanner, type ScanEvent } from '../lib/barcodeScanner';
import { findProductByCode, normalizeScannedCode } from '../lib/productLookup';
import {
  formatPrintResult,
  getDefaultReceiptPrinter,
  printTestPage,
} from '../lib/printer';
import {
  addDeviceLog,
  clearDeviceLogs,
  setLastScan,
  updateLastScanLookup,
  useHardwareRuntime,
} from '../lib/hardwareRuntime';

interface DiagnosticsViewProps {
  workspace: BusinessWorkspace;
  notify: (msg: string) => void;
  onNavigate?: (view: ViewId) => void;
}

interface ReceivedScan {
  code: string;
  at: number;
  source: string;
  scannerId: string;
  matchedId?: number;
  matchedName?: string;
  matchedSku?: string;
}

const cardCls =
  'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4';
const labelCls =
  'text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400';

export default function DiagnosticsView({
  workspace,
  notify,
  onNavigate,
}: DiagnosticsViewProps) {
  const { profile, products } = workspace;
  const hardware = useMemo(() => normalizeHardwareSettings(profile.hardware), [profile.hardware]);
  const runtime = useHardwareRuntime();
  const defaultPrinter = getDefaultReceiptPrinter(hardware);
  const [testInput, setTestInput] = useState('');
  const [history, setHistory] = useState<ReceivedScan[]>([]);
  const [testingPrint, setTestingPrint] = useState(false);

  useEffect(() => {
    barcodeScanner.applyHardwareSettings(hardware);
  }, [hardware]);

  const handleTestScan = (rawCode: string, event: ScanEvent) => {
    const code = normalizeScannedCode(rawCode);
    if (!code) return;
    const product = findProductByCode(products, code);
    const entry: ReceivedScan = {
      code,
      at: Date.now(),
      source: event.source,
      scannerId: event.scannerId,
      matchedId: product?.id,
      matchedName: product?.name,
      matchedSku: product?.sku,
    };
    setHistory((prev) => [entry, ...prev].slice(0, 25));
    setTestInput('');
    updateLastScanLookup(product?.id, product?.name);
    addDeviceLog(
      event.scannerId || 'scanner-test',
      product ? 'info' : 'error',
      product
        ? `Test scan matched product #${product.id}`
        : 'Test scan did not match any product exactly',
    );
  };

  const handleTestPrint = async () => {
    if (!defaultPrinter) {
      notify('No receipt printer profile is available.');
      return;
    }
    setTestingPrint(true);
    try {
      const result = await printTestPage(defaultPrinter, profile.brandName);
      notify(`Test print (${defaultPrinter.displayName}): ${formatPrintResult(result)}`);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Test print failed';
      addDeviceLog(defaultPrinter.id, 'error', message);
      notify(`Test print failed: ${message}`);
    } finally {
      setTestingPrint(false);
    }
  };

  const serialStates = Object.entries(runtime.serialScannerStates);
  const printerErrors = Object.entries(runtime.printerStates).filter(
    ([, value]) => value.status === 'error',
  );
  const serialErrors = serialStates.filter(([, value]) => value.status === 'error');
  const errorLogs = runtime.logs.filter((l) => l.level === 'error').slice(0, 5);
  const lastScan = runtime.lastScan;
  const lastScanProduct = lastScan
    ? findProductByCode(products, lastScan.code)
    : undefined;
  const lastTest = runtime.lastTestResult;

  return (
    <div className="space-y-5">
      <section className="glass rounded-xl p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold flex items-center gap-2">
              <Activity size={20} /> Device Diagnostics & Scanner Test
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-3xl">
              Test both barcode scanners and verify product lookup here. Status messages reflect
              only verified connections or real received input. A submitted print job is not
              reported as physically printed — always check the paper.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {onNavigate && (
              <>
                <button
                  type="button"
                  onClick={() => onNavigate('hardware')}
                  className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  Hardware Settings
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('billing')}
                  className="px-3 py-2 rounded-lg bg-blue-600 text-white text-xs font-semibold"
                >
                  Open Billing / POS
                </button>
              </>
            )}
          </div>
        </div>
      </section>

      <div className="grid lg:grid-cols-2 gap-4 items-start">
        <section className={cardCls}>
          <h2 className="font-bold text-sm flex items-center gap-2">
            <ScanBarcode size={16} /> Scanner input test
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Focus the field below and scan with the Orange Scanner - Model: T-2600 (1D/2D/QR) or
            Blue Scanner - Model: T-6900 (1D / Code 128). USB HID scanners type like a keyboard;
            the service detects scanner speed and
            emits one clean barcode value preserving leading zeros. Serial-mode scanners must be
            connected from Hardware Settings.
          </p>
          <div className="mt-3">
            <label htmlFor="diagnostics-scan-input" className={labelCls}>
              Live scan field
            </label>
            <ScannerInput
              id="diagnostics-scan-input"
              scannerId="test-scanner"
              value={testInput}
              onChange={setTestInput}
              onScan={handleTestScan}
              autoFocus
              placeholder="Scan any product barcode or QR code here..."
              className="w-full mt-1 px-3 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
            />
          </div>

          <div className="grid sm:grid-cols-2 gap-3 mt-4 text-xs">
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
              <div className={labelCls}>Last scanned barcode</div>
              <div className="font-mono font-bold text-base mt-1 break-all">
                {lastScan?.code || '—'}
              </div>
              {lastScan && (
                <div className="text-slate-500 dark:text-slate-400 mt-1">
                  {new Date(lastScan.at).toLocaleString()} · source: {lastScan.source} · id:{' '}
                  {lastScan.scannerId}
                </div>
              )}
            </div>
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
              <div className={labelCls}>Product lookup result</div>
              {lastScanProduct ? (
                <div className="mt-1">
                  <div className="font-bold text-emerald-700 dark:text-emerald-300">
                    <Check size={13} className="inline mr-1" />
                    {lastScanProduct.name}
                  </div>
                  <div className="font-mono text-slate-500 dark:text-slate-400">
                    SKU {lastScanProduct.sku} · Barcode {lastScanProduct.barcode}
                  </div>
                </div>
              ) : lastScan ? (
                <div className="mt-1 font-bold text-rose-700 dark:text-rose-300">
                  Product Not Found (no exact barcode / SKU / alternate barcode match)
                </div>
              ) : (
                <div className="mt-1 text-slate-500 dark:text-slate-400">No scan yet.</div>
              )}
            </div>
          </div>

          <div className="mt-4">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Received barcodes ({history.length})
              </h3>
              {history.length > 0 && (
                <button
                  type="button"
                  onClick={() => setHistory([])}
                  className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 hover:text-rose-600"
                >
                  Clear list
                </button>
              )}
            </div>
            <div className="mt-2 max-h-56 overflow-y-auto scrollthin border border-slate-200 dark:border-slate-800 rounded-lg divide-y divide-slate-100 dark:divide-slate-800">
              {history.length === 0 && (
                <div className="p-3 text-xs text-slate-500 dark:text-slate-400">
                  No scans received in this session yet.
                </div>
              )}
              {history.map((item, idx) => (
                <div key={`${item.at}-${idx}`} className="p-2.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono font-bold break-all">{item.code}</span>
                    <span className="text-slate-500 dark:text-slate-400">
                      {new Date(item.at).toLocaleTimeString()} · {item.source}
                    </span>
                  </div>
                  <div
                    className={
                      item.matchedName
                        ? 'text-emerald-700 dark:text-emerald-300 mt-0.5'
                        : 'text-rose-700 dark:text-rose-300 mt-0.5'
                    }
                  >
                    {item.matchedName
                      ? `Matched: ${item.matchedName} (SKU ${item.matchedSku})`
                      : 'Product Not Found — use Open Inventory to add/look up'}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        <div className="space-y-4">
          <section className={cardCls}>
            <h2 className="font-bold text-sm flex items-center gap-2">
              <Sparkles size={16} /> Scanner status
            </h2>
            <div className="mt-2 space-y-2 text-xs">
              {hardware.scanners.map((scanner) => {
                const serial = runtime.serialScannerStates[scanner.id];
                const recentScan =
                  lastScan &&
                  lastScan.scannerId !== 'global' &&
                  lastScan.scannerId !== 'test-scanner' &&
                  lastScan.scannerId === scanner.id;
                return (
                  <div
                    key={scanner.id}
                    className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950"
                  >
                    <div className="font-semibold">
                      {scanner.name}{' '}
                      <span className="font-normal text-slate-500 dark:text-slate-400">
                        ({scanner.brand} {scanner.model})
                      </span>
                    </div>
                    <div className="text-slate-600 dark:text-slate-400 mt-1">
                      Mode: {scanner.mode === 'hid' ? 'USB HID keyboard' : 'Web Serial'} · suffix:{' '}
                      {scanner.suffix}
                    </div>
                    {scanner.mode === 'serial' ? (
                      serial?.status === 'connected' ? (
                        <div className="text-emerald-700 dark:text-emerald-300 font-semibold mt-1">
                          Serial port connected: {serial.detail}
                        </div>
                      ) : serial?.status === 'error' ? (
                        <div className="text-rose-700 dark:text-rose-300 font-semibold mt-1">
                          Serial error: {serial.detail}
                        </div>
                      ) : (
                        <div className="text-slate-500 dark:text-slate-400 mt-1">
                          Serial port not connected. Connect it in Hardware Settings.
                        </div>
                      )
                    ) : recentScan ? (
                      <div className="text-emerald-700 dark:text-emerald-300 font-semibold mt-1">
                        Input activity verified at {new Date(lastScan!.at).toLocaleTimeString()}
                      </div>
                    ) : (
                      <div className="text-slate-500 dark:text-slate-400 mt-1">
                        No verified input activity yet. HID scanners have no browser connection API —
                        scan in the test field to verify.
                      </div>
                    )}
                  </div>
                );
              })}
              {lastScan && (lastScan.scannerId === 'global' || lastScan.scannerId === 'test-scanner') && (
                <div className="text-slate-500 dark:text-slate-400">
                  Browser HID input cannot distinguish between the two scanners; last verified input
                  was {lastScan.code} at {new Date(lastScan.at).toLocaleTimeString()}.
                </div>
              )}
            </div>
          </section>

          <section className={cardCls}>
            <h2 className="font-bold text-sm">Printer diagnostics</h2>
            <div className="grid sm:grid-cols-2 gap-3 mt-2 text-xs">
              <div>
                <div className={labelCls}>Selected default printer</div>
                <div className="font-bold mt-1">
                  {defaultPrinter?.displayName || 'No receipt printer configured'}
                </div>
                <div className="text-slate-500 dark:text-slate-400">
                  {defaultPrinter?.brand} {defaultPrinter?.model}
                </div>
              </div>
              <div>
                <div className={labelCls}>Windows driver name</div>
                <div className="font-mono mt-1">
                  {defaultPrinter?.windowsDriverName || 'Not configured'}
                </div>
                <div className="text-slate-500 dark:text-slate-400">
                  Queue: {defaultPrinter?.windowsPrinterName || 'Not set'}
                </div>
              </div>
              <div>
                <div className={labelCls}>Connection type</div>
                <div className="font-mono mt-1">
                  {defaultPrinter?.connectionType || '—'}
                </div>
                <div className="text-slate-500 dark:text-slate-400">
                  Direct printing:{' '}
                  {defaultPrinter?.directPrintEnabled ? 'Enabled' : 'Disabled'}
                </div>
              </div>
              <div>
                <div className={labelCls}>Paper / print settings</div>
                <div className="mt-1">
                  {defaultPrinter
                    ? `${defaultPrinter.paperWidthMm}mm paper / ${defaultPrinter.printableWidthMm}mm printable`
                    : '—'}
                </div>
                <div className="text-slate-500 dark:text-slate-400">
                  Density {defaultPrinter?.density ?? '—'} · Font {defaultPrinter?.fontSize ?? '—'} ·
                  Bold {defaultPrinter?.bold ? 'Yes' : 'No'}
                </div>
              </div>
            </div>

            <div className="mt-3 p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs">
              <div className="font-semibold">
                Test print result:{' '}
                {lastTest
                  ? lastTest.ok
                    ? 'Submitted (check paper output)'
                    : 'Failed'
                  : 'Not run yet'}
              </div>
              {lastTest && (
                <div
                  className={
                    lastTest.ok
                      ? 'text-slate-600 dark:text-slate-400 mt-1'
                      : 'text-rose-700 dark:text-rose-300 mt-1'
                  }
                >
                  {new Date(lastTest.at).toLocaleString()} · {lastTest.message}
                </div>
              )}
              <div className="text-slate-500 dark:text-slate-400 mt-1">
                A print bridge/spooler "submitted" response only confirms the data was accepted by
                the spooler or port. It does not confirm paper was physically printed.
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 mt-3">
              <button
                type="button"
                disabled={!defaultPrinter || testingPrint}
                onClick={handleTestPrint}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-blue-600 text-white text-xs font-semibold disabled:opacity-50"
              >
                {testingPrint ? (
                  <RefreshCw size={14} className="animate-spin" />
                ) : (
                  <Play size={14} />
                )}
                Test Print selected printer
              </button>
              <button
                type="button"
                onClick={() => onNavigate?.('hardware')}
                className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold"
              >
                Change printer / settings
              </button>
            </div>

            <div className="mt-3 space-y-1 text-xs">
              {hardware.printers.map((p) => {
                const st = runtime.printerStates[p.id];
                const statusLabel =
                  st?.status === 'connected'
                    ? 'Verified'
                    : st?.status === 'verifying'
                      ? 'Checking...'
                      : st?.status === 'error'
                        ? 'Error'
                        : 'Not verified';
                return (
                  <div key={p.id} className="flex flex-wrap justify-between gap-2">
                    <span>
                      {p.displayName} · {p.connectionType} · driver {p.windowsDriverName || '—'} ·{' '}
                      {p.directPrintEnabled ? 'direct ON' : 'direct OFF'}
                    </span>
                    <span
                      className={
                        st?.status === 'connected'
                          ? 'text-emerald-700 dark:text-emerald-300 font-semibold'
                          : st?.status === 'error'
                            ? 'text-rose-700 dark:text-rose-300 font-semibold'
                            : 'text-slate-500 dark:text-slate-400'
                      }
                    >
                      {statusLabel}
                    </span>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      </div>

      <section className={cardCls}>
        <h2 className="font-bold text-sm flex items-center gap-2">
          <AlertTriangle size={16} /> Errors & troubleshooting
        </h2>

        <div className="mt-3 grid lg:grid-cols-2 gap-4 text-xs">
          <div>
            <div className="flex items-center justify-between">
              <h3 className="font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Recent device errors / logs
              </h3>
              {runtime.logs.length > 0 && (
                <button
                  type="button"
                  onClick={clearDeviceLogs}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 hover:text-rose-600"
                >
                  <Trash2 size={12} /> Clear logs
                </button>
              )}
            </div>
            <div className="mt-2 max-h-56 overflow-y-auto scrollthin border border-slate-200 dark:border-slate-800 rounded-lg divide-y divide-slate-100 dark:divide-slate-800">
              {runtime.logs.length === 0 && (
                <div className="p-3 text-slate-500 dark:text-slate-400">
                  No device errors logged. Device logs never contain customer personal data.
                </div>
              )}
              {runtime.logs.map((log) => (
                <div key={log.id} className="p-2.5">
                  <div
                    className={
                      log.level === 'error'
                        ? 'text-rose-700 dark:text-rose-300 font-semibold'
                        : 'text-slate-700 dark:text-slate-300'
                    }
                  >
                    [{log.level.toUpperCase()}] {log.deviceId}
                  </div>
                  <div className="text-slate-600 dark:text-slate-400 break-words mt-0.5">
                    {log.message}
                  </div>
                  <div className="text-[10px] text-slate-400 mt-0.5">
                    {new Date(log.at).toLocaleString()}
                  </div>
                </div>
              ))}
            </div>
            {(printerErrors.length > 0 || serialErrors.length > 0) && (
              <div className="mt-2 p-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300">
                {printerErrors.map(([id, st]) => (
                  <div key={id}>
                    Printer {id}: {st.detail}
                  </div>
                ))}
                {serialErrors.map(([id, st]) => (
                  <div key={id}>
                    Scanner {id}: {st.detail}
                  </div>
                ))}
              </div>
            )}
            {errorLogs.length > 0 && printerErrors.length === 0 && serialErrors.length === 0 && (
              <div className="mt-2 text-rose-700 dark:text-rose-300">
                Last error: {errorLogs[0].message}
              </div>
            )}
          </div>

          <div className="space-y-2">
            <h3 className="font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Troubleshooting instructions
            </h3>
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2 leading-relaxed">
              <p>
                <b>Scanner not adding products:</b> Click the scanner field on Billing / POS and scan
                again. Verify the scanner is in USB HID keyboard mode (it should type characters
                like a keyboard). Test it in the live scan field above first. If it types slowly,
                increase "Max inter-key gap" in Hardware Settings. Check that the product barcode in
                Inventory exactly matches the printed label value (including leading zeros).
              </p>
              <p>
                <b>QR / 2D codes (Orange Scanner T-2600):</b> The scanner must be configured by its manufacturer
                configuration barcode to enable QR/2D output and a keyboard (HID) suffix of Enter or
                Tab. The billing website receives whatever text the scanner outputs, so QR content
                must match the stored product barcode or SKU (or an alternate barcode).
              </p>
              <p>
                <b>Serial scanner not connecting:</b> Web Serial is available only in Chrome/Edge
                on localhost or HTTPS. Switch the scanner to USB HID keyboard mode if Web Serial is
                not available. In serial mode, match the baud rate and set the scanner suffix to
                CR/LF (Enter). A serial connection is only shown after the port actually opens.
              </p>
              <p>
                <b>POSIFLOW POS-58 / Windows printer:</b> Install the Windows printer driver
                (driver name typically POS-58) and confirm the printer queue name in Windows
                Printers &amp; Scanners. Start the local bridge on the same computer with{' '}
                <code>npm run print-bridge</code>. In Hardware Settings set the connection type to
                "Windows installed printer", enter the exact Windows queue name and bridge URL
                (default http://127.0.0.1:9100), click Connect / Verify, then Test Print.
              </p>
              <p>
                <b>Bluetooth printers:</b> Browser Web Bluetooth only works with BLE GATT printers
                that expose a writable characteristic, and you must enter its service UUID and
                characteristic UUID. Many POSIFLOW/58mm printers use Bluetooth Classic SPP (virtual
                COM port) instead. For those, pair in Windows, install/assign the Windows printer
                driver (or COM port) and use the Windows driver + local bridge.
              </p>
              <p>
                <b>Print failed but invoice saved:</b> This is intentional — printing never creates a
                duplicate invoice or modifies stock. Fix the printer connection and reprint the
                saved invoice from its preview. Print Preview, Browser Print and Download PDF are
                separate from Direct Thermal Print.
              </p>
              <p>
                <b>Deployed website:</b> If the site is hosted on another origin, start the bridge
                with <code>BRIDGE_ALLOWED_ORIGINS=https://your-site.example</code> (and optionally
                <code>BRIDGE_TOKEN</code>), then enter the same token locally in Hardware Settings.
                Keep the bridge bound to 127.0.0.1 and never expose it to the internet.
              </p>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
