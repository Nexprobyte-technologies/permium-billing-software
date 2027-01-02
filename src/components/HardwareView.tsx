import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Link as LinkIcon,
  Play,
  Printer,
  RefreshCw,
  Save,
  Unlink,
  X,
} from 'lucide-react';
import { api } from '../lib/api';
import type {
  BusinessWorkspace,
  HardwareSettings,
  PrinterConnectionType,
  PrinterProfile,
  RoleName,
  ScannerProfile,
  ViewId,
} from '../types';
import { normalizeHardwareSettings } from '../../server/hardware.ts';
import { barcodeScanner } from '../lib/barcodeScanner';
import {
  disconnectPrinter,
  formatPrintResult,
  getDefaultLabelPrinter,
  getDefaultReceiptPrinter,
  printTestPage,
  setBridgeToken,
  verifyPrinterConnection,
} from '../lib/printer';
import { useHardwareRuntime } from '../lib/hardwareRuntime';
import { setSerialScannerState } from '../lib/hardwareRuntime';

interface HardwareViewProps {
  workspace: BusinessWorkspace;
  activeRole: RoleName;
  onUpdateWorkspace: (biz: BusinessWorkspace) => void;
  notify: (msg: string) => void;
  onNavigate?: (view: ViewId) => void;
}

const CONNECTION_LABELS: Record<PrinterConnectionType, string> = {
  'windows-driver': 'Windows installed printer (USB / Bluetooth via driver + local bridge)',
  network: 'Network / Ethernet ESC/POS (via local bridge)',
  'web-serial': 'Direct Web Serial (USB / COM port, Chrome/Edge)',
  'web-bluetooth': 'Direct Web Bluetooth BLE GATT (auto-discover or service + characteristic UUID)',
  'browser-print': 'Browser / Windows print dialog only (not direct thermal)',
};

const inputCls =
  'w-full px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs';
const labelCls =
  'block text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1';

