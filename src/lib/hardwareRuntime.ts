import { useSyncExternalStore } from 'react';

export interface RuntimeScan {
  code: string;
  at: number;
  source: 'hid' | 'serial' | 'scanner-input' | 'global' | 'manual';
  scannerId: string;
  productId?: number;
  productName?: string;
  found?: boolean;
}

export interface DeviceLogEntry {
  id: number;
  at: number;
  deviceId: string;
  level: 'info' | 'error';
  message: string;
}

export interface PrinterRuntimeState {
  status: 'idle' | 'verifying' | 'connected' | 'error';
  detail: string;
  transport?: string;
}

export interface HardwareRuntimeState {
  lastScan: RuntimeScan | null;
  printerStates: Record<string, PrinterRuntimeState>;
  lastTestResult: {
    printerId: string;
    at: number;
    ok: boolean;
    message: string;
  } | null;
  serialScannerStates: Record<
    string,
    { status: 'disconnected' | 'connecting' | 'connected' | 'error'; detail: string }
  >;
  logs: DeviceLogEntry[];
}

let state: HardwareRuntimeState = {
  lastScan: null,
  printerStates: {},
  lastTestResult: null,
  serialScannerStates: {},
  logs: [],
};

let logSeq = 1;
const listeners = new Set<() => void>();

function emit() {
  state = { ...state };
  for (const listener of listeners) listener();
}

export function getHardwareRuntime(): HardwareRuntimeState {
  return state;
}

export function subscribeHardwareRuntime(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useHardwareRuntime(): HardwareRuntimeState {
  return useSyncExternalStore(subscribeHardwareRuntime, getHardwareRuntime, getHardwareRuntime);
}

export function setLastScan(scan: Omit<RuntimeScan, 'at'> & { at?: number }): void {
  state.lastScan = { ...scan, at: scan.at ?? Date.now(), code: String(scan.code || '') };
  emit();
}

export function updateLastScanLookup(productId: number | undefined, productName: string | undefined): void {
  if (!state.lastScan) return;
  state.lastScan = {
    ...state.lastScan,
    productId,
    productName,
    found: Boolean(productId),
  };
  emit();
}

export function setPrinterRuntimeState(printerId: string, next: PrinterRuntimeState): void {
  state.printerStates = { ...state.printerStates, [printerId]: next };
  emit();
}

export function setLastTestResult(result: {
  printerId: string;
  ok: boolean;
  message: string;
}): void {
  state.lastTestResult = { ...result, at: Date.now() };
  emit();
}

export function setSerialScannerState(
  scannerId: string,
  status: 'disconnected' | 'connecting' | 'connected' | 'error',
  detail: string,
): void {
  state.serialScannerStates = {
    ...state.serialScannerStates,
    [scannerId]: { status, detail },
  };
  emit();
}

export function addDeviceLog(deviceId: string, level: 'info' | 'error', message: string): void {
  const safeMessage = String(message || '')
    .replace(/[\r\n]+/g, ' ')
    .slice(0, 300);
  const entry: DeviceLogEntry = {
    id: logSeq,
    at: Date.now(),
    deviceId,
    level,
    message: safeMessage,
  };
  logSeq += 1;
  state.logs = [entry, ...state.logs].slice(0, 100);
  emit();
}

export function clearDeviceLogs(): void {
  state.logs = [];
  emit();
}
