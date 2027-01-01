const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button',
  'input',
  'select',
  'textarea',
  '[tabindex]',
].join(',');

const NON_NAVIGATE_INPUT_TYPES = new Set([
  'checkbox',
  'radio',
  'button',
  'submit',
  'reset',
  'file',
  'range',
  'color',
  'hidden',
]);

function isVisible(el: HTMLElement): boolean {
  if (el.hidden || el.getAttribute('aria-hidden') === 'true') return false;
  if ((el as HTMLButtonElement).disabled) return false;
  if (el.tabIndex < 0) return false;
  const rect = el.getBoundingClientRect();
  if (rect.width === 0 && rect.height === 0) return false;
  const style = window.getComputedStyle(el);
  return style.visibility !== 'hidden' && style.display !== 'none';
}

function getFocusable(root: ParentNode): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(isVisible);
}

function handleEnter(event: KeyboardEvent) {
  if (event.key !== 'Enter') return;
  if (event.defaultPrevented || event.isComposing) return;
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;

  const target = event.target as HTMLElement | null;
  if (!target || target.isContentEditable) return;

  const tag = target.tagName;
  if (tag !== 'INPUT') return;

  const input = target as HTMLInputElement;
  if (NON_NAVIGATE_INPUT_TYPES.has(input.type)) return;
  if (input.disabled || input.readOnly) return;
  if (input.dataset.barcodeScanner === 'true') return;
  if (input.closest('form')) return;

  const scope = input.closest('[role="dialog"]') ?? document;
  const focusables = getFocusable(scope);
  const index = focusables.indexOf(input);
  if (index === -1) return;

  let next = focusables[index + 1];
  if (!next) return;

  event.preventDefault();
  next.focus();
  if (next instanceof HTMLInputElement && next.type !== 'checkbox' && next.type !== 'radio') {
    next.select?.();
  }
}

let installed = false;

export function installFormNavigation() {
  if (installed || typeof document === 'undefined') return;
  installed = true;
  document.addEventListener('keydown', handleEnter);
}