export default function HardwareView({
  workspace,
  activeRole,
  onUpdateWorkspace,
  notify,
  onNavigate,
}: HardwareViewProps) {
  const { profile } = workspace;
  const runtime = useHardwareRuntime();
  const [hardware, setHardware] = useState<HardwareSettings>(() =>
    normalizeHardwareSettings(profile.hardware),
  );
  const [saving, setSaving] = useState(false);
  const [busyDevice, setBusyDevice] = useState<string | null>(null);
  const [bridgeTokenInput, setBridgeTokenInput] = useState('');

  useEffect(() => {
    setHardware(normalizeHardwareSettings(profile.hardware));
  }, [profile]);

  useEffect(() => {
    barcodeScanner.applyHardwareSettings(hardware);
  }, [hardware]);

  const isOwner = activeRole === 'Owner';
  const defaultPrinter = getDefaultReceiptPrinter(hardware);
  const webSerialSupported = barcodeScanner.isWebSerialSupported();

  const updateScanner = (id: string, patch: Partial<ScannerProfile>) => {
    setHardware((prev) => ({
      ...prev,
      scanners: prev.scanners.map((s) => (s.id === id ? { ...s, ...patch } : s)),
    }));
  };

  const updatePrinter = (id: string, patch: Partial<PrinterProfile>) => {
    setHardware((prev) => ({
      ...prev,
      printers: prev.printers.map((p) => (p.id === id ? { ...p, ...patch } : p)),
    }));
  };

  const handleSave = async () => {
    if (!isOwner) {
      notify('Only Owner can save hardware settings.');
      return;
    }
    setSaving(true);
    try {
      const sanitized = normalizeHardwareSettings(hardware);
      const res = await api.updateProfile(profile.id, { hardware: sanitized });
      onUpdateWorkspace(res.business);
      setHardware(normalizeHardwareSettings(res.business.profile.hardware));
      if (sanitized.autoPrintAfterSave) {
        const dp = getDefaultReceiptPrinter(sanitized);
        if (!dp?.directPrintEnabled) {
          notify(
            'Hardware settings saved. Auto print stays off until the default printer has Direct Thermal Print enabled.',
          );
          return;
        }
      }
      notify('Hardware / device settings saved');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to save hardware settings');
    } finally {
      setSaving(false);
    }
  };

  const handleSerialScanner = async (scanner: ScannerProfile, connect: boolean) => {
    setBusyDevice(scanner.id);
    try {
      if (connect) {
        await barcodeScanner.connectSerialScanner(scanner.id, {
          baudRate: scanner.baudRate,
          name: scanner.name,
        });
        notify(`Serial scanner "${scanner.name}" connected`);
      } else {
        await barcodeScanner.disconnectSerialScanner(scanner.id);
        notify(`Serial scanner "${scanner.name}" disconnected`);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Serial scanner error';
      setSerialScannerState(scanner.id, 'error', message);
      notify(message);
    } finally {
      setBusyDevice(null);
    }
  };

  const handlePrinterConnect = async (printer: PrinterProfile) => {
    setBusyDevice(printer.id);
    try {
      const detail = await verifyPrinterConnection(printer);
      notify(`${printer.displayName}: ${detail}`);
    } catch (err) {
      notify(`${printer.displayName}: ${err instanceof Error ? err.message : 'Connection failed'}`);
    } finally {
      setBusyDevice(null);
    }
  };

  const handlePrinterDisconnect = async (printer: PrinterProfile) => {
    setBusyDevice(printer.id);
    try {
      await disconnectPrinter(printer);
      notify(`${printer.displayName} disconnected`);
    } finally {
      setBusyDevice(null);
    }
  };

  const handleTestPrint = async (printer: PrinterProfile) => {
    setBusyDevice(printer.id);
    try {
      const result = await printTestPage(printer, profile.brandName);
      notify(`${printer.displayName} test print: ${formatPrintResult(result)}`);
    } catch (err) {
      notify(
        `${printer.displayName} test print failed: ${err instanceof Error ? err.message : 'Unknown error'}`,
      );
    } finally {
      setBusyDevice(null);
    }
  };

  const applyBridgeToken = () => {
    setBridgeToken(bridgeTokenInput);
    setBridgeTokenInput('');
    notify(
      bridgeTokenInput
        ? 'Bridge token saved in this browser only (not sent to the server).'
        : 'Bridge token cleared from this browser.',
    );
  };

  return (
    <div className="space-y-5">
      <section className="glass rounded-xl p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold flex items-center gap-2">
              <Printer size={20} /> Hardware / Device Settings
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-3xl">
              Configure both barcode scanners and both thermal printers here. Connection status is
              only shown after this browser actually verifies the device or receives scanner input.
              Direct thermal printing is optional and never auto-prints until you enable it.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {onNavigate && (
              <>
                <button
                  type="button"
                  onClick={() => onNavigate('diagnostics')}
                  className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  Scanner Test & Diagnostics
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('billing')}
                  className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  Back to Billing / POS
                </button>
              </>
            )}
          </div>
        </div>

        {!isOwner && (
          <div className="mt-3 p-3 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs font-medium text-amber-800 dark:text-amber-200 flex items-start gap-2">
            <AlertTriangle size={14} className="shrink-0 mt-0.5" />
            <span>
              Active role is {activeRole}. Only Owner can save hardware settings; you can still run
              scanner and printer tests below.
            </span>
          </div>
        )}

        <div className="grid md:grid-cols-2 gap-3 mt-4">
          <label className="flex items-start gap-2 p-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs cursor-pointer">
            <input
              type="checkbox"
              checked={hardware.autoFocusScanner}
              onChange={(e) => setHardware((prev) => ({ ...prev, autoFocusScanner: e.target.checked }))}
              className="mt-0.5"
            />
            <span>
              <b>Keep scanner field focused on Billing / POS</b>
              <span className="block text-slate-500 dark:text-slate-400 mt-0.5">
                Focus returns after a scan, but clicking another form field is never blocked.
              </span>
            </span>
          </label>
          <label className="flex items-start gap-2 p-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs cursor-pointer">
            <input
              type="checkbox"
              checked={hardware.autoPrintAfterSave}
              onChange={(e) =>
                setHardware((prev) => ({ ...prev, autoPrintAfterSave: e.target.checked }))
              }
              className="mt-0.5"
            />
            <span>
              <b>Auto-print receipt after saving an invoice (optional)</b>
              <span className="block text-slate-500 dark:text-slate-400 mt-0.5">
                Only works when the default printer has Direct Thermal Print enabled. Default is off.
              </span>
            </span>
          </label>
        </div>
      </section>

      <section className="space-y-4">
        <h2 className="text-base font-bold">Barcode scanners</h2>
        {hardware.scanners.map((scanner) => {
          const serialState = runtime.serialScannerStates[scanner.id];
          const lastScan =
            runtime.lastScan &&
            (runtime.lastScan.scannerId === scanner.id ||
              runtime.lastScan.source === 'serial' ||
              runtime.lastScan.source === 'hid' ||
              runtime.lastScan.source === 'global')
              ? runtime.lastScan
              : null;
          return (
            <div
              key={scanner.id}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="font-bold text-sm">{scanner.name}</div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    {scanner.brand} {scanner.model} · ID {scanner.id}
                  </div>
                </div>
                <label className="inline-flex items-center gap-2 text-xs font-semibold">
                  <input
                    type="checkbox"
                    checked={scanner.enabled}
                    onChange={(e) => updateScanner(scanner.id, { enabled: e.target.checked })}
                  />
                  Enabled
                </label>
              </div>

              <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 mt-3">
                <div>
                  <label className={labelCls}>Display name</label>
                  <input
                    value={scanner.name}
                    onChange={(e) => updateScanner(scanner.id, { name: e.target.value })}
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className={labelCls}>Brand</label>
                  <input
                    value={scanner.brand}
                    onChange={(e) => updateScanner(scanner.id, { brand: e.target.value })}
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className={labelCls}>Model</label>
                  <input
                    value={scanner.model}
                    onChange={(e) => updateScanner(scanner.id, { model: e.target.value })}
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className={labelCls}>Input mode</label>
                  <select
                    value={scanner.mode}
                    onChange={(e) =>
                      updateScanner(scanner.id, { mode: e.target.value as ScannerProfile['mode'] })
                    }
                    className={inputCls}
                  >
                    <option value="hid">USB HID keyboard (no plugin)</option>
                    <option value="serial">Virtual serial (Web Serial)</option>
                  </select>
                </div>
                <div>
                  <label className={labelCls}>Suffix</label>
                  <select
                    value={scanner.suffix}
                    onChange={(e) =>
                      updateScanner(scanner.id, {
                        suffix: e.target.value as ScannerProfile['suffix'],
                      })
                    }
                    className={inputCls}
                  >
                    <option value="enter">Enter</option>
                    <option value="tab">Tab</option>
                    <option value="none">None (idle timeout)</option>
                  </select>
                </div>
                <div>
                  <label className={labelCls}>Min barcode length</label>
                  <input
                    type="number"
                    min={1}
                    max={64}
                    value={scanner.minLength}
                    onChange={(e) =>
                      updateScanner(scanner.id, { minLength: Number(e.target.value) || 4 })
                    }
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className={labelCls}>Max inter-key gap (ms)</label>
                  <input
                    type="number"
                    min={10}
                    max={500}
                    value={scanner.maxInterKeyMs}
                    onChange={(e) =>
                      updateScanner(scanner.id, { maxInterKeyMs: Number(e.target.value) || 80 })
                    }
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className={labelCls}>Serial baud rate</label>
                  <input
                    type="number"
                    min={300}
                    max={115200}
                    value={scanner.baudRate}
                    onChange={(e) =>
                      updateScanner(scanner.id, { baudRate: Number(e.target.value) || 9600 })
                    }
                    className={inputCls}
                    disabled={scanner.mode !== 'serial'}
                  />
                </div>
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
                {scanner.mode === 'serial' ? (
                  <>
                    <button
                      type="button"
                      disabled={busyDevice === scanner.id || !webSerialSupported}
                      onClick={() => handleSerialScanner(scanner, true)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-blue-600 text-white font-semibold disabled:opacity-50"
                    >
                      <LinkIcon size={14} /> Connect serial scanner
                    </button>
                    <button
                      type="button"
                      disabled={busyDevice === scanner.id}
                      onClick={() => handleSerialScanner(scanner, false)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 font-semibold"
                    >
                      <Unlink size={14} /> Disconnect
                    </button>
                    {!webSerialSupported && (
                      <span className="text-amber-600 dark:text-amber-400">
                        Web Serial is not available in this browser/environment. Use Chrome/Edge on
                        localhost or HTTPS, or set the scanner to USB HID keyboard mode.
                      </span>
                    )}
                  </>
                ) : (
                  <span className="text-slate-500 dark:text-slate-400">
                    USB HID keyboard mode does not expose a browser connection API. Status is only
                    shown after a real scan is received.
                  </span>
                )}
                {serialState && serialState.status === 'connected' && (
                  <span className="px-2 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 font-semibold">
                    Serial port connected: {serialState.detail}
                  </span>
                )}
                {serialState && serialState.status === 'error' && (
                  <span className="px-2 py-1 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 font-semibold">
                    Serial error: {serialState.detail}
                  </span>
                )}
                {serialState && serialState.status === 'connecting' && (
                  <span className="px-2 py-1 rounded-lg bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 font-semibold">
                    {serialState.detail}
                  </span>
                )}
                {lastScan && (
                  <span className="px-2 py-1 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono">
                    Last input verified: {lastScan.code} ({new Date(lastScan.at).toLocaleTimeString()})
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </section>

      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-bold">Thermal printers &amp; barcode label printer</h2>
          <div className="text-xs text-slate-500 dark:text-slate-400 space-y-0.5 text-right">
            {defaultPrinter && (
              <div>
                Default billing receipt printer:{' '}
                <b className="text-slate-800 dark:text-slate-200">{defaultPrinter.displayName}</b>
              </div>
            )}
            <div>
              Default barcode label printer:{' '}
              <b className="text-slate-800 dark:text-slate-200">
                {getDefaultLabelPrinter(hardware)?.displayName || 'Not configured'}
              </b>
            </div>
          </div>
        </div>
        <div className="p-3 rounded-lg border border-indigo-200 dark:border-indigo-900 bg-indigo-50/60 dark:bg-indigo-950/30 text-xs text-slate-700 dark:text-slate-300">
          <b>P58D / Shreyans SRS58D barcode label printer profile</b> is separate from POSIFLOW.
          Direct Thermal · 203 DPI (8 dots/mm) · max paper 58mm · effective printable ~48mm ·
          USB + Bluetooth · thermal sticker labels and receipt paper · label gap sensor supported.
          Barcode labels can use the browser/Windows print dialog, or direct Bluetooth label
          printing (ESC/POS 203 DPI raster via Web Bluetooth BLE GATT) from the Barcode Label
          dialog in Chrome/Edge. Classic SPP/COM Bluetooth is not accessible to browsers — pair it
          in Windows and use the Windows dialog or driver + bridge. Selecting this profile here
          does not mean the printer is connected.
        </div>

        {hardware.printers.map((printer) => {
          const state = runtime.printerStates[printer.id] || {
            status: 'idle' as const,
            detail: 'Not connected or verified yet.',
            transport: printer.connectionType,
          };
          const busy = busyDevice === printer.id;
          const isBridge = printer.connectionType === 'windows-driver' || printer.connectionType === 'network';
          return (
            <div
              key={printer.id}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="font-bold text-sm flex items-center gap-2">
                    <Printer size={15} /> {printer.displayName}
                    {printer.id === hardware.defaultPrinterId && printer.role === 'receipt' && (
                      <span className="px-2 py-0.5 rounded bg-blue-600 text-white text-[10px] font-bold">
                        DEFAULT RECEIPT
                      </span>
                    )}
                    {printer.id === hardware.defaultLabelPrinterId && printer.role === 'label' && (
                      <span className="px-2 py-0.5 rounded bg-violet-600 text-white text-[10px] font-bold">
                        DEFAULT BARCODE LABEL
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    ID {printer.id} · {printer.brand || 'Brand not set'} {printer.model}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-3 text-xs font-semibold">
                  {printer.role === 'receipt' && (
                    <label className="inline-flex items-center gap-1.5">
                      <input
                        type="radio"
                        name="default-receipt-printer"
                        checked={hardware.defaultPrinterId === printer.id}
                        onChange={() =>
                          setHardware((prev) => ({ ...prev, defaultPrinterId: printer.id }))
                        }
                      />
                      Default billing receipt
                    </label>
                  )}
                  {printer.role === 'label' && (
                    <label className="inline-flex items-center gap-1.5">
                      <input
                        type="radio"
                        name="default-label-printer"
                        checked={hardware.defaultLabelPrinterId === printer.id}
                        onChange={() =>
                          setHardware((prev) => ({ ...prev, defaultLabelPrinterId: printer.id }))
                        }
                      />
                      Default barcode label
                    </label>
                  )}
                  <label className="inline-flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={printer.enabled}
                      onChange={(e) => updatePrinter(printer.id, { enabled: e.target.checked })}
                    />
                    Enabled
                  </label>
                </div>
              </div>

              <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3 mt-3">
                <div>
                  <label className={labelCls}>Display name</label>
                  <input
                    value={printer.displayName}
                    onChange={(e) => updatePrinter(printer.id, { displayName: e.target.value })}
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className={labelCls}>Brand</label>
                  <input
                    value={printer.brand}
                    onChange={(e) => updatePrinter(printer.id, { brand: e.target.value })}
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className={labelCls}>Model</label>
                  <input
                    value={printer.model}
                    onChange={(e) => updatePrinter(printer.id, { model: e.target.value })}
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className={labelCls}>Windows driver name</label>
                  <input
                    value={printer.windowsDriverName}
                    onChange={(e) =>
                      updatePrinter(printer.id, { windowsDriverName: e.target.value })
                    }
                    placeholder="e.g. POS-58"
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className={labelCls}>Windows printer queue name</label>
                  <input
                    value={printer.windowsPrinterName}
                    onChange={(e) =>
                      updatePrinter(printer.id, { windowsPrinterName: e.target.value })
                    }
                    placeholder="Name shown in Windows Printers"
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className={labelCls}>Connection type</label>
                  <select
                    value={printer.connectionType}
                    onChange={(e) =>
                      updatePrinter(printer.id, {
                        connectionType: e.target.value as PrinterConnectionType,
                      })
                    }
                    className={inputCls}
                  >
                    {(Object.keys(CONNECTION_LABELS) as PrinterConnectionType[]).map((key) => (
                      <option key={key} value={key}>
                        {CONNECTION_LABELS[key]}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className={labelCls}>Printing role</label>
                  <select
                    value={printer.role}
                    onChange={(e) =>
                      updatePrinter(printer.id, { role: e.target.value as PrinterProfile['role'] })
                    }
                    className={inputCls}
                  >
                    <option value="receipt">Receipt printing</option>
                    <option value="label">Label printing</option>
                  </select>
                </div>
                <div>
                  <label className={labelCls}>Paper width (mm)</label>
                  <input
                    type="number"
                    min={20}
                    max={120}
                    value={printer.paperWidthMm}
                    onChange={(e) =>
                      updatePrinter(printer.id, { paperWidthMm: Number(e.target.value) || 58 })
                    }
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className={labelCls}>Printable width (mm)</label>
                  <input
                    type="number"
                    min={15}
                    max={110}
                    value={printer.printableWidthMm}
                    onChange={(e) =>
                      updatePrinter(printer.id, {
                        printableWidthMm: Number(e.target.value) || 48,
                      })
                    }
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className={labelCls}>Print density (0-3, if supported)</label>
                  <select
                    value={printer.density}
                    onChange={(e) =>
                      updatePrinter(printer.id, { density: Number(e.target.value) })
                    }
                    className={inputCls}
                  >
                    {[0, 1, 2, 3].map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className={labelCls}>Print font size</label>
                  <select
                    value={printer.fontSize}
                    onChange={(e) =>
                      updatePrinter(printer.id, { fontSize: Number(e.target.value) })
                    }
                    className={inputCls}
                  >
                    <option value={1}>Normal</option>
                    <option value={2}>Large (double height)</option>
                    <option value={3}>XL (double width + height)</option>
                    <option value={4}>XXL (double width + height)</option>
                  </select>
                </div>
                <div className="flex flex-wrap gap-4 items-center pt-5">
                  <label className="inline-flex items-center gap-2 text-xs font-semibold">
                    <input
                      type="checkbox"
                      checked={printer.bold}
                      onChange={(e) => updatePrinter(printer.id, { bold: e.target.checked })}
                    />
                    Bold text
                  </label>
                  <label className="inline-flex items-center gap-2 text-xs font-semibold">
                    <input
                      type="checkbox"
                      checked={printer.directPrintEnabled}
                      onChange={(e) =>
                        updatePrinter(printer.id, { directPrintEnabled: e.target.checked })
                      }
                    />
                    Enable Direct Thermal Print
                  </label>
                </div>
                {isBridge && (
                  <>
                    <div>
                      <label className={labelCls}>Local print bridge URL</label>
                      <input
                        value={printer.bridgeUrl}
                        onChange={(e) => updatePrinter(printer.id, { bridgeUrl: e.target.value })}
                        placeholder="http://127.0.0.1:9100"
                        className={inputCls}
                      />
                    </div>
                    <div>
                      <label className={labelCls}>Network host / IP (network mode)</label>
                      <input
                        value={printer.networkHost}
                        onChange={(e) =>
                          updatePrinter(printer.id, { networkHost: e.target.value })
                        }
                        placeholder="192.168.1.50"
                        className={inputCls}
                      />
                    </div>
                    <div>
                      <label className={labelCls}>Network port</label>
                      <input
                        type="number"
                        value={printer.networkPort}
                        onChange={(e) =>
                          updatePrinter(printer.id, {
                            networkPort: Number(e.target.value) || 9100,
                          })
                        }
                        className={inputCls}
                      />
                    </div>
                  </>
                )}
                {(printer.connectionType === 'web-serial' ||
                  printer.connectionType === 'windows-driver' ||
                  printer.connectionType === 'network') && (
                  <>
                    <div>
                      <label className={labelCls}>COM port (serial bridge mode)</label>
                      <input
                        value={printer.comPort}
                        onChange={(e) => updatePrinter(printer.id, { comPort: e.target.value })}
                        placeholder="COM3"
                        className={inputCls}
                      />
                    </div>
                    <div>
                      <label className={labelCls}>Baud rate</label>
                      <input
                        type="number"
                        value={printer.baudRate}
                        onChange={(e) =>
                          updatePrinter(printer.id, { baudRate: Number(e.target.value) || 9600 })
                        }
                        className={inputCls}
                      />
                    </div>
                  </>
                )}
                {(printer.connectionType === 'web-bluetooth' ||
                  printer.role === 'receipt' ||
                  printer.role === 'label') && (
                  <>
                    <div>
                      <label className={labelCls}>BLE device name prefix (optional)</label>
                      <input
                        value={printer.bluetoothDeviceNamePrefix}
                        onChange={(e) =>
                          updatePrinter(printer.id, {
                            bluetoothDeviceNamePrefix: e.target.value,
                          })
                        }
                        placeholder="e.g. POSIFLOW"
                        className={inputCls}
                      />
                    </div>
                    <div>
                      <label className={labelCls}>BLE GATT service UUID (optional — auto-discover if blank)</label>
                      <input
                        value={printer.bluetoothServiceUuid}
                        onChange={(e) =>
                          updatePrinter(printer.id, { bluetoothServiceUuid: e.target.value })
                        }
                        placeholder="0000xxxx-0000-1000-8000-00805f9b34fb"
                        className={`${inputCls} font-mono`}
                      />
                    </div>
                    <div>
                      <label className={labelCls}>BLE write characteristic UUID (optional — auto-discover if blank)</label>
                      <input
                        value={printer.bluetoothCharacteristicUuid}
                        onChange={(e) =>
                          updatePrinter(printer.id, {
                            bluetoothCharacteristicUuid: e.target.value,
                          })
                        }
                        placeholder="0000xxxx-0000-1000-8000-00805f9b34fb"
                        className={`${inputCls} font-mono`}
                      />
                    </div>
                  </>
                )}
              </div>

              {printer.role === 'label' && (
                <div className="mt-3 p-3 rounded-lg bg-violet-50 dark:bg-violet-950/30 border border-violet-200 dark:border-violet-900 text-[11px] text-slate-700 dark:text-slate-300">
                  <b>Label printer setup:</b> P58D / SRS58D · Direct Thermal · 203 DPI (8 dots/mm) ·
                  printable ~48mm · USB &amp; Bluetooth · thermal sticker labels / receipt paper ·
                  label gap sensor. Use the Barcode Label dialog for browser/Windows printing or
                  direct Bluetooth ESC/POS label printing (Chrome/Edge Web Bluetooth BLE GATT; leave
                  UUIDs blank to auto-discover common printer services). The browser cannot verify
                  physical output.
                </div>
              )}

              <div className="mt-3 p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs">
                <div className="font-semibold">
                  Connection status:{' '}
                  {state.status === 'connected'
                    ? 'Verified'
                    : state.status === 'verifying'
                      ? 'Checking...'
                      : state.status === 'error'
                        ? 'Error'
                        : 'Not verified'}
                </div>
                <div
                  className={
                    state.status === 'error'
                      ? 'text-rose-700 dark:text-rose-300 mt-1'
                      : 'text-slate-500 dark:text-slate-400 mt-1'
                  }
                >
                  {state.detail}
                </div>
                {(printer.connectionType === 'web-bluetooth' || printer.role === 'receipt') &&
                  (!printer.bluetoothServiceUuid || !printer.bluetoothCharacteristicUuid) && (
                    <div className="text-amber-700 dark:text-amber-300 mt-1">
                      No BLE UUIDs configured — ShopiQ will try to auto-discover a writable GATT
                      characteristic on the selected device. In the Invoice Preview, use
                      &quot;Connect Bluetooth&quot; / &quot;Print Receipt (Bluetooth)&quot; to print
                      the POSIFLOW receipt over BLE alongside its normal connection. If the printer
                      uses Classic SPP/COM Bluetooth, browsers cannot connect directly; pair it in
                      Windows and use the Windows dialog or driver + bridge.
                    </div>
                  )}
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-2">
                {printer.connectionType !== 'browser-print' && (
                  <>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handlePrinterConnect(printer)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-blue-600 text-white text-xs font-semibold disabled:opacity-50"
                    >
                      {busy ? <RefreshCw size={14} className="animate-spin" /> : <LinkIcon size={14} />}
                      Connect / Verify
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handlePrinterDisconnect(printer)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold disabled:opacity-50"
                    >
                      <Unlink size={14} /> Disconnect
                    </button>
                  </>
                )}
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleTestPrint(printer)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold disabled:opacity-50"
                >
                  <Play size={14} /> Test Print
                </button>
                {!printer.directPrintEnabled && (
                  <span className="text-[11px] text-amber-700 dark:text-amber-300">
                    Direct Thermal Print is disabled for this profile.
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </section>

      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
        <h2 className="font-bold text-sm">Local print bridge token (optional, local browser only)</h2>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
          If you started the Windows bridge with BRIDGE_TOKEN, enter it here. It is stored only in
          this browser's localStorage and never sent to the ShopiQ server or shown in logs.
        </p>
        <div className="flex flex-wrap gap-2 mt-3">
          <input
            type="password"
            autoComplete="off"
            value={bridgeTokenInput}
            onChange={(e) => setBridgeTokenInput(e.target.value)}
            placeholder="Enter bridge token (leave blank if bridge has none)"
            className={`${inputCls} flex-1 min-w-[220px]`}
          />
          <button
            type="button"
            onClick={applyBridgeToken}
            className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold"
          >
            Apply token locally
          </button>
        </div>
      </section>

      <div className="sticky bottom-3 z-10 flex flex-wrap items-center gap-2 p-3 rounded-xl bg-white/90 dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 backdrop-blur">
        <button
          type="button"
          disabled={saving || !isOwner}
          onClick={handleSave}
          className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-indigo-600 text-white text-sm font-semibold disabled:opacity-50"
        >
          {saving ? <RefreshCw size={15} className="animate-spin" /> : <Save size={15} />}
          {saving ? 'Saving...' : 'Save Settings'}
        </button>
        <button
          type="button"
          onClick={() => {
            setHardware(normalizeHardwareSettings(profile.hardware));
            notify('Unsaved hardware changes reset');
          }}
          className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-sm font-semibold"
        >
          <X size={15} /> Reset unsaved
        </button>
        <span className="text-xs text-slate-500 dark:text-slate-400">
          <Check size={13} className="inline mr-1" />
          Settings are saved per business workspace. Device connection status is never persisted.
        </span>
      </div>
    </div>
  );
}
