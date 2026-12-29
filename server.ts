import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { allocateId, createDefaultRolePermissions, readStore, saveStore } from './server/db.ts';
import {
  defaultHardwareSettings,
  normalizeAltBarcodes,
  normalizeBarcodeValue,
  normalizeHardwareSettings,
} from './server/hardware.ts';

function findBarcodeConflict(
  products: Array<{ id: number; barcode: string; altBarcodes?: string[] }>,
  code: string,
  excludeId?: number,
): { id: number } | undefined {
  const needle = code.trim().toLowerCase();
  if (!needle) return undefined;
  return products.find(
    (p) =>
      p.id !== excludeId &&
      (String(p.barcode || '').trim().toLowerCase() === needle ||
        (p.altBarcodes || []).some((alt) => alt.trim().toLowerCase() === needle)),
  );
}
import {
  hashPassword,
  parseRoleHeader,
  requireAuth,
  signSessionToken,
  toPublicUser,
  verifyPassword,
} from './server/auth.ts';
import type { AuthenticatedRequest } from './server/auth.ts';
import {
  addDaysIso,
  computeInvoiceTotals,
  deriveInvoiceStatus,
  executeRecurringSchedule,
  generateUniqueBarcode,
  isNonGstType,
  issueInvoiceInWorkspace,
  NON_STOCK_DOC_TYPES,
  runDueRecurringForWorkspace,
  todayIso,
} from './server/engine.ts';
import type {
  BusinessWorkspace,
  InvoiceLine,
  InvoiceTemplateName,
  PaymentMethod,
  PermissionKey,
  PurchaseKind,
  QuotationStatus,
  RecurringFrequency,
  RoleName,
  RolePermissionsMatrix,
  TaxMode,
} from './server/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const LOGO_DATA_URI_RE = /^data:image\/(png|jpeg|jpg|webp|svg\+xml);base64,[A-Za-z0-9+/=]+$/i;
const VALID_ROLES: RoleName[] = ['Owner', 'Manager', 'Cashier', 'Accountant'];
const VALID_PERMISSIONS: PermissionKey[] = [
  'createBills',
  'editInventory',
  'viewReports',
  'managePurchases',
  'gstReports',
];
const VALID_TEMPLATES: InvoiceTemplateName[] = [
  'Premium Gradient',
  'Classic A4',
  'Minimal',
  'Thermal 80mm',
  'Thermal 58mm',
];
const VALID_PAYMENT_METHODS: PaymentMethod[] = ['Cash', 'UPI', 'Card', 'Bank Transfer', 'Credit'];
const VALID_FREQUENCIES: RecurringFrequency[] = ['Daily', 'Weekly', 'Monthly', 'Quarterly', 'Yearly'];
const VALID_QUOTE_STATUSES: QuotationStatus[] = ['Sent', 'Viewed', 'Accepted', 'Rejected'];

function validateLogo(logo: unknown): { ok: true; value: string } | { ok: false; error: string } {
  if (logo === undefined || logo === null || logo === '') {
    return { ok: true, value: '' };
  }
  if (typeof logo !== 'string') {
    return { ok: false, error: 'Logo must be a valid base64 image data URI.' };
  }
  const trimmed = logo.trim();
  if (!trimmed) return { ok: true, value: '' };
  if (trimmed.length > 1_000_000) {
    return { ok: false, error: 'Logo image size exceeds 1 MB limit.' };
  }
  if (!LOGO_DATA_URI_RE.test(trimmed)) {
    return { ok: false, error: 'Unsupported logo format. Upload PNG, JPG, WEBP, or SVG.' };
  }
  return { ok: true, value: trimmed };
}

function getOwnedWorkspace(
  store: ReturnType<typeof readStore>,
  businessId: number,
  userId: number
): BusinessWorkspace | null {
  return (
    store.businesses.find(
      (b) => b.profile.id === businessId && b.profile.ownerUserId === userId
    ) || null
  );
}

function healWorkspaceBarcodes(ws: BusinessWorkspace): boolean {
  const existing = ws.products
    .flatMap((p) => [String(p.barcode || '').trim(), ...(p.altBarcodes || [])])
    .filter(Boolean);
  let changed = false;
  for (const product of ws.products) {
    const current = normalizeBarcodeValue(product.barcode);
    if (current) {
      if (current !== product.barcode) {
        product.barcode = current;
        changed = true;
      }
      continue;
    }
    const code = generateUniqueBarcode(existing);
    existing.push(code);
    product.barcode = code;
    changed = true;
  }
  return changed;
}

function hasPermission(
  ws: BusinessWorkspace,
  role: RoleName | undefined,
  permission: PermissionKey
): boolean {
  return Boolean(ws.profile.rolePermissions?.[role ?? 'Owner']?.[permission]);
}

function sanitizeLines(rawLines: unknown): InvoiceLine[] {
  if (!Array.isArray(rawLines)) return [];
  return rawLines
    .map((item) => {
      const obj = (item || {}) as Record<string, unknown>;
      const pid = Number(obj.pid);
      const qty = Math.max(1, Math.round(Number(obj.qty) || 1));
      const rate = Math.max(0, Number(obj.rate) || 0);
      const disc = Math.min(100, Math.max(0, Number(obj.disc) || 0));
      const gst = obj.gst !== undefined ? Math.max(0, Number(obj.gst) || 0) : undefined;
      return { pid, qty, rate, disc, gst };
    })
    .filter((l) => Number.isFinite(l.pid) && l.pid > 0);
}

const TRANSLATE_LANG_CODES: Record<string, string> = {
  Tamil: 'ta',
  Hindi: 'hi',
  Telugu: 'te',
  Malayalam: 'ml',
  Kannada: 'kn',
  Marathi: 'mr',
  Bengali: 'bn',
  Gujarati: 'gu',
  Punjabi: 'pa',
  Odia: 'or',
  Assamese: 'as',
  Urdu: 'ur',
};

const translateCache = new Map<string, string>();

