import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Barcode,
  Check,
  Copy,
  Download,
  Eye,
  FileText,
  Pencil,
  Plus,
  ShieldAlert,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { api } from '../lib/api';
import {
  GST_RATES,
  PRODUCT_CATEGORIES,
  barcodeBars,
  copyTextSafely,
  formatINR,
  generateClientBarcode,
} from '../lib/billing';
import type { BusinessWorkspace, Product, RoleName } from '../types';

interface InventoryViewProps {
  workspace: BusinessWorkspace;
  activeRole: RoleName;
  onUpdateWorkspace: (biz: BusinessWorkspace) => void;
  notify: (msg: string) => void;
}

interface ImportRow {
  id: number;
  selected: boolean;
  name: string;
  qty: string;
  buy: string;
  sell: string;
  gst: string;
  cat: string;
  barcode: string;
}

function makeEmptyRow(): ImportRow {
  return {
    id: Date.now() + Math.random(),
    selected: true,
    name: '',
    qty: '1',
    buy: '',
    sell: '',
    gst: '18',
    cat: 'General',
    barcode: '',
  };
}

function parseInvoiceLines(raw: string): ImportRow[] {
  const lines = raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const rows: ImportRow[] = [];
  lines.forEach((line, idx) => {
    const cols = line
      .split(/[,;|\t]/)
      .map((cell) => cell.replace(/^"|"$/g, '').trim());
    if (idx === 0 && /name|product|item/i.test(cols[0]) && Number.isNaN(Number(cols[1]))) {
      return;
    }
    if (
      !cols[0] ||
      cols[0].toLowerCase().includes('total') ||
      cols[0].toLowerCase().includes('grand')
    ) {
      return;
    }
    if (cols.length < 2) return;
    rows.push({
      id: Date.now() + Math.random() + idx,
      selected: true,
      name: cols[0],
      qty: cols[1] || '1',
      buy: cols[2] || '',
      sell: cols[3] || cols[2] || '',
      gst: cols[4] || '18',
      cat: cols[5] || 'General',
      barcode: cols[6] || '',
    });
  });
  return rows;
}

function BarcodeGraphic({ code, large = false }: { code: string; large?: boolean }) {
  const bars = barcodeBars(code);
  return (
    <div className="rounded-lg p-3 bg-white text-slate-900 border border-slate-200">
      <div className="flex items-stretch" style={{ height: large ? 84 : 52 }}>
        {bars.map((flexGrow, idx) => (
          <div
            key={idx}
            style={{
              flexGrow,
              backgroundColor: idx % 2 === 0 ? '#000000' : '#ffffff',
              minWidth: 1,
            }}
          />
        ))}
      </div>
      <div
        className={`text-center font-mono font-bold mt-2 tracking-[0.14em] break-all ${
          large ? 'text-lg' : 'text-sm'
        }`}
      >
        {code}
      </div>
    </div>
  );
}

