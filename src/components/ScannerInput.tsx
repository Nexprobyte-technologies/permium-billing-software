import { useEffect, useRef, useState } from 'react';
import { barcodeScanner, type ScanEvent } from '../lib/barcodeScanner';

interface ScannerInputProps {
  id?: string;
  scannerId?: string;
  value?: string;
  onChange?: (value: string) => void;
  onScan: (code: string, event: ScanEvent) => void;
  placeholder?: string;
  className?: string;
  autoFocus?: boolean;
  acceptGlobal?: boolean;
  inputRef?: React.RefObject<HTMLInputElement | null>;
  ariaLabel?: string;
  disabled?: boolean;
}

/**
 * Reusable scanner-aware input. HID scanners type into the focused field; the
 * shared scanner service detects scanner-speed input and emits one clean scan
 * event on Enter/Tab (or for scanners configured with no suffix).
 */
export default function ScannerInput({
  id,
  scannerId = 'scanner-input',
  value,
  onChange,
  onScan,
  placeholder,
  className,
  autoFocus = false,
  acceptGlobal = true,
  inputRef,
  ariaLabel,
  disabled,
}: ScannerInputProps) {
  const internalRef = useRef<HTMLInputElement | null>(null);
  const [internalValue, setInternalValue] = useState('');
  const controlled = value !== undefined && onChange !== undefined;
  const currentValue = controlled ? value : internalValue;
  const onScanRef = useRef(onScan);
  onScanRef.current = onScan;
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const setValue = (next: string) => {
    if (controlled) {
      onChangeRef.current?.(next);
    } else {
      setInternalValue(next);
    }
  };

  useEffect(() => {
    if (!autoFocus) return undefined;
    const focus = () => internalRef.current?.focus();
    const timers = [0, 120, 350].map((ms) => window.setTimeout(focus, ms));
    return () => timers.forEach((timer) => window.clearTimeout(timer));
  }, [autoFocus]);

  useEffect(() => {
    return barcodeScanner.subscribe((event) => {
      const isOwn = event.scannerId === scannerId && event.source === 'scanner-input';
      const isGlobal =
        acceptGlobal &&
        (event.scannerId === 'global' || event.source === 'serial' || event.scannerId === 'global');
      if (!isOwn && !isGlobal) return;
      onScanRef.current(event.code, event);
      if (isOwn) {
        setValue('');
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scannerId, acceptGlobal, controlled]);

  const assignRef = (node: HTMLInputElement | null) => {
    internalRef.current = node;
    if (inputRef) {
      (inputRef as React.MutableRefObject<HTMLInputElement | null>).current = node;
    }
  };

  return (
    <input
      ref={assignRef}
      id={id}
      type="text"
      inputMode="text"
      autoComplete="off"
      autoCorrect="off"
      spellCheck={false}
      aria-label={ariaLabel}
      aria-disabled={disabled}
      disabled={disabled}
      data-barcode-scanner="true"
      data-scanner-id={scannerId}
      value={currentValue}
      onChange={(e) => setValue(e.target.value)}
      onKeyDown={(e) => {
        if (e.key !== 'Enter' && e.key !== 'Tab') return;
        const raw = String(e.currentTarget.value ?? '').trim();
        if (!raw) return;
        e.preventDefault();
        e.stopPropagation();
        setValue('');
        onScanRef.current(raw, {
          code: raw,
          source: 'scanner-input',
          scannerId,
          at: Date.now(),
        });
      }}
      onPaste={(e) => {
        const pasted = e.clipboardData.getData('text');
        if (!pasted) return;
        e.preventDefault();
        const combined = `${currentValue}${pasted}`.trim();
        setValue('');
        if (combined) onScanRef.current(combined, {
          code: combined,
          source: 'scanner-input',
          scannerId,
          at: Date.now(),
        });
      }}
      placeholder={placeholder}
      className={className}
    />
  );
}