async function googleTranslateText(text: string, target: string): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=${target}&dt=t&q=${encodeURIComponent(text)}`;
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) return '';
    const data = (await response.json()) as unknown[];
    const segments = Array.isArray(data?.[0]) ? (data[0] as unknown[][]) : [];
    return segments
      .map((segment) => (Array.isArray(segment) ? String(segment[0] ?? '') : ''))
      .join('')
      .trim();
  } catch {
    return '';
  } finally {
    clearTimeout(timer);
  }
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '2mb' }));

  // Healthcheck
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'ShopiQ' });
  });

  // --- Language translation fallback ---
  app.post('/api/translate', async (req, res) => {
    const body = (req.body || {}) as { language?: unknown; texts?: unknown };
    const language = String(body.language || '');
    const target = TRANSLATE_LANG_CODES[language];
    const rawTexts = Array.isArray(body.texts) ? body.texts : [];
    const texts = Array.from(
      new Set(
        rawTexts
          .filter((item): item is string => typeof item === 'string')
          .map((item) => item.trim())
          .filter((item) => item.length > 0 && item.length <= 180),
      ),
    ).slice(0, 120);
    if (!target || texts.length === 0) {
      res.json({ translations: {} });
      return;
    }
    const translations: Record<string, string> = {};
    let nextIndex = 0;
    const workerCount = Math.min(5, texts.length);
    const workers = Array.from({ length: workerCount }, async () => {
      while (nextIndex < texts.length) {
        const index = nextIndex;
        nextIndex += 1;
        const text = texts[index];
        const cacheKey = `${target}:${text}`;
        let translated = translateCache.get(cacheKey) || '';
        if (!translated) {
          translated = await googleTranslateText(text, target);
          if (translated) translateCache.set(cacheKey, translated);
        }
        if (translated) translations[text] = translated;
      }
    });
    await Promise.all(workers);
    res.json({ translations });
  });

  // --- Auth Routes ---
  app.post('/api/auth/signup', (req, res) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const name = String(body.name || '').trim();
    const businessName = String(body.businessName || '').trim();
    const mobile = String(body.mobile || '').trim();
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');

    if (!name || !businessName || !mobile || !email || !password) {
      res.status(400).json({ error: 'All fields are required.' });
      return;
    }
    if (!email.includes('@') || !email.includes('.')) {
      res.status(400).json({ error: 'Enter a valid email address.' });
      return;
    }
    if (password.length < 4) {
      res.status(400).json({ error: 'Password must be at least 4 characters.' });
      return;
    }

    const store = readStore();
    if (store.users.some((u) => u.email.toLowerCase() === email)) {
      res.status(409).json({ error: 'Account already exists. Please log in.' });
      return;
    }

    const userId = allocateId(store);
    const { hash, salt } = hashPassword(password);
    const user = {
      id: userId,
      name,
      businessName,
      mobile,
      email,
      passwordHash: hash,
      passwordSalt: salt,
      twoFactorEnabled: false,
      createdAt: new Date().toISOString(),
    };
    store.users.push(user);
    saveStore(store);

    const token = signSessionToken(user.id, user.email);
    res.status(201).json({
      token,
      role: 'Owner' as RoleName,
      user: toPublicUser(user),
      businesses: [],
    });
  });

  app.post('/api/auth/login', (req, res) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');

    if (!email || !password) {
      res.status(400).json({ error: 'Email address and password are required.' });
      return;
    }

    const store = readStore();
    const user = store.users.find((u) => u.email.toLowerCase() === email);
    if (!user || !verifyPassword(password, user.passwordHash, user.passwordSalt)) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    let changed = false;
    const owned = store.businesses.filter((b) => b.profile.ownerUserId === user.id);
    for (const ws of owned) {
      const logs = runDueRecurringForWorkspace(store, ws);
      if (logs.length > 0) changed = true;
      if (healWorkspaceBarcodes(ws)) changed = true;
    }
    if (changed) saveStore(store);

    const token = signSessionToken(user.id, user.email);
    res.json({
      token,
      role: 'Owner' as RoleName,
      user: toPublicUser(user),
      businesses: owned,
    });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
    const store = readStore();
    const owned = store.businesses.filter((b) => b.profile.ownerUserId === req.user!.id);
    let changed = false;
    for (const ws of owned) {
      const logs = runDueRecurringForWorkspace(store, ws);
      if (logs.length > 0) changed = true;
      if (healWorkspaceBarcodes(ws)) changed = true;
    }
    if (changed) saveStore(store);

    res.json({
      user: toPublicUser(req.user!),
      role: req.activeRole,
      businesses: owned,
    });
  });

  app.post('/api/auth/logout', requireAuth, (_req: AuthenticatedRequest, res) => {
    // Sessions are signed tokens kept only in the browser. Clearing the client token
    // logs the user out; this endpoint keeps the API contract explicit for clients.
    res.json({ ok: true });
  });

  app.patch('/api/auth/2fa', requireAuth, (req: AuthenticatedRequest, res) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const enabled = Boolean(body.enabled);
    const store = readStore();
    const user = store.users.find((u) => u.id === req.user!.id);
    if (!user) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    user.twoFactorEnabled = enabled;
    saveStore(store);
    res.json({ user: toPublicUser(user) });
  });

  // --- Workspace / Business Routes ---
  app.get('/api/businesses', requireAuth, (req: AuthenticatedRequest, res) => {
    const store = readStore();
    const owned = store.businesses.filter((b) => b.profile.ownerUserId === req.user!.id);
    let changed = false;
    for (const ws of owned) {
      const logs = runDueRecurringForWorkspace(store, ws);
      if (logs.length > 0) changed = true;
      if (healWorkspaceBarcodes(ws)) changed = true;
    }
    if (changed) saveStore(store);
    res.json({ businesses: owned });
  });

  app.post('/api/businesses', requireAuth, (req: AuthenticatedRequest, res) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const brandName = String(body.brandName || '').trim();
    if (!brandName) {
      res.status(400).json({ error: 'Brand name is required.' });
      return;
    }

    const logoCheck = validateLogo(body.logo);
    if (!logoCheck.ok) {
      res.status(400).json({ error: logoCheck.error });
      return;
    }

    const taxMode: TaxMode = body.taxMode === 'NON-GST' ? 'NON-GST' : 'GST';
    const rawGstin = String(body.gstin || '').trim();
    if (taxMode === 'GST' && !rawGstin) {
      res.status(400).json({ error: 'Enter GSTIN or choose Non-GST.' });
      return;
    }

    const store = readStore();
    const bizId = allocateId(store);
    const state = String(body.state || 'Maharashtra').trim() || 'Maharashtra';
    const invoicePrefix =
      String(body.invoicePrefix || 'INV')
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9-]/g, '')
        .slice(0, 8) || 'INV';

    const profile = {
      id: bizId,
      ownerUserId: req.user!.id,
      brandName,
      logo: logoCheck.value,
      taxMode,
      gstin: taxMode === 'GST' ? rawGstin : 'Non-GST',
      phone: String(body.phone || '').trim(),
      email: String(body.email || '').trim(),
      address: String(body.address || '').trim(),
      state,
      invoicePrefix,
      currency: String(body.currency || '₹').trim() || '₹',
      accent: '#2563EB',
      active: true,
      owner: String(body.owner || req.user!.name || '').trim(),
      city: state,
      users: 1,
      invoiceTemplate: 'Premium Gradient' as InvoiceTemplateName,
      rolePermissions: createDefaultRolePermissions(),
      revenue: 0,
      hardware: defaultHardwareSettings(),
    };

    const workspace: BusinessWorkspace = {
      profile,
      products: [],
      customers: [],
      suppliers: [],
      invoices: [],
      heldBills: [],
      quotes: [],
      purchases: [],
      expenses: [],
      recurringInvoices: [],
      recurringLogs: [],
      payments: [],
    };

    const fp = body.firstProduct as Record<string, unknown> | undefined;
    if (fp && typeof fp.name === 'string' && fp.name.trim()) {
      const prodId = allocateId(store);
      const barcode = normalizeBarcodeValue(fp.barcode) || generateUniqueBarcode([]);
      workspace.products.push({
        id: prodId,
        name: fp.name.trim(),
        sku: String(fp.sku || '').trim() || `SKU-${String(prodId).padStart(4, '0')}`,
        barcode,
        hsn: String(fp.hsn || '').trim() || '—',
        cat: String(fp.cat || 'General').trim() || 'General',
        buy: Math.max(0, Number(fp.buy) || 0),
        sell: Math.max(0, Number(fp.sell) || 0),
        gst: taxMode === 'GST' ? Math.max(0, Number(fp.gst) || 0) : 0,
        stock: Math.max(0, Number(fp.stock) || 0),
        reorder: 10,
        sold30: 0,
        lastSoldDays: 0,
        unit: 'pc',
      });
    }

    store.businesses.push(workspace);
    saveStore(store);
    res.status(201).json({ business: workspace });
  });

  app.get('/api/businesses/:id', requireAuth, (req: AuthenticatedRequest, res) => {
    const bizId = Number(req.params.id);
    const store = readStore();
    const ws = getOwnedWorkspace(store, bizId, req.user!.id);
    if (!ws) {
      res.status(404).json({ error: 'Business workspace not found.' });
      return;
    }
    const logs = runDueRecurringForWorkspace(store, ws);
    const healed = healWorkspaceBarcodes(ws);
    if (logs.length > 0 || healed) saveStore(store);
    res.json({ business: ws });
  });

  app.patch('/api/businesses/:id/profile', requireAuth, (req: AuthenticatedRequest, res) => {
    if (req.activeRole !== 'Owner') {
      res.status(403).json({ error: 'Only Owner can modify business settings and role permissions.' });
      return;
    }
    const bizId = Number(req.params.id);
    const store = readStore();
    const ws = getOwnedWorkspace(store, bizId, req.user!.id);
    if (!ws) {
      res.status(404).json({ error: 'Business workspace not found.' });
      return;
    }

    const body = (req.body || {}) as Record<string, unknown>;
    if (body.brandName !== undefined) {
      const bn = String(body.brandName || '').trim();
      if (!bn) {
        res.status(400).json({ error: 'Business name cannot be empty.' });
        return;
      }
      ws.profile.brandName = bn;
    }
    if (body.logo !== undefined) {
      const logoCheck = validateLogo(body.logo);
      if (!logoCheck.ok) {
        res.status(400).json({ error: logoCheck.error });
        return;
      }
      ws.profile.logo = logoCheck.value;
    }
    if (body.taxMode === 'GST' || body.taxMode === 'NON-GST') {
      ws.profile.taxMode = body.taxMode;
    }
    if (body.gstin !== undefined) {
      ws.profile.gstin = String(body.gstin || '').trim() || (ws.profile.taxMode === 'NON-GST' ? 'Non-GST' : '—');
    }
    if (body.phone !== undefined) ws.profile.phone = String(body.phone || '').trim();
    if (body.email !== undefined) ws.profile.email = String(body.email || '').trim();
    if (body.address !== undefined) ws.profile.address = String(body.address || '').trim();
    if (body.state !== undefined) {
      const s = String(body.state || '').trim();
      if (s) {
        ws.profile.state = s;
        ws.profile.city = s;
      }
    }
    if (body.owner !== undefined) ws.profile.owner = String(body.owner || '').trim();
    if (body.invoicePrefix !== undefined) {
      const p = String(body.invoicePrefix || '').trim().toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 8);
      if (p) ws.profile.invoicePrefix = p;
    }
    if (typeof body.active === 'boolean') ws.profile.active = body.active;
    if (typeof body.invoiceTemplate === 'string' && VALID_TEMPLATES.includes(body.invoiceTemplate as InvoiceTemplateName)) {
      ws.profile.invoiceTemplate = body.invoiceTemplate as InvoiceTemplateName;
    }
    if (body.rolePermissions && typeof body.rolePermissions === 'object') {
      const nextMatrix = { ...ws.profile.rolePermissions } as RolePermissionsMatrix;
      const incoming = body.rolePermissions as Record<string, unknown>;
      for (const role of VALID_ROLES) {
        const rObj = incoming[role] as Record<string, unknown> | undefined;
        if (!rObj || typeof rObj !== 'object') continue;
        const row = { ...nextMatrix[role] };
        for (const perm of VALID_PERMISSIONS) {
          if (typeof rObj[perm] === 'boolean') {
            row[perm] = role === 'Owner' ? true : Boolean(rObj[perm]);
          }
        }
        nextMatrix[role] = row;
      }
      // Keep Owner locked on full access
      nextMatrix.Owner = {
        createBills: true,
        editInventory: true,
        viewReports: true,
        managePurchases: true,
        gstReports: true,
      };
      ws.profile.rolePermissions = nextMatrix;
    }
    if (body.hardware !== undefined) {
      ws.profile.hardware = normalizeHardwareSettings(body.hardware);
    }

    saveStore(store);
    res.json({ business: ws });
  });

  // --- Products / Inventory ---
  app.post('/api/businesses/:id/products', requireAuth, (req: AuthenticatedRequest, res) => {
    const bizId = Number(req.params.id);
    const store = readStore();
    const ws = getOwnedWorkspace(store, bizId, req.user!.id);
    if (!ws) return void res.status(404).json({ error: 'Business workspace not found.' });
    if (!hasPermission(ws, req.activeRole, 'editInventory')) {
      return void res.status(403).json({ error: `Role ${req.activeRole} lacks Edit inventory permission.` });
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const name = String(body.name || '').trim();
    if (!name) return void res.status(400).json({ error: 'Product name is required.' });

    const id = allocateId(store);
    const existingCodes = ws.products.flatMap((p) => [p.barcode, ...(p.altBarcodes || [])]);
    const barcode = normalizeBarcodeValue(body.barcode) || generateUniqueBarcode(existingCodes);
    const altBarcodes = normalizeAltBarcodes(body.altBarcodes).filter(
      (code) => code.toLowerCase() !== barcode.toLowerCase(),
    );
    const conflict = [barcode, ...altBarcodes].find((code) => findBarcodeConflict(ws.products, code));
    if (conflict) {
      return void res.status(409).json({ error: `Barcode "${conflict}" already belongs to another product.` });
    }
    const product = {
      id,
      name,
      sku: String(body.sku || '').trim() || `SKU-${String(id).padStart(4, '0')}`,
      barcode,
      altBarcodes,
      hsn: String(body.hsn || '').trim() || '—',
      cat: String(body.cat || 'Electronics').trim() || 'Electronics',
      buy: Math.max(0, Number(body.buy) || 0),
      sell: Math.max(0, Number(body.sell) || 0),
      gst: Math.max(0, Number(body.gst) || 0),
      stock: Math.max(0, Number(body.stock) || 0),
      reorder: Math.max(0, Number(body.reorder) || 20),
      sold30: 0,
      lastSoldDays: 0,
      unit: String(body.unit || 'pc').trim() || 'pc',
      ...(String(body.image || '').trim() ? { image: String(body.image || '').trim() } : {}),
    };
    ws.products.unshift(product);
    saveStore(store);
    res.status(201).json({ product, business: ws });
  });

  app.patch('/api/businesses/:id/products/:pid', requireAuth, (req: AuthenticatedRequest, res) => {
    const bizId = Number(req.params.id);
    const pid = Number(req.params.pid);
    const store = readStore();
    const ws = getOwnedWorkspace(store, bizId, req.user!.id);
    if (!ws) return void res.status(404).json({ error: 'Business workspace not found.' });
    if (!hasPermission(ws, req.activeRole, 'editInventory')) {
      return void res.status(403).json({ error: `Role ${req.activeRole} lacks Edit inventory permission.` });
    }

    const idx = ws.products.findIndex((p) => p.id === pid);
    if (idx < 0) return void res.status(404).json({ error: 'Product not found.' });

    const body = (req.body || {}) as Record<string, unknown>;
    const current = ws.products[idx];
    const name = body.name !== undefined ? String(body.name || '').trim() : current.name;
    if (!name) return void res.status(400).json({ error: 'Product name is required.' });

    const existingCodes = ws.products
      .filter((p) => p.id !== pid)
      .flatMap((p) => [p.barcode, ...(p.altBarcodes || [])]);
    const nextBarcode =
      body.barcode !== undefined
        ? normalizeBarcodeValue(body.barcode) || generateUniqueBarcode(existingCodes)
        : current.barcode;
    const nextAltBarcodes =
      body.altBarcodes !== undefined
        ? normalizeAltBarcodes(body.altBarcodes).filter(
            (code) => code.toLowerCase() !== nextBarcode.toLowerCase(),
          )
        : current.altBarcodes || [];
    const conflict = [nextBarcode, ...nextAltBarcodes].find((code) =>
      findBarcodeConflict(ws.products, code, pid),
    );
    if (conflict) {
      return void res.status(409).json({ error: `Barcode "${conflict}" already belongs to another product.` });
    }
    const updated = {
      ...current,
      name,
      sku: body.sku !== undefined ? String(body.sku || '').trim() || current.sku : current.sku,
      barcode: nextBarcode,
      altBarcodes: nextAltBarcodes,
      hsn: body.hsn !== undefined ? String(body.hsn || '').trim() || '—' : current.hsn,
      cat: body.cat !== undefined ? String(body.cat || '').trim() || current.cat : current.cat,
      buy: body.buy !== undefined ? Math.max(0, Number(body.buy) || 0) : current.buy,
      sell: body.sell !== undefined ? Math.max(0, Number(body.sell) || 0) : current.sell,
      gst: body.gst !== undefined ? Math.max(0, Number(body.gst) || 0) : current.gst,
      stock: body.stock !== undefined ? Math.max(0, Number(body.stock) || 0) : current.stock,
      reorder: body.reorder !== undefined ? Math.max(0, Number(body.reorder) || 0) : current.reorder,
      unit: body.unit !== undefined ? String(body.unit || '').trim() || current.unit : current.unit,
      image:
        body.image !== undefined
          ? String(body.image || '').trim() || undefined
          : current.image,
    };
    ws.products[idx] = updated;
    saveStore(store);
    res.json({ product: updated, business: ws });
  });

  app.delete('/api/businesses/:id/products/:pid', requireAuth, (req: AuthenticatedRequest, res) => {
    const bizId = Number(req.params.id);
    const pid = Number(req.params.pid);
    const store = readStore();
    const ws = getOwnedWorkspace(store, bizId, req.user!.id);
    if (!ws) return void res.status(404).json({ error: 'Business workspace not found.' });
    if (!hasPermission(ws, req.activeRole, 'editInventory')) {
      return void res.status(403).json({ error: `Role ${req.activeRole} lacks Edit inventory permission.` });
    }
    ws.products = ws.products.filter((p) => p.id !== pid);
    saveStore(store);
    res.json({ business: ws });
  });

  app.post('/api/businesses/:id/products/import', requireAuth, (req: AuthenticatedRequest, res) => {
    const bizId = Number(req.params.id);
    const store = readStore();
    const ws = getOwnedWorkspace(store, bizId, req.user!.id);
    if (!ws) return void res.status(404).json({ error: 'Business workspace not found.' });
    if (!hasPermission(ws, req.activeRole, 'editInventory')) {
      return void res.status(403).json({ error: `Role ${req.activeRole} lacks Edit inventory permission.` });
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const items = Array.isArray(body.items) ? body.items : [];
    if (items.length === 0) {
      return void res.status(400).json({ error: 'Select at least one product to import.' });
    }

    let added = 0;
    let updated = 0;
    const duplicateNames: string[] = [];

    for (const raw of items) {
      const row = (raw || {}) as Record<string, unknown>;
      const name = String(row.name || '').trim();
      if (!name) continue;
      const qty = Math.max(0, Number(row.qty) || 0);
      const buy = Math.max(0, Number(row.buy) || 0);
      const sell = Math.max(0, Number(row.sell) || buy);
      const gst = Math.max(0, Number(row.gst) || 0);
      const cat = String(row.cat || 'General').trim() || 'General';
      const rawBarcode = normalizeBarcodeValue(row.barcode);

      const existingIdx = ws.products.findIndex(
        (p) => p.name.toLowerCase() === name.toLowerCase()
      );
      if (existingIdx >= 0) {
        const cur = ws.products[existingIdx];
        const barcode =
          rawBarcode && !findBarcodeConflict(ws.products, rawBarcode, cur.id)
            ? rawBarcode
            : cur.barcode;
        ws.products[existingIdx] = {
          ...cur,
          stock: cur.stock + qty,
          buy: buy || cur.buy,
          sell: sell || cur.sell,
          gst,
          cat,
          barcode,
        };
        updated += 1;
        duplicateNames.push(name);
      } else {
        const pid = allocateId(store);
        const rawCodes = ws.products.flatMap((p) => [p.barcode, ...(p.altBarcodes || [])]);
        // Reuse the product that already owns this barcode instead of creating a duplicate.
        const barcodeExisting = rawBarcode
          ? findBarcodeConflict(ws.products, rawBarcode)
          : undefined;
        if (barcodeExisting) {
          const existing = ws.products.find((p) => p.id === barcodeExisting.id)!;
          existing.stock += qty;
          existing.buy = buy || existing.buy;
          existing.sell = sell || existing.sell;
          existing.gst = gst;
          existing.cat = cat;
          updated += 1;
          duplicateNames.push(existing.name);
          continue;
        }
        const barcode = rawBarcode || generateUniqueBarcode(rawCodes);
        ws.products.unshift({
          id: pid,
          name,
          sku: `SKU-${String(pid).padStart(4, '0')}`,
          barcode,
          altBarcodes: [],
          hsn: '—',
          cat,
          buy,
          sell,
          gst,
          stock: qty,
          reorder: 10,
          sold30: 0,
          lastSoldDays: 0,
          unit: 'pc',
        });
        added += 1;
      }
    }

    saveStore(store);
    res.json({ added, updated, duplicateNames, business: ws });
  });

  app.post('/api/businesses/:id/products/generate-barcodes', requireAuth, (req: AuthenticatedRequest, res) => {
    const bizId = Number(req.params.id);
    const store = readStore();
    const ws = getOwnedWorkspace(store, bizId, req.user!.id);
    if (!ws) return void res.status(404).json({ error: 'Business workspace not found.' });
    if (!hasPermission(ws, req.activeRole, 'editInventory')) {
      return void res.status(403).json({ error: `Role ${req.activeRole} lacks Edit inventory permission.` });
    }

    const existing = ws.products.map((p) => p.barcode).filter(Boolean);
    let generated = 0;
    ws.products = ws.products.map((p) => {
      if (String(p.barcode || '').trim()) return p;
      const code = generateUniqueBarcode(existing);
      existing.push(code);
      generated += 1;
      return { ...p, barcode: code };
    });

    if (generated > 0) saveStore(store);
    res.json({ generated, business: ws });
  });

  app.post('/api/businesses/:id/products/:pid/adjust-stock', requireAuth, (req: AuthenticatedRequest, res) => {
    const bizId = Number(req.params.id);
    const pid = Number(req.params.pid);
    const store = readStore();
    const ws = getOwnedWorkspace(store, bizId, req.user!.id);
    if (!ws) return void res.status(404).json({ error: 'Business workspace not found.' });
    if (!hasPermission(ws, req.activeRole, 'editInventory')) {
      return void res.status(403).json({ error: `Role ${req.activeRole} lacks Edit inventory permission.` });
    }

    const prod = ws.products.find((p) => p.id === pid);
    if (!prod) return void res.status(404).json({ error: 'Product not found.' });
    const body = (req.body || {}) as Record<string, unknown>;
    const delta = Number(body.delta ?? 10);
    if (!Number.isFinite(delta)) return void res.status(400).json({ error: 'Invalid stock delta.' });

    prod.stock = Math.max(0, prod.stock + delta);
    saveStore(store);
    res.json({ product: prod, business: ws });
  });

  // --- Customers CRM ---
  app.post('/api/businesses/:id/customers', requireAuth, (req: AuthenticatedRequest, res) => {
    const bizId = Number(req.params.id);
    const store = readStore();
    const ws = getOwnedWorkspace(store, bizId, req.user!.id);
    if (!ws) return void res.status(404).json({ error: 'Business workspace not found.' });
    if (!hasPermission(ws, req.activeRole, 'createBills')) {
      return void res.status(403).json({ error: `Role ${req.activeRole} lacks Create bills permission.` });
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const name = String(body.name || '').trim();
    if (!name) return void res.status(400).json({ error: 'Customer name is required.' });

    const customer = {
      id: allocateId(store),
      name,
      phone: String(body.phone || '').trim() || '—',
      city: String(body.city || '').trim() || '—',
      gstin: String(body.gstin || '').trim() || '—',
      credit: Math.max(0, Number(body.credit) || 0),
      due: 0,
      lifetime: 0,
      lastBuyDays: 0,
      points: 0,
    };
    ws.customers.unshift(customer);
    saveStore(store);
    res.status(201).json({ customer, business: ws });
  });

  app.post('/api/businesses/:id/customers/:cid/collect', requireAuth, (req: AuthenticatedRequest, res) => {
    const bizId = Number(req.params.id);
    const cid = Number(req.params.cid);
    const store = readStore();
    const ws = getOwnedWorkspace(store, bizId, req.user!.id);
    if (!ws) return void res.status(404).json({ error: 'Business workspace not found.' });
    if (!hasPermission(ws, req.activeRole, 'createBills')) {
      return void res.status(403).json({ error: `Role ${req.activeRole} lacks Create bills permission.` });
    }

    const customer = ws.customers.find((c) => c.id === cid);
    if (!customer) return void res.status(404).json({ error: 'Customer not found.' });

    const body = (req.body || {}) as Record<string, unknown>;
    const method: PaymentMethod = VALID_PAYMENT_METHODS.includes(body.method as PaymentMethod)
      ? (body.method as PaymentMethod)
      : 'UPI';
    const paidAt = String(body.paidAt || '').trim() || todayIso();
    const reference = String(body.reference || '').trim();
    const notes = String(body.notes || '').trim() || 'Customer due collection';

    const requested = body.amount !== undefined ? Number(body.amount) : customer.due;
    const payAmt = Math.min(customer.due, Math.max(0, requested || 0));
    if (payAmt <= 0) {
      return void res.status(400).json({ error: 'No outstanding balance or invalid amount.' });
    }

    let remaining = payAmt;
    const unpaidInvoices = [...ws.invoices]
      .filter(
        (inv) =>
          (inv.customerId === customer.id || inv.customer === customer.name) &&
          inv.total - inv.paid > 0
      )
      .sort((a, b) => a.date.localeCompare(b.date));

    for (const inv of unpaidInvoices) {
      if (remaining <= 0) break;
      const balance = Math.max(0, inv.total - inv.paid);
      const applied = Math.min(balance, remaining);
      inv.paid += applied;
      inv.status = deriveInvoiceStatus(inv.total, inv.paid, inv.dueDate);
      remaining -= applied;

      ws.payments.unshift({
        id: allocateId(store),
        direction: 'Inbound',
        partyType: 'Customer',
        partyId: customer.id,
        partyName: customer.name,
        invoiceId: inv.id,
        invoiceNo: inv.no,
        amount: applied,
        method,
        reference,
        notes,
        paidAt,
        dueDate: inv.dueDate,
        status: inv.paid >= inv.total ? 'Settled' : 'Partial',
      });
    }

    if (remaining > 0) {
      ws.payments.unshift({
        id: allocateId(store),
        direction: 'Inbound',
        partyType: 'Customer',
        partyId: customer.id,
        partyName: customer.name,
        amount: remaining,
        method,
        reference,
        notes,
        paidAt,
        status: 'Settled',
      });
    }

    customer.due = Math.max(0, customer.due - payAmt);
    saveStore(store);
    res.json({ customer, business: ws });
  });

  // --- Suppliers & Purchases & Expenses ---
  app.post('/api/businesses/:id/suppliers', requireAuth, (req: AuthenticatedRequest, res) => {
    const bizId = Number(req.params.id);
    const store = readStore();
    const ws = getOwnedWorkspace(store, bizId, req.user!.id);
    if (!ws) return void res.status(404).json({ error: 'Business workspace not found.' });
    if (!hasPermission(ws, req.activeRole, 'managePurchases')) {
      return void res.status(403).json({ error: `Role ${req.activeRole} lacks Manage purchases permission.` });
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const name = String(body.name || '').trim();
    if (!name) return void res.status(400).json({ error: 'Supplier name is required.' });

    const supplier = {
      id: allocateId(store),
      name,
      phone: String(body.phone || '').trim() || '—',
      city: String(body.city || '').trim() || '—',
      gstin: String(body.gstin || '').trim() || '—',
      due: 0,
      orders: 0,
    };
    ws.suppliers.unshift(supplier);
    saveStore(store);
    res.status(201).json({ supplier, business: ws });
  });

  app.post('/api/businesses/:id/suppliers/:sid/settle', requireAuth, (req: AuthenticatedRequest, res) => {
    const bizId = Number(req.params.id);
    const sid = Number(req.params.sid);
    const store = readStore();
    const ws = getOwnedWorkspace(store, bizId, req.user!.id);
    if (!ws) return void res.status(404).json({ error: 'Business workspace not found.' });
    if (!hasPermission(ws, req.activeRole, 'managePurchases')) {
      return void res.status(403).json({ error: `Role ${req.activeRole} lacks Manage purchases permission.` });
    }

    const supplier = ws.suppliers.find((s) => s.id === sid);
    if (!supplier) return void res.status(404).json({ error: 'Supplier not found.' });

    const body = (req.body || {}) as Record<string, unknown>;
    const method: PaymentMethod = VALID_PAYMENT_METHODS.includes(body.method as PaymentMethod)
      ? (body.method as PaymentMethod)
      : 'Bank Transfer';
    const paidAt = String(body.paidAt || '').trim() || todayIso();
    const reference = String(body.reference || '').trim();
    const notes = String(body.notes || '').trim() || 'Supplier payable settlement';

    const requested = body.amount !== undefined ? Number(body.amount) : supplier.due;
    const payAmt = Math.min(supplier.due, Math.max(0, requested || 0));
    if (payAmt <= 0) {
      return void res.status(400).json({ error: 'No payable due or invalid amount.' });
    }

    let remaining = payAmt;
    const unpaidPurchases = [...ws.purchases]
      .filter(
        (p) =>
          (p.supplierId === supplier.id || p.supplier === supplier.name) &&
          p.amount - p.paid > 0
      )
      .sort((a, b) => a.date.localeCompare(b.date));

    for (const pur of unpaidPurchases) {
      if (remaining <= 0) break;
      const balance = Math.max(0, pur.amount - pur.paid);
      const applied = Math.min(balance, remaining);
      pur.paid += applied;
      remaining -= applied;

      ws.payments.unshift({
        id: allocateId(store),
        direction: 'Outbound',
        partyType: 'Supplier',
        partyId: supplier.id,
        partyName: supplier.name,
        purchaseId: pur.id,
        purchaseNo: pur.no,
        amount: applied,
        method,
        reference,
        notes,
        paidAt,
        status: pur.paid >= pur.amount ? 'Settled' : 'Partial',
      });
    }

    if (remaining > 0) {
      ws.payments.unshift({
        id: allocateId(store),
        direction: 'Outbound',
        partyType: 'Supplier',
        partyId: supplier.id,
        partyName: supplier.name,
        amount: remaining,
        method,
        reference,
        notes,
        paidAt,
        status: 'Settled',
      });
    }

    supplier.due = Math.max(0, supplier.due - payAmt);
    saveStore(store);
    res.json({ supplier, business: ws });
  });

  app.post('/api/businesses/:id/purchases', requireAuth, (req: AuthenticatedRequest, res) => {
    const bizId = Number(req.params.id);
    const store = readStore();
    const ws = getOwnedWorkspace(store, bizId, req.user!.id);
    if (!ws) return void res.status(404).json({ error: 'Business workspace not found.' });
    if (!hasPermission(ws, req.activeRole, 'managePurchases')) {
      return void res.status(403).json({ error: `Role ${req.activeRole} lacks Manage purchases permission.` });
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const supplierId = Number(body.supplierId);
    const productId = Number(body.productId);
    const qty = Math.max(1, Number(body.qty) || 0);
    const kind: PurchaseKind =
      body.kind === 'Purchase Order' || body.kind === 'Purchase Return'
        ? body.kind
        : 'Purchase Invoice';

    const supplier = ws.suppliers.find((s) => s.id === supplierId);
    const product = ws.products.find((p) => p.id === productId);
    if (!supplier || !product || qty <= 0) {
      return void res.status(400).json({ error: 'Select supplier, product, and valid quantity.' });
    }

    const rate = body.rate === '' || body.rate === undefined ? product.buy : Math.max(0, Number(body.rate) || 0);
    const amount = Math.round(qty * rate);
    if (amount <= 0) return void res.status(400).json({ error: 'Total purchase amount must be positive.' });

    const paid =
      body.paid === '' || body.paid === undefined
        ? amount
        : Math.min(amount, Math.max(0, Number(body.paid) || 0));

    const purchaseId = allocateId(store);
    const purchase = {
      id: purchaseId,
      no: `PO-${513 + ws.purchases.length}`,
      supplierId: supplier.id,
      supplier: supplier.name,
      date: todayIso(),
      item: product.name,
      qty,
      amount,
      paid,
      kind,
    };
    ws.purchases.unshift(purchase);

    if (kind !== 'Purchase Order') {
      const sign = kind === 'Purchase Return' ? -1 : 1;
      product.stock = Math.max(0, product.stock + sign * qty);
      if (kind === 'Purchase Invoice' && body.rate !== '' && body.rate !== undefined) {
        product.buy = rate;
      }
    }

    if (kind === 'Purchase Return') {
      supplier.due = Math.max(0, supplier.due - (amount - paid));
    } else {
      supplier.due += Math.max(0, amount - paid);
      supplier.orders += 1;
    }

    if (paid > 0) {
      ws.payments.unshift({
        id: allocateId(store),
        direction: 'Outbound',
        partyType: 'Supplier',
        partyId: supplier.id,
        partyName: supplier.name,
        purchaseId: purchase.id,
        purchaseNo: purchase.no,
        amount: paid,
        method: 'Bank Transfer',
        reference: '',
        notes: `${kind} payment`,
        paidAt: todayIso(),
        status: paid >= amount ? 'Settled' : 'Partial',
      });
    }

    saveStore(store);
    res.status(201).json({ purchase, business: ws });
  });

  app.post('/api/businesses/:id/expenses', requireAuth, (req: AuthenticatedRequest, res) => {
    const bizId = Number(req.params.id);
    const store = readStore();
    const ws = getOwnedWorkspace(store, bizId, req.user!.id);
    if (!ws) return void res.status(404).json({ error: 'Business workspace not found.' });
    if (!hasPermission(ws, req.activeRole, 'managePurchases')) {
      return void res.status(403).json({ error: `Role ${req.activeRole} lacks Manage purchases permission.` });
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const label = String(body.label || '').trim();
    const amount = Number(body.amount);
    if (!label || !Number.isFinite(amount) || amount <= 0) {
      return void res.status(400).json({ error: 'Enter expense label and positive amount.' });
    }

    const expense = {
      id: allocateId(store),
      label,
      cat: String(body.cat || 'Operations').trim() || 'Operations',
      date: String(body.date || '').trim() || todayIso(),
      amount,
    };
    ws.expenses.unshift(expense);
    saveStore(store);
    res.status(201).json({ expense, business: ws });
  });

  app.delete('/api/businesses/:id/expenses/:eid', requireAuth, (req: AuthenticatedRequest, res) => {
    const bizId = Number(req.params.id);
    const eid = Number(req.params.eid);
    const store = readStore();
    const ws = getOwnedWorkspace(store, bizId, req.user!.id);
    if (!ws) return void res.status(404).json({ error: 'Business workspace not found.' });
    if (!hasPermission(ws, req.activeRole, 'managePurchases')) {
      return void res.status(403).json({ error: `Role ${req.activeRole} lacks Manage purchases permission.` });
    }
    ws.expenses = ws.expenses.filter((e) => e.id !== eid);
    saveStore(store);
    res.json({ business: ws });
  });

  // --- Billing, Invoices, Held Bills & Quotations ---
  app.post('/api/businesses/:id/invoices', requireAuth, (req: AuthenticatedRequest, res) => {
    const bizId = Number(req.params.id);
    const store = readStore();
    const ws = getOwnedWorkspace(store, bizId, req.user!.id);
    if (!ws) return void res.status(404).json({ error: 'Business workspace not found.' });
    if (!hasPermission(ws, req.activeRole, 'createBills')) {
      return void res.status(403).json({ error: `Role ${req.activeRole} lacks Create bills permission.` });
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const docType = String(body.type || 'GST Tax Invoice').trim();
    const lines = sanitizeLines(body.lines);
    if (lines.length === 0) {
      return void res.status(400).json({ error: 'Add at least one item before saving.' });
    }

    const customerId = body.customerId ? Number(body.customerId) : 0;
    const inter = Boolean(body.inter);
    const inclusive = Boolean(body.inclusive);
    const invDiscPct = Math.min(100, Math.max(0, Number(body.invDiscPct) || 0));
    const invDiscAmt = Math.max(0, Number(body.invDiscAmt) || 0);
    const method: PaymentMethod = VALID_PAYMENT_METHODS.includes(body.method as PaymentMethod)
      ? (body.method as PaymentMethod)
      : 'UPI';
    const dueDate = String(body.dueDate || '').trim() || addDaysIso(todayIso(), 14);
    const notes = String(body.notes || '').trim();
    const paidAmount =
      body.paidAmount !== undefined && body.paidAmount !== ''
        ? Math.max(0, Number(body.paidAmount) || 0)
        : undefined;

    const invoice = issueInvoiceInWorkspace(store, ws, {
      type: docType,
      customerId,
      lines,
      inter,
      inclusive,
      invDiscPct,
      invDiscAmt,
      method,
      paidAmount,
      dueDate,
      notes,
    });

    saveStore(store);
    res.status(201).json({ invoice, business: ws });
  });

  app.post('/api/businesses/:id/held-bills', requireAuth, (req: AuthenticatedRequest, res) => {
    const bizId = Number(req.params.id);
    const store = readStore();
    const ws = getOwnedWorkspace(store, bizId, req.user!.id);
    if (!ws) return void res.status(404).json({ error: 'Business workspace not found.' });
    if (!hasPermission(ws, req.activeRole, 'createBills')) {
      return void res.status(403).json({ error: `Role ${req.activeRole} lacks Create bills permission.` });
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const lines = sanitizeLines(body.lines);
    if (lines.length === 0) {
      return void res.status(400).json({ error: 'Nothing to hold — add items first.' });
    }
    const custId = Number(body.custId) || 0;
    const customer = ws.customers.find((c) => c.id === custId);
    const held = {
      id: allocateId(store),
      lines,
      type: String(body.type || 'GST Tax Invoice'),
      custId,
      customer: customer ? customer.name : String(body.customer || 'Walk-in'),
      createdAt: new Date().toISOString(),
    };
    ws.heldBills.unshift(held);
    saveStore(store);
    res.status(201).json({ heldBill: held, business: ws });
  });

  app.delete('/api/businesses/:id/held-bills/:hid', requireAuth, (req: AuthenticatedRequest, res) => {
    const bizId = Number(req.params.id);
    const hid = Number(req.params.hid);
    const store = readStore();
    const ws = getOwnedWorkspace(store, bizId, req.user!.id);
    if (!ws) return void res.status(404).json({ error: 'Business workspace not found.' });
    if (!hasPermission(ws, req.activeRole, 'createBills')) {
      return void res.status(403).json({ error: `Role ${req.activeRole} lacks Create bills permission.` });
    }
    ws.heldBills = ws.heldBills.filter((h) => h.id !== hid);
    saveStore(store);
    res.json({ business: ws });
  });

  app.post('/api/businesses/:id/quotes', requireAuth, (req: AuthenticatedRequest, res) => {
    const bizId = Number(req.params.id);
    const store = readStore();
    const ws = getOwnedWorkspace(store, bizId, req.user!.id);
    if (!ws) return void res.status(404).json({ error: 'Business workspace not found.' });
    if (!hasPermission(ws, req.activeRole, 'createBills')) {
      return void res.status(403).json({ error: `Role ${req.activeRole} lacks Create bills permission.` });
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const lines = sanitizeLines(body.lines);
    if (lines.length === 0) {
      return void res.status(400).json({ error: 'Add at least one item before saving.' });
    }

    const customerId = Number(body.customerId) || 0;
    const customer = ws.customers.find((c) => c.id === customerId);
    const docType = String(body.type || 'GST Quotation');
    const nonGst = isNonGstType(docType);
    const calc = computeInvoiceTotals(lines, ws.products, {
      inter: Boolean(body.inter),
      inclusive: Boolean(body.inclusive),
      invDiscPct: Math.min(100, Math.max(0, Number(body.invDiscPct) || 0)),
      invDiscAmt: Math.max(0, Number(body.invDiscAmt) || 0),
      isNonGst: nonGst,
    });

    const cogs = lines.reduce((sum, l) => {
      const prod = ws.products.find((p) => p.id === l.pid);
      return sum + (prod?.buy || 0) * l.qty;
    }, 0);
    const margin = Math.round(((calc.taxable - cogs) / Math.max(1, calc.taxable)) * 100);

    const prefix = ws.profile.invoicePrefix || 'INV';
    const quote = {
      id: allocateId(store),
      no: `${prefix}Q-${101 + ws.quotes.length}`,
      customerId: customer ? customer.id : undefined,
      customer: customer ? customer.name : 'Walk-in Customer',
      phone: customer ? customer.phone : '',
      date: todayIso(),
      expiry: addDaysIso(todayIso(), 14),
      status: 'Sent' as QuotationStatus,
      lines,
      total: calc.total,
      margin,
      nonGst,
    };

    ws.quotes.unshift(quote);
    saveStore(store);
    res.status(201).json({ quote, business: ws });
  });

  app.patch('/api/businesses/:id/quotes/:qid/status', requireAuth, (req: AuthenticatedRequest, res) => {
    const bizId = Number(req.params.id);
    const qid = Number(req.params.qid);
    const store = readStore();
    const ws = getOwnedWorkspace(store, bizId, req.user!.id);
    if (!ws) return void res.status(404).json({ error: 'Business workspace not found.' });
    if (!hasPermission(ws, req.activeRole, 'createBills')) {
      return void res.status(403).json({ error: `Role ${req.activeRole} lacks Create bills permission.` });
    }

    const quote = ws.quotes.find((q) => q.id === qid);
    if (!quote) return void res.status(404).json({ error: 'Quotation not found.' });

    const status = String((req.body || {}).status || '') as QuotationStatus;
    if (!VALID_QUOTE_STATUSES.includes(status)) {
      return void res.status(400).json({ error: 'Invalid quotation status.' });
    }
    quote.status = status;
    saveStore(store);
    res.json({ quote, business: ws });
  });

  app.post('/api/businesses/:id/quotes/:qid/convert', requireAuth, (req: AuthenticatedRequest, res) => {
    const bizId = Number(req.params.id);
    const qid = Number(req.params.qid);
    const store = readStore();
    const ws = getOwnedWorkspace(store, bizId, req.user!.id);
    if (!ws) return void res.status(404).json({ error: 'Business workspace not found.' });
    if (!hasPermission(ws, req.activeRole, 'createBills')) {
      return void res.status(403).json({ error: `Role ${req.activeRole} lacks Create bills permission.` });
    }

    const quote = ws.quotes.find((q) => q.id === qid);
    if (!quote) return void res.status(404).json({ error: 'Quotation not found.' });

    const matchedCustomer = ws.customers.find(
      (c) => (quote.customerId && c.id === quote.customerId) || c.name === quote.customer
    );

    const invoice = issueInvoiceInWorkspace(store, ws, {
      type: quote.nonGst ? 'Non-GST Invoice' : 'GST Tax Invoice',
      customerId: matchedCustomer?.id || 0,
      customerName: quote.customer,
      customerPhone: quote.phone,
      lines: quote.lines,
      inter: false,
      inclusive: false,
      invDiscPct: 0,
      invDiscAmt: 0,
      method: 'Credit',
      paidAmount: 0,
      dueDate: addDaysIso(todayIso(), 14),
      notes: `Converted from ${quote.no}`,
    });

    quote.status = 'Accepted';
    saveStore(store);
    res.status(201).json({ invoice, quote, business: ws });
  });

  // --- Automated / Recurring Invoicing ---
  app.post('/api/businesses/:id/recurring', requireAuth, (req: AuthenticatedRequest, res) => {
    const bizId = Number(req.params.id);
    const store = readStore();
    const ws = getOwnedWorkspace(store, bizId, req.user!.id);
    if (!ws) return void res.status(404).json({ error: 'Business workspace not found.' });
    if (!hasPermission(ws, req.activeRole, 'createBills')) {
      return void res.status(403).json({ error: `Role ${req.activeRole} lacks Create bills permission.` });
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const title = String(body.title || '').trim();
    const lines = sanitizeLines(body.lines);
    if (!title || lines.length === 0) {
      return void res.status(400).json({ error: 'Schedule title and at least one item are required.' });
    }

    const frequency: RecurringFrequency = VALID_FREQUENCIES.includes(body.frequency as RecurringFrequency)
      ? (body.frequency as RecurringFrequency)
      : 'Monthly';
    const customerId = Number(body.customerId) || 0;
    const customer = ws.customers.find((c) => c.id === customerId);
    const startDate = String(body.startDate || '').trim() || todayIso();
    const nextRunDate = String(body.nextRunDate || '').trim() || startDate;

    const schedule = {
      id: allocateId(store),
      title,
      customerId: customer ? customer.id : undefined,
      customerName: customer ? customer.name : String(body.customerName || 'Walk-in Customer'),
      invoiceType: String(body.invoiceType || 'GST Tax Invoice'),
      lines,
      inter: Boolean(body.inter),
      inclusive: Boolean(body.inclusive),
      frequency,
      startDate,
      nextRunDate,
      dueDays: Math.max(0, Number(body.dueDays) || 14),
      autoIssue: body.autoIssue !== undefined ? Boolean(body.autoIssue) : true,
      status: 'Active' as const,
      runsCompleted: 0,
    };

    ws.recurringInvoices.unshift(schedule);
    saveStore(store);
    res.status(201).json({ schedule, business: ws });
  });

  app.patch('/api/businesses/:id/recurring/:rid', requireAuth, (req: AuthenticatedRequest, res) => {
    const bizId = Number(req.params.id);
    const rid = Number(req.params.rid);
    const store = readStore();
    const ws = getOwnedWorkspace(store, bizId, req.user!.id);
    if (!ws) return void res.status(404).json({ error: 'Business workspace not found.' });
    if (!hasPermission(ws, req.activeRole, 'createBills')) {
      return void res.status(403).json({ error: `Role ${req.activeRole} lacks Create bills permission.` });
    }

    const schedule = ws.recurringInvoices.find((r) => r.id === rid);
    if (!schedule) return void res.status(404).json({ error: 'Recurring schedule not found.' });

    const body = (req.body || {}) as Record<string, unknown>;
    if (body.status === 'Active' || body.status === 'Paused') {
      schedule.status = body.status;
    }
    if (typeof body.autoIssue === 'boolean') {
      schedule.autoIssue = body.autoIssue;
    }
    if (VALID_FREQUENCIES.includes(body.frequency as RecurringFrequency)) {
      schedule.frequency = body.frequency as RecurringFrequency;
    }
    if (typeof body.nextRunDate === 'string' && body.nextRunDate.trim()) {
      schedule.nextRunDate = body.nextRunDate.trim();
    }
    saveStore(store);
    res.json({ schedule, business: ws });
  });

  app.delete('/api/businesses/:id/recurring/:rid', requireAuth, (req: AuthenticatedRequest, res) => {
    const bizId = Number(req.params.id);
    const rid = Number(req.params.rid);
    const store = readStore();
    const ws = getOwnedWorkspace(store, bizId, req.user!.id);
    if (!ws) return void res.status(404).json({ error: 'Business workspace not found.' });
    if (!hasPermission(ws, req.activeRole, 'createBills')) {
      return void res.status(403).json({ error: `Role ${req.activeRole} lacks Create bills permission.` });
    }
    ws.recurringInvoices = ws.recurringInvoices.filter((r) => r.id !== rid);
    saveStore(store);
    res.json({ business: ws });
  });

  app.post('/api/businesses/:id/recurring/:rid/run', requireAuth, (req: AuthenticatedRequest, res) => {
    const bizId = Number(req.params.id);
    const rid = Number(req.params.rid);
    const store = readStore();
    const ws = getOwnedWorkspace(store, bizId, req.user!.id);
    if (!ws) return void res.status(404).json({ error: 'Business workspace not found.' });
    if (!hasPermission(ws, req.activeRole, 'createBills')) {
      return void res.status(403).json({ error: `Role ${req.activeRole} lacks Create bills permission.` });
    }

    const schedule = ws.recurringInvoices.find((r) => r.id === rid);
    if (!schedule) return void res.status(404).json({ error: 'Recurring schedule not found.' });

    const result = executeRecurringSchedule(store, ws, schedule, 'Manual');
    saveStore(store);
    res.status(201).json({ invoice: result.invoice, log: result.log, business: ws });
  });

  app.post('/api/businesses/:id/recurring/process-due', requireAuth, (req: AuthenticatedRequest, res) => {
    const bizId = Number(req.params.id);
    const store = readStore();
    const ws = getOwnedWorkspace(store, bizId, req.user!.id);
    if (!ws) return void res.status(404).json({ error: 'Business workspace not found.' });
    if (!hasPermission(ws, req.activeRole, 'createBills')) {
      return void res.status(403).json({ error: `Role ${req.activeRole} lacks Create bills permission.` });
    }

    const logs = runDueRecurringForWorkspace(store, ws);
    if (logs.length > 0) saveStore(store);
    res.json({ executed: logs.length, logs, business: ws });
  });

  // --- Payment Tracking Ledger ---
  app.post('/api/businesses/:id/payments', requireAuth, (req: AuthenticatedRequest, res) => {
    const bizId = Number(req.params.id);
    const store = readStore();
    const ws = getOwnedWorkspace(store, bizId, req.user!.id);
    if (!ws) return void res.status(404).json({ error: 'Business workspace not found.' });

    const body = (req.body || {}) as Record<string, unknown>;
    const direction = body.direction === 'Outbound' ? 'Outbound' : 'Inbound';
    const requiredPerm: PermissionKey = direction === 'Outbound' ? 'managePurchases' : 'createBills';
    if (!hasPermission(ws, req.activeRole, requiredPerm)) {
      return void res.status(403).json({ error: `Role ${req.activeRole} lacks permission to record ${direction.toLowerCase()} payments.` });
    }

    const amount = Number(body.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      return void res.status(400).json({ error: 'Enter a valid positive payment amount.' });
    }
    const method: PaymentMethod = VALID_PAYMENT_METHODS.includes(body.method as PaymentMethod)
      ? (body.method as PaymentMethod)
      : 'UPI';
    const paidAt = String(body.paidAt || '').trim() || todayIso();
    const reference = String(body.reference || '').trim();
    const notes = String(body.notes || '').trim();

    if (direction === 'Inbound') {
      const invoiceId = body.invoiceId ? Number(body.invoiceId) : 0;
      const invoice = invoiceId ? ws.invoices.find((inv) => inv.id === invoiceId) : undefined;
      let partyName = String(body.partyName || '').trim() || 'Walk-in Customer';
      let partyId = body.partyId ? Number(body.partyId) : undefined;
      let status: 'Settled' | 'Partial' = 'Settled';

      if (invoice) {
        const balance = Math.max(0, invoice.total - invoice.paid);
        const applied = Math.min(balance, amount);
        invoice.paid += applied;
        invoice.status = deriveInvoiceStatus(invoice.total, invoice.paid, invoice.dueDate);
        partyName = invoice.customer;
        partyId = invoice.customerId;
        status = invoice.paid >= invoice.total ? 'Settled' : 'Partial';

        if (invoice.customerId) {
          const cust = ws.customers.find((c) => c.id === invoice.customerId);
          if (cust) cust.due = Math.max(0, cust.due - applied);
        }
      } else if (partyId) {
        const cust = ws.customers.find((c) => c.id === partyId);
        if (cust) {
          partyName = cust.name;
          cust.due = Math.max(0, cust.due - amount);
        }
      }

      const record = {
        id: allocateId(store),
        direction: 'Inbound' as const,
        partyType: 'Customer' as const,
        partyId,
        partyName,
        invoiceId: invoice?.id,
        invoiceNo: invoice?.no,
        amount,
        method,
        reference,
        notes,
        paidAt,
        dueDate: invoice?.dueDate,
        status,
      };
      ws.payments.unshift(record);
      saveStore(store);
      return void res.status(201).json({ payment: record, business: ws });
    }

    // Outbound supplier settlement
    const purchaseId = body.purchaseId ? Number(body.purchaseId) : 0;
    const purchase = purchaseId ? ws.purchases.find((p) => p.id === purchaseId) : undefined;
    let partyName = String(body.partyName || '').trim() || 'Supplier';
    let partyId = body.partyId ? Number(body.partyId) : undefined;
    let status: 'Settled' | 'Partial' = 'Settled';

    if (purchase) {
      const balance = Math.max(0, purchase.amount - purchase.paid);
      const applied = Math.min(balance, amount);
      purchase.paid += applied;
      partyName = purchase.supplier;
      partyId = purchase.supplierId;
      status = purchase.paid >= purchase.amount ? 'Settled' : 'Partial';

      if (purchase.supplierId) {
        const sup = ws.suppliers.find((s) => s.id === purchase.supplierId);
        if (sup) sup.due = Math.max(0, sup.due - applied);
      }
    } else if (partyId) {
      const sup = ws.suppliers.find((s) => s.id === partyId);
      if (sup) {
        partyName = sup.name;
        sup.due = Math.max(0, sup.due - amount);
      }
    }

    const record = {
      id: allocateId(store),
      direction: 'Outbound' as const,
      partyType: 'Supplier' as const,
      partyId,
      partyName,
      purchaseId: purchase?.id,
      purchaseNo: purchase?.no,
      amount,
      method,
      reference,
      notes,
      paidAt,
      status,
    };
    ws.payments.unshift(record);
    saveStore(store);
    res.status(201).json({ payment: record, business: ws });
  });

  // Unused helper reference check
  void NON_STOCK_DOC_TYPES;

  // --- Vite / Static Serving ---
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`ShopiQ listening on http://localhost:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