export function InventoryView({
  workspace,
  activeRole,
  onUpdateWorkspace,
  notify,
}: InventoryViewProps) {
  const { profile, products } = workspace;
  const canEdit = profile.rolePermissions[activeRole]?.editInventory ?? false;

  const [paperSize, setPaperSize] = useState<'A4' | 'A5' | 'Thermal'>('A4');
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [editing, setEditing] = useState<Product | null>(null);
  const [form, setForm] = useState({
    name: '',
    sku: '',
    barcode: '',
    hsn: '',
    cat: 'Electronics',
    buy: '',
    sell: '',
    gst: profile.taxMode === 'NON-GST' ? '0' : '18',
    stock: '',
  });
  const [showBarcodePreview, setShowBarcodePreview] = useState(false);
  const [barcodeModalProduct, setBarcodeModalProduct] = useState<Product | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);

  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploadFileName, setUploadFileName] = useState('');
  const [uploadImageUrl, setUploadImageUrl] = useState('');
  const [uploadHint, setUploadHint] = useState('');
  const [importRows, setImportRows] = useState<ImportRow[]>([]);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    return () => {
      if (uploadImageUrl) {
        URL.revokeObjectURL(uploadImageUrl);
      }
    };
  }, [uploadImageUrl]);

  const clearUploadImage = () => {
    setUploadImageUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return '';
    });
  };

  const closeUploadModal = () => {
    clearUploadImage();
    setUploadOpen(false);
  };

  const categories = useMemo(
    () => ['All', ...Array.from(new Set(products.map((p) => p.cat)))],
    [products],
  );

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (categoryFilter !== 'All' && p.cat !== categoryFilter) return false;
      if (!q) return true;
      return `${p.name} ${p.sku} ${p.barcode}`.toLowerCase().includes(q);
    });
  }, [products, categoryFilter, search]);

  const duplicateBarcodeProduct = useMemo(() => {
    const code = form.barcode.trim();
    if (!code) return undefined;
    return products.find((p) => p.barcode === code && (!editing || p.id !== editing.id));
  }, [form.barcode, products, editing]);

  const stockStats = useMemo(() => {
    const costValue = products.reduce((sum, p) => sum + p.stock * p.buy, 0);
    const lowCount = products.filter((p) => p.stock <= p.reorder).length;
    const deadCount = products.filter((p) => p.lastSoldDays >= 60).length;
    return { total: products.length, costValue, lowCount, deadCount };
  }, [products]);

  const resetForm = () => {
    setEditing(null);
    setShowBarcodePreview(false);
    setForm({
      name: '',
      sku: '',
      barcode: '',
      hsn: '',
      cat: 'Electronics',
      buy: '',
      sell: '',
      gst: profile.taxMode === 'NON-GST' ? '0' : '18',
      stock: '',
    });
  };

  const handleEditStart = (prod: Product) => {
    setEditing(prod);
    setShowBarcodePreview(false);
    setForm({
      name: prod.name,
      sku: prod.sku,
      barcode: prod.barcode,
      hsn: prod.hsn,
      cat: prod.cat,
      buy: String(prod.buy),
      sell: String(prod.sell),
      gst: String(prod.gst),
      stock: String(prod.stock),
    });
  };

  const handleSaveProduct = async () => {
    if (!canEdit) {
      notify('Current role cannot edit inventory');
      return;
    }
    if (!form.name.trim()) {
      notify('Product name is required');
      return;
    }
    setBusy(true);
    try {
      const payload = {
        name: form.name.trim(),
        sku: form.sku.trim(),
        barcode: form.barcode.trim() || generateClientBarcode(products.map((p) => p.barcode)),
        hsn: form.hsn.trim() || '—',
        cat: form.cat,
        buy: Number(form.buy) || 0,
        sell: Number(form.sell) || 0,
        gst: Number(form.gst) || 0,
        stock: Number(form.stock) || 0,
      };
      if (editing) {
        const res = await api.updateProduct(profile.id, editing.id, payload);
        onUpdateWorkspace(res.business);
        notify(`${payload.name} updated`);
      } else {
        const res = await api.addProduct(profile.id, payload);
        onUpdateWorkspace(res.business);
        notify(`${payload.name} added to inventory`);
      }
      resetForm();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to save product');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteProduct = async (prod: Product) => {
    if (!canEdit) {
      notify('Current role cannot delete inventory');
      return;
    }
    setBusy(true);
    try {
      const res = await api.deleteProduct(profile.id, prod.id);
      onUpdateWorkspace(res.business);
      notify(`${prod.name} deleted`);
      if (editing?.id === prod.id) resetForm();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to delete product');
    } finally {
      setBusy(false);
    }
  };

  const handleAdjustStock = async (prod: Product, delta: number) => {
    if (!canEdit) {
      notify('Current role cannot adjust stock');
      return;
    }
    setBusy(true);
    try {
      const res = await api.adjustStock(profile.id, prod.id, delta);
      onUpdateWorkspace(res.business);
      notify(`${prod.name}: ${delta > 0 ? `+${delta}` : delta} stock adjustment`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Stock adjustment failed');
    } finally {
      setBusy(false);
    }
  };

  const handleGenerateAllBarcodes = async () => {
    if (!canEdit) {
      notify('Current role cannot modify barcodes');
      return;
    }
    setBusy(true);
    try {
      const res = await api.generateAllBarcodes(profile.id);
      onUpdateWorkspace(res.business);
      notify(
        res.generated === 0
          ? 'Every product already has a barcode'
          : `Barcodes generated for ${res.generated} product(s)`,
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not generate barcodes');
    } finally {
      setBusy(false);
    }
  };

  const copySingleBarcode = async (code: string) => {
    if (!code) {
      notify('No barcode to copy');
      return;
    }
    const ok = await copyTextSafely(code);
    notify(ok ? `Barcode ${code} copied` : 'Copy unavailable');
  };

  const copyAllBarcodes = async () => {
    if (!products.length) {
      notify('No products to copy');
      return;
    }
    const text = products
      .map((p) => `${p.name} · ${p.barcode || 'No barcode'}`)
      .join('\n');
    const ok = await copyTextSafely(text);
    notify(ok ? 'All barcodes copied' : 'Copy unavailable');
  };

  const downloadBarcodePng = (code: string, label: string) => {
    if (!code) {
      notify('Generate a barcode first');
      return;
    }
    const canvas = document.createElement('canvas');
    canvas.width = 560;
    canvas.height = 220;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      notify('Canvas export not available');
      return;
    }
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#0f172a';
    ctx.font = '700 20px sans-serif';
    ctx.textAlign = 'center';
    if (label) {
      ctx.fillText(label.slice(0, 42), canvas.width / 2, 32);
    }
    const bars = barcodeBars(code);
    const totalFlex = bars.reduce((s, n) => s + n, 0);
    const unitWidth = (canvas.width - 64) / totalFlex;
    let x = 32;
    const y = label ? 48 : 28;
    const h = 104;
    bars.forEach((n, idx) => {
      if (idx % 2 === 0) {
        ctx.fillStyle = '#000000';
        ctx.fillRect(x, y, n * unitWidth, h);
      }
      x += n * unitWidth;
    });
    ctx.fillStyle = '#0f172a';
    ctx.font = '700 28px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(code, canvas.width / 2, y + h + 38);

    const anchor = document.createElement('a');
    anchor.href = canvas.toDataURL('image/png');
    anchor.download = `barcode-${code}.png`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    notify('Barcode PNG downloaded');
  };

  const downloadBarcodeSheetPng = () => {
    if (!products.length) {
      notify('No products in this business');
      return;
    }
    const cols = 2;
    const cellW = 560;
    const cellH = 230;
    const rows = Math.ceil(products.length / cols);
    const canvas = document.createElement('canvas');
    canvas.width = cols * cellW + 48;
    canvas.height = 76 + rows * cellH + 24;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      notify('Canvas export not available');
      return;
    }
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#0f172a';
    ctx.font = '800 26px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(String(profile.brandName || 'Barcode Sheet').slice(0, 48), 24, 42);
    ctx.fillStyle = '#475569';
    ctx.font = '600 15px sans-serif';
    ctx.fillText(
      [profile.phone ? `Phone: ${profile.phone}` : '', profile.gstin ? `GSTIN ${profile.gstin}` : '']
        .filter(Boolean)
        .join(' · ')
        .slice(0, 80),
      24,
      64,
    );

    products.forEach((p, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const x = 24 + col * cellW;
      const y = 76 + row * cellH;
      ctx.strokeStyle = '#cbd5e1';
      ctx.strokeRect(x + 4, y + 4, cellW - 8, cellH - 8);
      ctx.fillStyle = '#0f172a';
      ctx.font = '700 19px sans-serif';
      ctx.fillText(String(p.name).slice(0, 38), x + 24, y + 36);
      ctx.fillStyle = '#475569';
      ctx.font = '600 16px sans-serif';
      ctx.fillText(formatINR(p.sell), x + 24, y + 60);

      if (p.barcode) {
        const bars = barcodeBars(p.barcode);
        const totalFlex = bars.reduce((s, n) => s + n, 0);
        const unitWidth = (cellW - 96) / totalFlex;
        let bx = x + 48;
        const by = y + 78;
        const bh = 72;
        bars.forEach((n, bi) => {
          if (bi % 2 === 0) {
            ctx.fillStyle = '#000000';
            ctx.fillRect(bx, by, n * unitWidth, bh);
          }
          bx += n * unitWidth;
        });
        ctx.fillStyle = '#0f172a';
        ctx.font = '700 22px monospace';
        ctx.textAlign = 'center';
        ctx.fillText(p.barcode, x + cellW / 2, by + bh + 30);
        ctx.textAlign = 'left';
      } else {
        ctx.fillStyle = '#64748b';
        ctx.font = '600 15px sans-serif';
        ctx.fillText('No barcode', x + 24, y + 120);
      }
    });

    const anchor = document.createElement('a');
    anchor.href = canvas.toDataURL('image/png');
    anchor.download = 'barcode-sheet.png';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    notify('Barcode sheet PNG downloaded');
  };

  const handleInvoiceFile = async (file: File) => {
    setUploadFileName(file.name);
    setUploadHint('');
    clearUploadImage();

    const lower = file.name.toLowerCase();
    if (file.type.startsWith('image/')) {
      setUploadImageUrl(URL.createObjectURL(file));
      setImportRows([makeEmptyRow()]);
      setUploadHint('Image preview loaded — enter or edit items in the rows below.');
      return;
    }

    if (
      lower.endsWith('.csv') ||
      lower.endsWith('.txt') ||
      file.type.includes('csv') ||
      file.type.includes('text')
    ) {
      try {
        const text = await file.text();
        const parsed = parseInvoiceLines(text);
        if (parsed.length) {
          setImportRows(parsed);
          setUploadHint('');
        } else {
          setImportRows([makeEmptyRow()]);
          setUploadHint('No products found in this file.');
        }
      } catch {
        setImportRows([makeEmptyRow()]);
        setUploadHint('Could not read this file.');
      }
      return;
    }

    try {
      const text = await file.text();
      const parsed = parseInvoiceLines(text.replace(/[^A-Za-z0-9,\n\r;.\s-]/g, ' '));
      if (parsed.length) {
        setImportRows(parsed);
        setUploadHint('Extracted text lines — verify before importing.');
      } else {
        setImportRows([makeEmptyRow()]);
        setUploadHint('Could not parse structured rows — use the manual rows below.');
      }
    } catch {
      setImportRows([makeEmptyRow()]);
      setUploadHint('Could not read this file — use the manual rows below.');
    }
  };

  const handleImportSubmit = async () => {
    if (!canEdit) {
      notify('Current role cannot import inventory');
      return;
    }
    const chosen = importRows.filter((r) => r.selected && r.name.trim());
    if (!chosen.length) {
      notify('Select at least one product with a name');
      return;
    }
    setBusy(true);
    try {
      const res = await api.importProducts(
        profile.id,
        chosen.map((r) => ({
          name: r.name.trim(),
          qty: Number(r.qty) || 0,
          buy: Number(r.buy) || 0,
          sell: Number(r.sell) || Number(r.buy) || 0,
          gst: Number(r.gst) || 0,
          cat: r.cat || 'General',
          barcode: r.barcode.trim(),
        })),
      );
      onUpdateWorkspace(res.business);
      const dupText = res.duplicateNames.length
        ? ` · stock updated for: ${res.duplicateNames.join(', ')}`
        : '';
      notify(`Added ${res.added} new · Updated ${res.updated} existing${dupText}`);
      closeUploadModal();
      setImportRows([]);
      setUploadFileName('');
      setUploadHint('');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Import failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      {!canEdit && (
        <div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-xl p-3.5 text-sm text-amber-800 dark:text-amber-300 flex items-center gap-2">
          <ShieldAlert size={16} className="shrink-0" />
          <span>
            Role <b>{activeRole}</b> has read-only access to inventory.
          </span>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          disabled={!canEdit}
          onClick={() => {
            clearUploadImage();
            setImportRows([makeEmptyRow()]);
            setUploadFileName('');
            setUploadHint('');
            setUploadOpen(true);
          }}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-sm font-semibold transition"
        >
          <Upload size={16} /> Upload Invoice to Add Products
        </button>
        <div className="text-xs text-slate-500 dark:text-slate-400">
          CSV format example: <span className="font-mono">Name,Qty,PurchasePrice,SalePrice,GST</span>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Products
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
            {stockStats.total}
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Stock value (cost)
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
            {formatINR(stockStats.costValue)}
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Low stock
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-rose-600 dark:text-rose-400 mt-1">
            {stockStats.lowCount}
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Dead stock (60d+)
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-amber-600 dark:text-amber-400 mt-1">
            {stockStats.deadCount}
          </div>
        </div>
      </div>

      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
        <h2 className="font-bold text-base text-slate-900 dark:text-slate-100">
          {editing ? `Edit · ${editing.name}` : 'Add Product'}
        </h2>

        <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-9 gap-3 mt-3">
          <div className="col-span-2">
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
              Product name *
            </label>
            <input
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
              SKU
            </label>
            <input
              value={form.sku}
              onChange={(e) => setForm({ ...form, sku: e.target.value })}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
              HSN/SAC
            </label>
            <input
              value={form.hsn}
              onChange={(e) => setForm({ ...form, hsn: e.target.value })}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
              Purchase ₹
            </label>
            <input
              type="number"
              value={form.buy}
              onChange={(e) => setForm({ ...form, buy: e.target.value })}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm font-mono text-slate-900 dark:text-slate-100"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
              Sale ₹
            </label>
            <input
              type="number"
              value={form.sell}
              onChange={(e) => setForm({ ...form, sell: e.target.value })}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm font-mono text-slate-900 dark:text-slate-100"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
              Stock
            </label>
            <input
              type="number"
              value={form.stock}
              onChange={(e) => setForm({ ...form, stock: e.target.value })}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm font-mono text-slate-900 dark:text-slate-100"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
              Category
            </label>
            <select
              value={form.cat}
              onChange={(e) => setForm({ ...form, cat: e.target.value })}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
            >
              {PRODUCT_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
              GST %
            </label>
            <select
              value={form.gst}
              onChange={(e) => setForm({ ...form, gst: e.target.value })}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm font-mono text-slate-900 dark:text-slate-100"
            >
              {GST_RATES.map((rate) => (
                <option key={rate} value={String(rate)}>
                  {rate}%
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="mt-4 p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
          <label
            htmlFor="barcode-input"
            className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5"
          >
            Barcode (EAN-13)
          </label>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              id="barcode-input"
              value={form.barcode}
              onChange={(e) => setForm({ ...form, barcode: e.target.value })}
              placeholder="Type a barcode or generate one"
              className="flex-1 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-mono text-slate-900 dark:text-slate-100"
            />
            <button
              type="button"
              onClick={() => {
                const code = generateClientBarcode(products.map((p) => p.barcode));
                setForm((prev) => ({ ...prev, barcode: code }));
                setShowBarcodePreview(true);
                notify(`Barcode generated: ${code}`);
              }}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold shrink-0"
            >
              <Barcode size={15} /> Generate Barcode
            </button>
            <button
              type="button"
              onClick={() => {
                if (!form.barcode.trim()) {
                  const code = generateClientBarcode(products.map((p) => p.barcode));
                  setForm((prev) => ({ ...prev, barcode: code }));
                }
                setShowBarcodePreview(true);
              }}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 shrink-0"
            >
              <Eye size={15} /> Generate & Show Barcode
            </button>
          </div>

          {duplicateBarcodeProduct && (
            <div className="mt-2 text-xs font-semibold text-amber-600 dark:text-amber-400 flex items-center gap-1.5">
              <AlertTriangle size={14} /> Duplicate barcode belongs to "{duplicateBarcodeProduct.name}"
            </div>
          )}

          {showBarcodePreview && form.barcode.trim() && (
            <div className="mt-3 max-w-[420px]">
              <BarcodeGraphic code={form.barcode.trim()} />
              <div className="flex flex-wrap gap-2 mt-2">
                <button
                  type="button"
                  onClick={() => copySingleBarcode(form.barcode.trim())}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200"
                >
                  <Copy size={13} /> Copy Barcode
                </button>
                <button
                  type="button"
                  onClick={() =>
                    downloadBarcodePng(form.barcode.trim(), form.name || 'Product')
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200"
                >
                  <Download size={13} /> Download Barcode
                </button>
                <button
                  type="button"
                  onClick={() => setShowBarcodePreview(false)}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                >
                  Hide preview
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="flex flex-wrap gap-2 mt-4">
          <button
            type="button"
            disabled={busy || !canEdit}
            onClick={handleSaveProduct}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-sm font-semibold"
          >
            {editing ? (
              <>
                <Check size={15} /> Save changes
              </>
            ) : (
              <>
                <Plus size={15} /> Add product
              </>
            )}
          </button>
          {editing && (
            <button
              type="button"
              onClick={resetForm}
              className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-sm font-semibold text-slate-700 dark:text-slate-200"
            >
              Cancel edit
            </button>
          )}
        </div>
      </section>

      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
        <div className="flex flex-col sm:flex-row gap-3 sm:items-center justify-between">
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name, SKU, barcode..."
            aria-label="Search inventory"
            className="flex-1 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
          />
          <div className="flex flex-wrap gap-1.5">
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategoryFilter(cat)}
                className={`px-3 py-1.5 rounded-md border text-xs font-semibold ${
                  categoryFilter === cat
                    ? 'bg-indigo-600 text-white border-indigo-600'
                    : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap gap-2 mt-3">
          <button
            type="button"
            disabled={busy || !canEdit}
            onClick={handleGenerateAllBarcodes}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-semibold"
          >
            <Barcode size={15} /> Generate Barcode for All Products
          </button>
          <button
            type="button"
            onClick={() => setSheetOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200"
          >
            <Eye size={15} /> View Barcode Sheet
          </button>
        </div>

        <div className="overflow-x-auto mt-4">
          <table className="w-full text-sm min-w-[880px]">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
                <th className="py-2 pr-3">Product</th>
                <th className="py-2 pr-3">SKU / Barcode</th>
                <th className="py-2 pr-3">HSN</th>
                <th className="py-2 pr-3">Category</th>
                <th className="py-2 pr-3">Buy</th>
                <th className="py-2 pr-3">Sell</th>
                <th className="py-2 pr-3">Margin</th>
                <th className="py-2 pr-3">GST</th>
                <th className="py-2 pr-3">Stock</th>
                <th className="py-2 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredProducts.map((p) => {
                const margin = p.sell ? Math.round(((p.sell - p.buy) / p.sell) * 100) : 0;
                const low = p.stock <= p.reorder;
                return (
                  <tr
                    key={p.id}
                    className={`border-b border-slate-100 dark:border-slate-800/80 last:border-b-0 ${
                      low ? 'bg-rose-50/60 dark:bg-rose-950/20' : ''
                    }`}
                  >
                    <td className="py-2.5 pr-3 font-semibold text-slate-900 dark:text-slate-100">
                      {p.name}
                      {p.lastSoldDays >= 60 && (
                        <span className="ml-2 px-1.5 py-0.5 rounded border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/50 text-[10.5px] font-semibold text-amber-700 dark:text-amber-300">
                          Dead stock
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 pr-3 font-mono text-xs">
                      <div className="text-slate-800 dark:text-slate-200">{p.sku}</div>
                      <div className="text-slate-500 dark:text-slate-400">{p.barcode}</div>
                    </td>
                    <td className="py-2.5 pr-3 font-mono text-xs text-slate-600 dark:text-slate-300">
                      {p.hsn}
                    </td>
                    <td className="py-2.5 pr-3 text-slate-600 dark:text-slate-300">{p.cat}</td>
                    <td className="py-2.5 pr-3 font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      {formatINR(p.buy)}
                    </td>
                    <td className="py-2.5 pr-3 font-mono tabular-nums font-bold text-slate-900 dark:text-slate-100">
                      {formatINR(p.sell)}
                    </td>
                    <td className="py-2.5 pr-3">
                      <span
                        className={`px-2 py-0.5 rounded border text-xs font-mono font-semibold ${
                          margin >= 30
                            ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                            : 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800'
                        }`}
                      >
                        {margin}%
                      </span>
                    </td>
                    <td className="py-2.5 pr-3 font-mono text-xs">{p.gst}%</td>
                    <td className="py-2.5 pr-3">
                      <span
                        className={`px-2 py-0.5 rounded border text-xs font-mono font-semibold ${
                          low
                            ? 'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800'
                            : 'bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 border-sky-200 dark:border-sky-800'
                        }`}
                      >
                        {p.stock} {p.unit}
                        {low ? ' · LOW' : ''}
                      </span>
                    </td>
                    <td className="py-2.5 text-right whitespace-nowrap space-x-1">
                      <button
                        type="button"
                        disabled={!canEdit}
                        aria-label={`Edit ${p.name}`}
                        onClick={() => handleEditStart(p)}
                        className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40"
                      >
                        <Pencil size={13} />
                      </button>
                      <button
                        type="button"
                        aria-label={`Show barcode for ${p.name}`}
                        onClick={() => setBarcodeModalProduct(p)}
                        className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                      >
                        <Barcode size={13} />
                      </button>
                      <button
                        type="button"
                        disabled={!canEdit || busy}
                        aria-label={`Adjust stock ${p.name}`}
                        title="Add 10 units"
                        onClick={() => handleAdjustStock(p, 10)}
                        className="px-2 py-1 rounded-md border border-slate-200 dark:border-slate-700 text-xs font-mono font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40"
                      >
                        +10
                      </button>
                      <button
                        type="button"
                        disabled={!canEdit || busy}
                        aria-label={`Delete ${p.name}`}
                        onClick={() => handleDeleteProduct(p)}
                        className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-rose-600 disabled:opacity-40"
                      >
                        <Trash2 size={13} />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {filteredProducts.length === 0 && (
            <p className="text-sm text-slate-500 dark:text-slate-400 py-4">
              No products match your search.
            </p>
          )}
        </div>
      </section>

      {uploadOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/70 overflow-y-auto py-6 px-3"
          onClick={closeUploadModal}
        >
          <div
            className="min-h-full flex items-start sm:items-center justify-center"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-full max-w-[980px] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="font-bold text-lg text-slate-900 dark:text-slate-100">
                    Upload Invoice to Add Products
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    PDF · JPG · PNG · CSV · TXT
                  </p>
                </div>
                <button
                  type="button"
                  aria-label="Close"
                  onClick={closeUploadModal}
                  className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                >
                  <X size={16} />
                </button>
              </div>

              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragging(false);
                  const file = e.dataTransfer.files?.[0];
                  if (file) handleInvoiceFile(file);
                }}
                className={`mt-4 p-5 rounded-xl border-2 border-dashed text-center ${
                  dragging
                    ? 'border-indigo-500 bg-indigo-50/40 dark:bg-indigo-950/20'
                    : 'border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/40'
                }`}
              >
                <Upload size={26} className="mx-auto text-indigo-600 dark:text-indigo-400" />
                <div className="font-semibold text-sm text-slate-800 dark:text-slate-100 mt-2">
                  Drag & drop invoice here
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  or choose a file
                </div>
                <label className="mt-3 inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold cursor-pointer">
                  <Upload size={14} /> Choose File
                  <input
                    type="file"
                    className="hidden"
                    accept=".pdf,.jpg,.jpeg,.png,.csv,.txt,.xls,.xlsx"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) handleInvoiceFile(file);
                      e.target.value = '';
                    }}
                  />
                </label>

                {uploadFileName && (
                  <div className="text-xs font-semibold text-slate-700 dark:text-slate-200 mt-3 break-all">
                    {uploadFileName}
                  </div>
                )}
                {uploadImageUrl && (
                  <img
                    src={uploadImageUrl}
                    alt={uploadFileName || 'Uploaded invoice preview'}
                    className="mx-auto mt-3 max-h-[180px] rounded-lg object-contain border border-slate-200 dark:border-slate-700"
                  />
                )}
              </div>

              {uploadHint && (
                <div className="mt-3 text-xs font-semibold text-amber-600 dark:text-amber-400">
                  {uploadHint}
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2 mt-4">
                <button
                  type="button"
                  onClick={() =>
                    setImportRows((prev) => prev.map((r) => ({ ...r, selected: true })))
                  }
                  className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200"
                >
                  Select all
                </button>
                <button
                  type="button"
                  onClick={() => setImportRows((prev) => [...prev, makeEmptyRow()])}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200"
                >
                  <Plus size={14} /> Add Product Row
                </button>
                <span className="ml-auto text-xs text-slate-500 dark:text-slate-400">
                  {importRows.length} Preview product(s)
                </span>
              </div>

              <div className="overflow-x-auto mt-3">
                <table className="w-full text-xs min-w-[820px]">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-[11px] uppercase text-slate-500 dark:text-slate-400">
                      <th className="py-2 pr-2" />
                      <th className="py-2 pr-2">Product Name</th>
                      <th className="py-2 pr-2">Qty</th>
                      <th className="py-2 pr-2">Purchase ₹</th>
                      <th className="py-2 pr-2">Sale ₹</th>
                      <th className="py-2 pr-2">GST %</th>
                      <th className="py-2 pr-2">Category</th>
                      <th className="py-2 pr-2">Barcode</th>
                      <th className="py-2" />
                    </tr>
                  </thead>
                  <tbody>
                    {importRows.map((row, idx) => (
                      <tr key={row.id} className="border-b border-slate-100 dark:border-slate-800">
                        <td className="py-2 pr-2">
                          <input
                            type="checkbox"
                            checked={row.selected}
                            aria-label={`Select ${row.name || 'product'}`}
                            onChange={(e) =>
                              setImportRows((prev) =>
                                prev.map((r, i) =>
                                  i === idx ? { ...r, selected: e.target.checked } : r,
                                ),
                              )
                            }
                          />
                        </td>
                        <td className="py-2 pr-2">
                          <input
                            value={row.name}
                            placeholder="Product Name"
                            onChange={(e) =>
                              setImportRows((prev) =>
                                prev.map((r, i) =>
                                  i === idx ? { ...r, name: e.target.value } : r,
                                ),
                              )
                            }
                            className="w-44 px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
                          />
                        </td>
                        <td className="py-2 pr-2">
                          <input
                            type="number"
                            min={0}
                            value={row.qty}
                            onChange={(e) =>
                              setImportRows((prev) =>
                                prev.map((r, i) =>
                                  i === idx ? { ...r, qty: e.target.value } : r,
                                ),
                              )
                            }
                            className="w-20 px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono"
                          />
                        </td>
                        <td className="py-2 pr-2">
                          <input
                            type="number"
                            min={0}
                            value={row.buy}
                            onChange={(e) =>
                              setImportRows((prev) =>
                                prev.map((r, i) =>
                                  i === idx ? { ...r, buy: e.target.value } : r,
                                ),
                              )
                            }
                            className="w-24 px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono"
                          />
                        </td>
                        <td className="py-2 pr-2">
                          <input
                            type="number"
                            min={0}
                            value={row.sell}
                            onChange={(e) =>
                              setImportRows((prev) =>
                                prev.map((r, i) =>
                                  i === idx ? { ...r, sell: e.target.value } : r,
                                ),
                              )
                            }
                            className="w-24 px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono"
                          />
                        </td>
                        <td className="py-2 pr-2">
                          <select
                            value={row.gst}
                            onChange={(e) =>
                              setImportRows((prev) =>
                                prev.map((r, i) =>
                                  i === idx ? { ...r, gst: e.target.value } : r,
                                ),
                              )
                            }
                            className="w-20 px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono"
                          >
                            {GST_RATES.map((g) => (
                              <option key={g} value={String(g)}>
                                {g}%
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="py-2 pr-2">
                          <input
                            value={row.cat}
                            onChange={(e) =>
                              setImportRows((prev) =>
                                prev.map((r, i) =>
                                  i === idx ? { ...r, cat: e.target.value } : r,
                                ),
                              )
                            }
                            className="w-28 px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
                          />
                        </td>
                        <td className="py-2 pr-2">
                          <div className="flex gap-1">
                            <input
                              value={row.barcode}
                              onChange={(e) =>
                                setImportRows((prev) =>
                                  prev.map((r, i) =>
                                    i === idx ? { ...r, barcode: e.target.value } : r,
                                  ),
                                )
                              }
                              className="w-32 px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono"
                            />
                            <button
                              type="button"
                              title="Generate Barcode"
                              aria-label="Generate Barcode"
                              onClick={() => {
                                const code = generateClientBarcode([
                                  ...products.map((p) => p.barcode),
                                  ...importRows.map((r) => r.barcode),
                                ]);
                                setImportRows((prev) =>
                                  prev.map((r, i) => (i === idx ? { ...r, barcode: code } : r)),
                                );
                              }}
                              className="p-1.5 rounded border border-slate-200 dark:border-slate-700"
                            >
                              <Barcode size={13} />
                            </button>
                          </div>
                        </td>
                        <td className="py-2">
                          <button
                            type="button"
                            aria-label="Delete row"
                            onClick={() =>
                              setImportRows((prev) => prev.filter((_, i) => i !== idx))
                            }
                            className="p-1 text-slate-400 hover:text-rose-600"
                          >
                            <Trash2 size={14} />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <p className="text-xs text-slate-500 dark:text-slate-400 mt-3">
                Duplicate product names automatically increment stock on the existing catalog SKU instead of creating duplicates.
              </p>

              <div className="flex flex-wrap gap-2 mt-4">
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleImportSubmit}
                  className="flex-1 min-w-[200px] inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-sm font-semibold"
                >
                  <Check size={15} /> Add Selected Products to Inventory
                </button>
                <button
                  type="button"
                  onClick={closeUploadModal}
                  className="px-4 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-sm font-semibold text-slate-700 dark:text-slate-200"
                >
                  Cancel
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {barcodeModalProduct && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/70 overflow-y-auto py-8 px-3"
          onClick={() => setBarcodeModalProduct(null)}
        >
          <div
            className="min-h-full flex items-center justify-center"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-full max-w-[460px] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="font-bold text-lg text-slate-900 dark:text-slate-100">
                    {barcodeModalProduct.name}
                  </h2>
                  <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-mono">
                    Price {formatINR(barcodeModalProduct.sell)} · Stock {barcodeModalProduct.stock}{' '}
                    {barcodeModalProduct.unit}
                  </div>
                </div>
                <button
                  type="button"
                  aria-label="Close barcode"
                  onClick={() => setBarcodeModalProduct(null)}
                  className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500"
                >
                  <X size={16} />
                </button>
              </div>

              <div className="mt-4">
                <BarcodeGraphic code={barcodeModalProduct.barcode} large />
              </div>

              <div className="flex flex-wrap gap-2 mt-4">
                <button
                  type="button"
                  onClick={() => copySingleBarcode(barcodeModalProduct.barcode)}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold"
                >
                  <Copy size={15} /> Copy Barcode
                </button>
                <button
                  type="button"
                  onClick={() =>
                    downloadBarcodePng(
                      barcodeModalProduct.barcode,
                      barcodeModalProduct.name,
                    )
                  }
                  className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-sm font-semibold text-slate-700 dark:text-slate-200"
                >
                  <Download size={15} /> Download Barcode
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {sheetOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/70 overflow-y-auto py-8 px-3"
          onClick={() => setSheetOpen(false)}
        >
          <div
            className="min-h-full flex items-start sm:items-center justify-center"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-full max-w-[920px] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6">
              <div className="no-print flex items-start justify-between gap-2">
                <div>
                  <h2 className="font-bold text-lg text-slate-900 dark:text-slate-100">
                    Barcode Sheet
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {products.length} product(s) in this business
                  </p>
                </div>
                <button
                  type="button"
                  aria-label="Close barcode sheet"
                  onClick={() => setSheetOpen(false)}
                  className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500"
                >
                  <X size={16} />
                </button>
              </div>

              <div className="no-print flex flex-wrap items-center gap-2 mt-4">
                <label
                  htmlFor="barcode-paper"
                  className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400"
                >
                  Paper size
                </label>
                <select
                  id="barcode-paper"
                  value={paperSize}
                  onChange={(e) => setPaperSize(e.target.value as 'A4' | 'A5' | 'Thermal')}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
                >
                  <option value="A4">A4</option>
                  <option value="A5">A5</option>
                  <option value="Thermal">Thermal 80mm</option>
                </select>
                <button
                  type="button"
                  onClick={downloadBarcodeSheetPng}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold"
                >
                  <Download size={14} /> Download Barcode Sheet
                </button>
                <button
                  type="button"
                  onClick={copyAllBarcodes}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200"
                >
                  <Copy size={14} /> Copy All Barcodes
                </button>
              </div>

              <div
                className="print-area mt-4 rounded-xl p-5 bg-white text-slate-900 border border-slate-200 mx-auto"
                data-paper={paperSize}
              >
                <div className="flex items-center gap-3 pb-3 border-b-2 border-indigo-600">
                  {profile.logo && (
                    <img
                      src={profile.logo}
                      alt={`${profile.brandName} logo`}
                      className="w-11 h-11 rounded-lg object-cover shrink-0"
                    />
                  )}
                  <div className="min-w-0">
                    <div className="font-bold text-lg text-slate-900 truncate">
                      {profile.brandName}
                    </div>
                    <div className="text-xs text-slate-500 break-words">
                      {[
                        profile.gstin ? `GSTIN ${profile.gstin}` : '',
                        profile.address,
                        profile.state,
                        profile.phone ? `Phone: ${profile.phone}` : '',
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </div>
                  </div>
                </div>

                <div className="text-xs font-semibold text-slate-600 mt-3 flex items-center gap-1.5">
                  <FileText size={13} /> Barcode Sheet · {products.length} product(s)
                </div>

                {products.length === 0 ? (
                  <p className="text-sm text-slate-500 mt-4">No products in this business.</p>
                ) : (
                  <div className="grid sm:grid-cols-2 gap-3 mt-3">
                    {products.map((p) => (
                      <div key={p.id} className="p-3 rounded-lg border border-slate-200">
                        <div className="font-semibold text-sm text-slate-900">{p.name}</div>
                        <div className="text-xs font-mono text-slate-500 mt-0.5">
                          {formatINR(p.sell)}
                        </div>
                        <div className="mt-2">
                          {p.barcode ? (
                            <BarcodeGraphic code={p.barcode} />
                          ) : (
                            <div className="text-xs font-semibold text-amber-600">
                              No barcode — use Generate Barcode for All Products.
                            </div>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
