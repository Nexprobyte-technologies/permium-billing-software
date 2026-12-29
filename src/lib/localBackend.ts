import type {
  BusinessProfile,
  BusinessWorkspace,
  Customer,
  Expense,
  HeldBill,
  Invoice,
  InvoiceLine,
  PaymentMethod,
  PaymentRecord,
  PermissionKey,
  Product,
  Purchase,
  PurchaseKind,
  Quotation,
  QuotationStatus,
  RecurringFrequency,
  RecurringInvoice,
  RecurringRunLog,
  RoleName,
  RolePermissionsMatrix,
  Supplier,
  TaxMode,
} from '../types';
import {
  defaultHardwareSettings,
  normalizeAltBarcodes,
  normalizeBarcodeValue,
  normalizeHardwareSettings,
} from '../../server/hardware.ts';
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
} from '../../server/engine.ts';

interface LocalUser {
  id: number;
  name: string;
  businessName: string;
  mobile: string;
  email: string;
  password: string;
  twoFactorEnabled: boolean;
  createdAt: string;
}

interface LocalStore {
  nextBusinessId: number;
  nextRecordId: number;
  users: LocalUser[];
  businesses: BusinessWorkspace[];
}

const STORAGE_KEY = 'shoipq_local_store_v1';
const VALID_ROLES: RoleName[] = ['Owner', 'Manager', 'Cashier', 'Accountant'];
const VALID_PAYMENT_METHODS: PaymentMethod[] = ['Cash', 'UPI', 'Card', 'Bank Transfer', 'Credit'];
const VALID_FREQUENCIES: RecurringFrequency[] = ['Daily', 'Weekly', 'Monthly', 'Quarterly', 'Yearly'];
const VALID_QUOTE_STATUSES: QuotationStatus[] = ['Sent', 'Viewed', 'Accepted', 'Rejected'];
const VALID_TEMPLATES = [
  'Premium Gradient',
  'Classic A4',
  'Minimal',
  'Thermal 80mm',
  'Thermal 58mm',
];
const PERMISSION_KEYS: PermissionKey[] = [
  'createBills',
  'editInventory',
  'viewReports',
  'managePurchases',
  'gstReports',
];

function defaultRolePermissions(): RolePermissionsMatrix {
  return {
    Owner: {
      createBills: true,
      editInventory: true,
      viewReports: true,
      managePurchases: true,
      gstReports: true,
    },
    Manager: {
      createBills: true,
      editInventory: true,
      viewReports: true,
      managePurchases: true,
      gstReports: false,
    },
    Cashier: {
      createBills: true,
      editInventory: false,
      viewReports: false,
      managePurchases: false,
      gstReports: false,
    },
    Accountant: {
      createBills: false,
      editInventory: false,
      viewReports: true,
      managePurchases: false,
      gstReports: true,
    },
  };
}

function emptyStore(): LocalStore {
  return { nextBusinessId: 1, nextRecordId: 100, users: [], businesses: [] };
}

function loadStore(): LocalStore {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return emptyStore();
    const parsed = JSON.parse(raw) as Partial<LocalStore>;
    const businesses = Array.isArray(parsed.businesses) ? parsed.businesses : [];
    for (const ws of businesses) {
      if (ws?.profile && !ws.profile.hardware) {
        ws.profile.hardware = normalizeHardwareSettings(undefined);
      } else if (ws?.profile?.hardware) {
        ws.profile.hardware = normalizeHardwareSettings(ws.profile.hardware);
      }
    }
    return {
      nextBusinessId: typeof parsed.nextBusinessId === 'number' ? parsed.nextBusinessId : 1,
      nextRecordId: typeof parsed.nextRecordId === 'number' ? parsed.nextRecordId : 100,
      users: Array.isArray(parsed.users) ? parsed.users : [],
      businesses,
    };
  } catch {
    return emptyStore();
  }
}

function persist(store: LocalStore): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
  } catch {
    // Ignore storage quota/privacy errors
  }
}

function allocateId(store: LocalStore): number {
  const id = store.nextRecordId;
  store.nextRecordId += 1;
  return id;
}

function publicUser(user: LocalUser) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    mobile: user.mobile,
    businessName: user.businessName,
    twoFactorEnabled: user.twoFactorEnabled,
    createdAt: user.createdAt,
  };
}

function normalizeSignedToken(token: string | null): { userId: number } | null {
  if (!token || !token.startsWith('local.')) return null;
  const parts = token.split('.');
  const userId = Number(parts[1]);
  if (!Number.isFinite(userId)) return null;
  return { userId };
}

function fail(message: string, status = 400): never {
  const err = new Error(message) as Error & { status?: number };
  err.status = status;
  throw err;
}

function requireUser(store: LocalStore, token: string | null): LocalUser {
  const payload = normalizeSignedToken(token);
  if (!payload) fail('Authentication required.', 401);
  const user = store.users.find((u) => u.id === payload!.userId);
  if (!user) fail('Account no longer exists.', 401);
  return user;
}

function getOwnedWorkspace(store: LocalStore, bizId: number, userId: number): BusinessWorkspace {
  const ws = store.businesses.find(
    (b) => b.profile.id === bizId && b.profile.ownerUserId === userId,
  );
  if (!ws) fail('Business workspace not found.', 404);
  return ws;
}

function hasPermission(ws: BusinessWorkspace, role: RoleName | undefined, perm: PermissionKey): boolean {
  return Boolean(ws.profile.rolePermissions?.[role ?? 'Owner']?.[perm]);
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

const LOGO_DATA_URI_RE = /^data:image\/(png|jpeg|jpg|webp|svg\+xml);base64,[A-Za-z0-9+/=]+$/i;

function validateLogo(logo: unknown): string {
  if (logo === undefined || logo === null || logo === '') return '';
  if (typeof logo !== 'string') fail('Logo must be a valid base64 image data URI.');
  const trimmed = logo.trim();
  if (!trimmed) return '';
  if (trimmed.length > 1_000_000) fail('Logo image size exceeds 1 MB limit.');
  if (!LOGO_DATA_URI_RE.test(trimmed)) {
    fail('Unsupported logo format. Upload PNG, JPG, WEBP, or SVG.');
  }
  return trimmed;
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

function runDueForOwned(store: LocalStore, userId: number): BusinessWorkspace[] {
  const owned = store.businesses.filter((b) => b.profile.ownerUserId === userId);
  let changed = false;
  for (const ws of owned) {
    const logs = runDueRecurringForWorkspace(store as never, ws as never, false);
    if (logs.length > 0) changed = true;
    if (healWorkspaceBarcodes(ws)) changed = true;
  }
  if (changed) persist(store);
  return owned;
}

export function hasLocalSession(token: string | null): boolean {
  return normalizeSignedToken(token) !== null;
}

export function handleLocalRequest<T>(
  path: string,
  method: string,
  body: Record<string, unknown>,
  token: string | null,
  roleHeader: RoleName,
): T {
  const store = loadStore();
  const pathname = path.split('?')[0];
  const verb = (method || 'GET').toUpperCase();
  const activeRole: RoleName = VALID_ROLES.includes(roleHeader) ? roleHeader : 'Owner';

  const json = (data: unknown): T => {
    persist(store);
    return JSON.parse(JSON.stringify(data)) as T;
  };

  // --- Auth ---
  if (pathname === '/api/auth/signup' && verb === 'POST') {
    const name = String(body.name || '').trim();
    const businessName = String(body.businessName || '').trim();
    const mobile = String(body.mobile || '').trim();
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    if (!name || !businessName || !mobile || !email || !password) {
      fail('All fields are required.');
    }
    if (!email.includes('@') || !email.includes('.')) fail('Enter a valid email address.');
    if (password.length < 4) fail('Password must be at least 4 characters.');
    if (store.users.some((u) => u.email.toLowerCase() === email)) {
      fail('Account already exists. Please log in.', 409);
    }
    const user: LocalUser = {
      id: allocateId(store),
      name,
      businessName,
      mobile,
      email,
      password,
      twoFactorEnabled: false,
      createdAt: new Date().toISOString(),
    };
    store.users.push(user);
    persist(store);
    return json({
      token: `local.${user.id}.${Date.now()}`,
      role: 'Owner',
      user: publicUser(user),
      businesses: [],
    });
  }

  if (pathname === '/api/auth/login' && verb === 'POST') {
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    if (!email || !password) fail('Email address and password are required.');
    const user = store.users.find((u) => u.email.toLowerCase() === email);
    if (!user || user.password !== password) fail('Invalid email or password.', 401);
    const owned = runDueForOwned(store, user.id);
    return json({
      token: `local.${user.id}.${Date.now()}`,
      role: 'Owner',
      user: publicUser(user),
      businesses: owned,
    });
  }

  if (pathname === '/api/auth/me' && verb === 'GET') {
    const user = requireUser(store, token);
    const owned = runDueForOwned(store, user.id);
    return json({ user: publicUser(user), role: activeRole, businesses: owned });
  }

  if (pathname === '/api/auth/logout' && verb === 'POST') {
    return json({ ok: true });
  }

  if (pathname === '/api/auth/2fa' && verb === 'PATCH') {
    const user = requireUser(store, token);
    user.twoFactorEnabled = Boolean(body.enabled);
    return json({ user: publicUser(user) });
  }

  if (pathname === '/api/businesses' && verb === 'GET') {
    const user = requireUser(store, token);
    return json({ businesses: runDueForOwned(store, user.id) });
  }

  if (pathname === '/api/businesses' && verb === 'POST') {
    const user = requireUser(store, token);
    const brandName = String(body.brandName || '').trim();
    if (!brandName) fail('Brand name is required.');
    const logo = validateLogo(body.logo);
    const taxMode: TaxMode = body.taxMode === 'NON-GST' ? 'NON-GST' : 'GST';
    const rawGstin = String(body.gstin || '').trim();
    if (taxMode === 'GST' && !rawGstin) fail('Enter GSTIN or choose Non-GST.');

    const bizId = allocateId(store);
    const state = String(body.state || 'Maharashtra').trim() || 'Maharashtra';
    const invoicePrefix =
      String(body.invoicePrefix || 'INV')
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9-]/g, '')
        .slice(0, 8) || 'INV';

    const profile: BusinessProfile = {
      id: bizId,
      ownerUserId: user.id,
      brandName,
      logo,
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
      owner: String(body.owner || user.name || '').trim(),
      city: state,
      users: 1,
      invoiceTemplate: 'Premium Gradient',
      rolePermissions: defaultRolePermissions(),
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
    return json({ business: workspace });
  }

  const bizMatch = /^\/api\/businesses\/(\d+)(?:\/(.*))?$/.exec(pathname);
  if (bizMatch) {
    const user = requireUser(store, token);
    const bizId = Number(bizMatch[1]);
    const rest = bizMatch[2] || '';
    const ws = getOwnedWorkspace(store, bizId, user.id);

    if (!rest && verb === 'GET') {
      const logs = runDueRecurringForWorkspace(store as never, ws as never, false);
      const healed = healWorkspaceBarcodes(ws);
      if (logs.length > 0 || healed) persist(store);
      return json({ business: ws });
    }

    if (rest === 'profile' && verb === 'PATCH') {
      if (activeRole !== 'Owner') {
        fail('Only Owner can modify business settings and role permissions.', 403);
      }
      const p = ws.profile;
      if (body.brandName !== undefined) {
        const bn = String(body.brandName || '').trim();
        if (!bn) fail('Business name cannot be empty.');
        p.brandName = bn;
      }
      if (body.logo !== undefined) p.logo = validateLogo(body.logo);
      if (body.taxMode === 'GST' || body.taxMode === 'NON-GST') p.taxMode = body.taxMode;
      if (body.gstin !== undefined) {
        p.gstin = String(body.gstin || '').trim() || (p.taxMode === 'NON-GST' ? 'Non-GST' : '—');
      }
      if (body.phone !== undefined) p.phone = String(body.phone || '').trim();
      if (body.email !== undefined) p.email = String(body.email || '').trim();
      if (body.address !== undefined) p.address = String(body.address || '').trim();
      if (body.state !== undefined) {
        const s = String(body.state || '').trim();
        if (s) {
          p.state = s;
          p.city = s;
        }
      }
      if (body.owner !== undefined) p.owner = String(body.owner || '').trim();
      if (body.invoicePrefix !== undefined) {
        const next = String(body.invoicePrefix || '')
          .trim()
          .toUpperCase()
          .replace(/[^A-Z0-9-]/g, '')
          .slice(0, 8);
        if (next) p.invoicePrefix = next;
      }
      if (typeof body.active === 'boolean') p.active = body.active;
      if (typeof body.invoiceTemplate === 'string' && VALID_TEMPLATES.includes(body.invoiceTemplate)) {
        p.invoiceTemplate = body.invoiceTemplate as BusinessProfile['invoiceTemplate'];
      }
      if (body.rolePermissions && typeof body.rolePermissions === 'object') {
        const incoming = body.rolePermissions as Record<string, Record<string, unknown>>;
        const nextMatrix = { ...p.rolePermissions } as RolePermissionsMatrix;
        for (const role of VALID_ROLES) {
          const rObj = incoming[role];
          if (!rObj || typeof rObj !== 'object') continue;
          const row = { ...nextMatrix[role] };
          for (const perm of PERMISSION_KEYS) {
            if (typeof rObj[perm] === 'boolean') {
              row[perm] = role === 'Owner' ? true : Boolean(rObj[perm]);
            }
          }
          nextMatrix[role] = row;
        }
        nextMatrix.Owner = defaultRolePermissions().Owner;
        p.rolePermissions = nextMatrix;
      }
      if (body.hardware !== undefined) {
        p.hardware = normalizeHardwareSettings(body.hardware);
      }
      return json({ business: ws });
    }

    // --- Products ---
    if (rest === 'products' && verb === 'POST') {
      if (!hasPermission(ws, activeRole, 'editInventory')) {
        fail(`Role ${activeRole} lacks Edit inventory permission.`, 403);
      }
      const name = String(body.name || '').trim();
      if (!name) fail('Product name is required.');
      const id = allocateId(store);
      const existingCodes = ws.products.flatMap((p) => [p.barcode, ...(p.altBarcodes || [])]);
      const barcode =
        normalizeBarcodeValue(body.barcode) || generateUniqueBarcode(existingCodes);
      const altBarcodes = normalizeAltBarcodes(body.altBarcodes).filter(
        (code) => code.toLowerCase() !== barcode.toLowerCase(),
      );
      const conflict = [barcode, ...altBarcodes].find((code) =>
        ws.products.some(
          (p) =>
            String(p.barcode || '').trim().toLowerCase() === code.toLowerCase() ||
            (p.altBarcodes || []).some((alt) => alt.toLowerCase() === code.toLowerCase()),
        ),
      );
      if (conflict) fail(`Barcode "${conflict}" already belongs to another product.`, 409);
      const product: Product = {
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
      return json({ product, business: ws });
    }

    if (rest === 'products/import' && verb === 'POST') {
      if (!hasPermission(ws, activeRole, 'editInventory')) {
        fail(`Role ${activeRole} lacks Edit inventory permission.`, 403);
      }
      const items = Array.isArray(body.items) ? (body.items as Record<string, unknown>[]) : [];
      if (items.length === 0) fail('Select at least one product to import.');
      let added = 0;
      let updated = 0;
      const duplicateNames: string[] = [];
      for (const row of items) {
        const name = String(row.name || '').trim();
        if (!name) continue;
        const qty = Math.max(0, Number(row.qty) || 0);
        const buy = Math.max(0, Number(row.buy) || 0);
        const sell = Math.max(0, Number(row.sell) || buy);
        const gst = Math.max(0, Number(row.gst) || 0);
        const cat = String(row.cat || 'General').trim() || 'General';
        const rawBarcode = normalizeBarcodeValue(row.barcode);
        const existingIdx = ws.products.findIndex(
          (p) => p.name.toLowerCase() === name.toLowerCase(),
        );
        if (existingIdx >= 0) {
          const cur = ws.products[existingIdx];
          const safeBarcode =
            rawBarcode &&
            !ws.products.some(
              (p) =>
                p.id !== cur.id &&
                (String(p.barcode || '').trim().toLowerCase() === rawBarcode.toLowerCase() ||
                  (p.altBarcodes || []).some((alt) => alt.toLowerCase() === rawBarcode.toLowerCase())),
            )
              ? rawBarcode
              : cur.barcode;
          ws.products[existingIdx] = {
            ...cur,
            stock: cur.stock + qty,
            buy: buy || cur.buy,
            sell: sell || cur.sell,
            gst,
            cat,
            barcode: safeBarcode,
          };
          updated += 1;
          duplicateNames.push(name);
        } else {
          const pid = allocateId(store);
          const barcodeOwner = rawBarcode
            ? ws.products.find(
                (p) =>
                  String(p.barcode || '').trim().toLowerCase() === rawBarcode.toLowerCase() ||
                  (p.altBarcodes || []).some((alt) => alt.toLowerCase() === rawBarcode.toLowerCase()),
              )
            : undefined;
          if (barcodeOwner) {
            barcodeOwner.stock += qty;
            barcodeOwner.buy = buy || barcodeOwner.buy;
            barcodeOwner.sell = sell || barcodeOwner.sell;
            barcodeOwner.gst = gst;
            barcodeOwner.cat = cat;
            updated += 1;
            duplicateNames.push(barcodeOwner.name);
            continue;
          }
          const rawCodes = ws.products.flatMap((p) => [p.barcode, ...(p.altBarcodes || [])]);
          ws.products.unshift({
            id: pid,
            name,
            sku: `SKU-${String(pid).padStart(4, '0')}`,
            barcode: rawBarcode || generateUniqueBarcode(rawCodes),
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
      return json({ added, updated, duplicateNames, business: ws });
    }

    if (rest === 'products/generate-barcodes' && verb === 'POST') {
      if (!hasPermission(ws, activeRole, 'editInventory')) {
        fail(`Role ${activeRole} lacks Edit inventory permission.`, 403);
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
      return json({ generated, business: ws });
    }

    const prodMatch = /^products\/(\d+)(?:\/(adjust-stock))?$/.exec(rest);
    if (prodMatch) {
      if (!hasPermission(ws, activeRole, 'editInventory')) {
        fail(`Role ${activeRole} lacks Edit inventory permission.`, 403);
      }
      const pid = Number(prodMatch[1]);
      const isAdjust = prodMatch[2] === 'adjust-stock';
      const idx = ws.products.findIndex((p) => p.id === pid);
      if (idx < 0) fail('Product not found.', 404);

      if (isAdjust && verb === 'POST') {
        const prod = ws.products[idx];
        const delta = Number(body.delta ?? 10);
        if (!Number.isFinite(delta)) fail('Invalid stock delta.');
        prod.stock = Math.max(0, prod.stock + delta);
        return json({ product: prod, business: ws });
      }
      if (verb === 'PATCH') {
        const current = ws.products[idx];
        const name = body.name !== undefined ? String(body.name || '').trim() : current.name;
        if (!name) fail('Product name is required.');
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
          ws.products.some(
            (p) =>
              p.id !== pid &&
              (String(p.barcode || '').trim().toLowerCase() === code.toLowerCase() ||
                (p.altBarcodes || []).some((alt) => alt.toLowerCase() === code.toLowerCase())),
          ),
        );
        if (conflict) fail(`Barcode "${conflict}" already belongs to another product.`, 409);
        const updated: Product = {
          ...current,
          name,
          sku:
            body.sku !== undefined
              ? String(body.sku || '').trim() || current.sku
              : current.sku,
          barcode: nextBarcode,
          altBarcodes: nextAltBarcodes,
          hsn: body.hsn !== undefined ? String(body.hsn || '').trim() || '—' : current.hsn,
          cat: body.cat !== undefined ? String(body.cat || '').trim() || current.cat : current.cat,
          buy: body.buy !== undefined ? Math.max(0, Number(body.buy) || 0) : current.buy,
          sell: body.sell !== undefined ? Math.max(0, Number(body.sell) || 0) : current.sell,
          gst: body.gst !== undefined ? Math.max(0, Number(body.gst) || 0) : current.gst,
          stock: body.stock !== undefined ? Math.max(0, Number(body.stock) || 0) : current.stock,
          reorder:
            body.reorder !== undefined ? Math.max(0, Number(body.reorder) || 0) : current.reorder,
          unit: body.unit !== undefined ? String(body.unit || '').trim() || current.unit : current.unit,
          image:
            body.image !== undefined
              ? String(body.image || '').trim() || undefined
              : current.image,
        };
        ws.products[idx] = updated;
        return json({ product: updated, business: ws });
      }
      if (verb === 'DELETE') {
        ws.products = ws.products.filter((p) => p.id !== pid);
        return json({ business: ws });
      }
    }

    // --- Customers ---
    if (rest === 'customers' && verb === 'POST') {
      if (!hasPermission(ws, activeRole, 'createBills')) {
        fail(`Role ${activeRole} lacks Create bills permission.`, 403);
      }
      const name = String(body.name || '').trim();
      if (!name) fail('Customer name is required.');
      const customer: Customer = {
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
      return json({ customer, business: ws });
    }

    const collectMatch = /^customers\/(\d+)\/collect$/.exec(rest);
    if (collectMatch && verb === 'POST') {
      if (!hasPermission(ws, activeRole, 'createBills')) {
        fail(`Role ${activeRole} lacks Create bills permission.`, 403);
      }
      const cid = Number(collectMatch[1]);
      const customer = ws.customers.find((c) => c.id === cid);
      if (!customer) fail('Customer not found.', 404);
      const method: PaymentMethod = VALID_PAYMENT_METHODS.includes(body.method as PaymentMethod)
        ? (body.method as PaymentMethod)
        : 'UPI';
      const paidAt = String(body.paidAt || '').trim() || todayIso();
      const reference = String(body.reference || '').trim();
      const notes = String(body.notes || '').trim() || 'Customer due collection';
      const requested = body.amount !== undefined ? Number(body.amount) : customer.due;
      const payAmt = Math.min(customer.due, Math.max(0, requested || 0));
      if (payAmt <= 0) fail('No outstanding balance or invalid amount.');
      let remaining = payAmt;
      const unpaidInvoices = [...ws.invoices]
        .filter(
          (inv) =>
            (inv.customerId === customer.id || inv.customer === customer.name) &&
            inv.total - inv.paid > 0,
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
      return json({ customer, business: ws });
    }

    // --- Suppliers ---
    if (rest === 'suppliers' && verb === 'POST') {
      if (!hasPermission(ws, activeRole, 'managePurchases')) {
        fail(`Role ${activeRole} lacks Manage purchases permission.`, 403);
      }
      const name = String(body.name || '').trim();
      if (!name) fail('Supplier name is required.');
      const supplier: Supplier = {
        id: allocateId(store),
        name,
        phone: String(body.phone || '').trim() || '—',
        city: String(body.city || '').trim() || '—',
        gstin: String(body.gstin || '').trim() || '—',
        due: 0,
        orders: 0,
      };
      ws.suppliers.unshift(supplier);
      return json({ supplier, business: ws });
    }

    const settleMatch = /^suppliers\/(\d+)\/settle$/.exec(rest);
    if (settleMatch && verb === 'POST') {
      if (!hasPermission(ws, activeRole, 'managePurchases')) {
        fail(`Role ${activeRole} lacks Manage purchases permission.`, 403);
      }
      const sid = Number(settleMatch[1]);
      const supplier = ws.suppliers.find((s) => s.id === sid);
      if (!supplier) fail('Supplier not found.', 404);
      const method: PaymentMethod = VALID_PAYMENT_METHODS.includes(body.method as PaymentMethod)
        ? (body.method as PaymentMethod)
        : 'Bank Transfer';
      const paidAt = String(body.paidAt || '').trim() || todayIso();
      const reference = String(body.reference || '').trim();
      const notes = String(body.notes || '').trim() || 'Supplier payable settlement';
      const requested = body.amount !== undefined ? Number(body.amount) : supplier.due;
      const payAmt = Math.min(supplier.due, Math.max(0, requested || 0));
      if (payAmt <= 0) fail('No payable due or invalid amount.');
      let remaining = payAmt;
      const unpaidPurchases = [...ws.purchases]
        .filter(
          (p) =>
            (p.supplierId === supplier.id || p.supplier === supplier.name) &&
            p.amount - p.paid > 0,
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
      return json({ supplier, business: ws });
    }

    // --- Purchases ---
    if (rest === 'purchases' && verb === 'POST') {
      if (!hasPermission(ws, activeRole, 'managePurchases')) {
        fail(`Role ${activeRole} lacks Manage purchases permission.`, 403);
      }
      const supplierId = Number(body.supplierId);
      const productId = Number(body.productId);
      const qty = Math.max(1, Number(body.qty) || 0);
      const kind: PurchaseKind =
        body.kind === 'Purchase Order' || body.kind === 'Purchase Return'
          ? body.kind
          : 'Purchase Invoice';
      const supplier = ws.suppliers.find((s) => s.id === supplierId);
      const product = ws.products.find((p) => p.id === productId);
      if (!supplier || !product || qty <= 0) fail('Select supplier, product, and valid quantity.');
      const rate =
        body.rate === '' || body.rate === undefined
          ? product.buy
          : Math.max(0, Number(body.rate) || 0);
      const amount = Math.round(qty * rate);
      if (amount <= 0) fail('Total purchase amount must be positive.');
      const paid =
        body.paid === '' || body.paid === undefined
          ? amount
          : Math.min(amount, Math.max(0, Number(body.paid) || 0));
      const purchase: Purchase = {
        id: allocateId(store),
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
      return json({ purchase, business: ws });
    }

    // --- Expenses ---
    if (rest === 'expenses' && verb === 'POST') {
      if (!hasPermission(ws, activeRole, 'managePurchases')) {
        fail(`Role ${activeRole} lacks Manage purchases permission.`, 403);
      }
      const label = String(body.label || '').trim();
      const amount = Number(body.amount);
      if (!label || !Number.isFinite(amount) || amount <= 0) {
        fail('Enter expense label and positive amount.');
      }
      const expense: Expense = {
        id: allocateId(store),
        label,
        cat: String(body.cat || 'Operations').trim() || 'Operations',
        date: String(body.date || '').trim() || todayIso(),
        amount,
      };
      ws.expenses.unshift(expense);
      return json({ expense, business: ws });
    }

    const expenseMatch = /^expenses\/(\d+)$/.exec(rest);
    if (expenseMatch && verb === 'DELETE') {
      if (!hasPermission(ws, activeRole, 'managePurchases')) {
        fail(`Role ${activeRole} lacks Manage purchases permission.`, 403);
      }
      const eid = Number(expenseMatch[1]);
      ws.expenses = ws.expenses.filter((e) => e.id !== eid);
      return json({ business: ws });
    }

    // --- Invoices ---
    if (rest === 'invoices' && verb === 'POST') {
      if (!hasPermission(ws, activeRole, 'createBills')) {
        fail(`Role ${activeRole} lacks Create bills permission.`, 403);
      }
      const docType = String(body.type || 'GST Tax Invoice').trim();
      const lines = sanitizeLines(body.lines);
      if (lines.length === 0) fail('Add at least one item before saving.');
      const customerId = body.customerId ? Number(body.customerId) : 0;
      const method: PaymentMethod = VALID_PAYMENT_METHODS.includes(body.method as PaymentMethod)
        ? (body.method as PaymentMethod)
        : 'UPI';
      const invoice = issueInvoiceInWorkspace(store as never, ws as never, {
        type: docType,
        customerId,
        lines,
        inter: Boolean(body.inter),
        inclusive: Boolean(body.inclusive),
        invDiscPct: Math.min(100, Math.max(0, Number(body.invDiscPct) || 0)),
        invDiscAmt: Math.max(0, Number(body.invDiscAmt) || 0),
        method,
        paidAmount:
          body.paidAmount !== undefined && body.paidAmount !== ''
            ? Math.max(0, Number(body.paidAmount) || 0)
            : undefined,
        dueDate: String(body.dueDate || '').trim() || addDaysIso(todayIso(), 14),
        notes: String(body.notes || '').trim(),
      });
      return json({ invoice, business: ws });
    }

    // --- Held bills ---
    if (rest === 'held-bills' && verb === 'POST') {
      if (!hasPermission(ws, activeRole, 'createBills')) {
        fail(`Role ${activeRole} lacks Create bills permission.`, 403);
      }
      const lines = sanitizeLines(body.lines);
      if (lines.length === 0) fail('Nothing to hold — add items first.');
      const custId = Number(body.custId) || 0;
      const customer = ws.customers.find((c) => c.id === custId);
      const held: HeldBill = {
        id: allocateId(store),
        lines,
        type: String(body.type || 'GST Tax Invoice'),
        custId,
        customer: customer ? customer.name : String(body.customer || 'Walk-in'),
        createdAt: new Date().toISOString(),
      };
      ws.heldBills.unshift(held);
      return json({ heldBill: held, business: ws });
    }

    const heldMatch = /^held-bills\/(\d+)$/.exec(rest);
    if (heldMatch && verb === 'DELETE') {
      if (!hasPermission(ws, activeRole, 'createBills')) {
        fail(`Role ${activeRole} lacks Create bills permission.`, 403);
      }
      const hid = Number(heldMatch[1]);
      ws.heldBills = ws.heldBills.filter((h) => h.id !== hid);
      return json({ business: ws });
    }

    // --- Quotations ---
    if (rest === 'quotes' && verb === 'POST') {
      if (!hasPermission(ws, activeRole, 'createBills')) {
        fail(`Role ${activeRole} lacks Create bills permission.`, 403);
      }
      const lines = sanitizeLines(body.lines);
      if (lines.length === 0) fail('Add at least one item before saving.');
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
      const quote: Quotation = {
        id: allocateId(store),
        no: `${prefix}Q-${101 + ws.quotes.length}`,
        customerId: customer ? customer.id : undefined,
        customer: customer ? customer.name : 'Walk-in Customer',
        phone: customer ? customer.phone : '',
        date: todayIso(),
        expiry: addDaysIso(todayIso(), 14),
        status: 'Sent',
        lines,
        total: calc.total,
        margin,
        nonGst,
      };
      ws.quotes.unshift(quote);
      return json({ quote, business: ws });
    }

    const quoteStatusMatch = /^quotes\/(\d+)\/status$/.exec(rest);
    if (quoteStatusMatch && verb === 'PATCH') {
      if (!hasPermission(ws, activeRole, 'createBills')) {
        fail(`Role ${activeRole} lacks Create bills permission.`, 403);
      }
      const qid = Number(quoteStatusMatch[1]);
      const quote = ws.quotes.find((q) => q.id === qid);
      if (!quote) fail('Quotation not found.', 404);
      const status = String(body.status || '') as QuotationStatus;
      if (!VALID_QUOTE_STATUSES.includes(status)) fail('Invalid quotation status.');
      quote.status = status;
      return json({ quote, business: ws });
    }

    const quoteConvertMatch = /^quotes\/(\d+)\/convert$/.exec(rest);
    if (quoteConvertMatch && verb === 'POST') {
      if (!hasPermission(ws, activeRole, 'createBills')) {
        fail(`Role ${activeRole} lacks Create bills permission.`, 403);
      }
      const qid = Number(quoteConvertMatch[1]);
      const quote = ws.quotes.find((q) => q.id === qid);
      if (!quote) fail('Quotation not found.', 404);
      const matchedCustomer = ws.customers.find(
        (c) => (quote.customerId && c.id === quote.customerId) || c.name === quote.customer,
      );
      const invoice = issueInvoiceInWorkspace(store as never, ws as never, {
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
      return json({ invoice, quote, business: ws });
    }

    // --- Recurring ---
    if (rest === 'recurring' && verb === 'POST') {
      if (!hasPermission(ws, activeRole, 'createBills')) {
        fail(`Role ${activeRole} lacks Create bills permission.`, 403);
      }
      const title = String(body.title || '').trim();
      const lines = sanitizeLines(body.lines);
      if (!title || lines.length === 0) {
        fail('Schedule title and at least one item are required.');
      }
      const frequency: RecurringFrequency = VALID_FREQUENCIES.includes(
        body.frequency as RecurringFrequency,
      )
        ? (body.frequency as RecurringFrequency)
        : 'Monthly';
      const customerId = Number(body.customerId) || 0;
      const customer = ws.customers.find((c) => c.id === customerId);
      const startDate = String(body.startDate || '').trim() || todayIso();
      const nextRunDate = String(body.nextRunDate || '').trim() || startDate;
      const schedule: RecurringInvoice = {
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
        status: 'Active',
        runsCompleted: 0,
      };
      ws.recurringInvoices.unshift(schedule);
      return json({ schedule, business: ws });
    }

    if (rest === 'recurring/process-due' && verb === 'POST') {
      if (!hasPermission(ws, activeRole, 'createBills')) {
        fail(`Role ${activeRole} lacks Create bills permission.`, 403);
      }
      const logs = runDueRecurringForWorkspace(store as never, ws as never, false);
      return json({ executed: logs.length, logs, business: ws });
    }

    const recurringRunMatch = /^recurring\/(\d+)\/run$/.exec(rest);
    if (recurringRunMatch && verb === 'POST') {
      if (!hasPermission(ws, activeRole, 'createBills')) {
        fail(`Role ${activeRole} lacks Create bills permission.`, 403);
      }
      const rid = Number(recurringRunMatch[1]);
      const schedule = ws.recurringInvoices.find((r) => r.id === rid);
      if (!schedule) fail('Recurring schedule not found.', 404);
      const result = executeRecurringSchedule(store as never, ws as never, schedule as never, 'Manual');
      return json({ invoice: result.invoice, log: result.log, business: ws });
    }

    const recurringMatch = /^recurring\/(\d+)$/.exec(rest);
    if (recurringMatch) {
      if (!hasPermission(ws, activeRole, 'createBills')) {
        fail(`Role ${activeRole} lacks Create bills permission.`, 403);
      }
      const rid = Number(recurringMatch[1]);
      if (verb === 'PATCH') {
        const schedule = ws.recurringInvoices.find((r) => r.id === rid);
        if (!schedule) fail('Recurring schedule not found.', 404);
        if (body.status === 'Active' || body.status === 'Paused') schedule.status = body.status;
        if (typeof body.autoIssue === 'boolean') schedule.autoIssue = body.autoIssue;
        if (VALID_FREQUENCIES.includes(body.frequency as RecurringFrequency)) {
          schedule.frequency = body.frequency as RecurringFrequency;
        }
        if (typeof body.nextRunDate === 'string' && body.nextRunDate.trim()) {
          schedule.nextRunDate = body.nextRunDate.trim();
        }
        return json({ schedule, business: ws });
      }
      if (verb === 'DELETE') {
        ws.recurringInvoices = ws.recurringInvoices.filter((r) => r.id !== rid);
        return json({ business: ws });
      }
    }

    // --- Payments ---
    if (rest === 'payments' && verb === 'POST') {
      const direction = body.direction === 'Outbound' ? 'Outbound' : 'Inbound';
      const requiredPerm: PermissionKey = direction === 'Outbound' ? 'managePurchases' : 'createBills';
      if (!hasPermission(ws, activeRole, requiredPerm)) {
        fail(`Role ${activeRole} lacks permission to record ${direction.toLowerCase()} payments.`, 403);
      }
      const amount = Number(body.amount);
      if (!Number.isFinite(amount) || amount <= 0) fail('Enter a valid positive payment amount.');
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
        const record: PaymentRecord = {
          id: allocateId(store),
          direction: 'Inbound',
          partyType: 'Customer',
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
        return json({ payment: record, business: ws });
      }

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
      const record: PaymentRecord = {
        id: allocateId(store),
        direction: 'Outbound',
        partyType: 'Supplier',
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
      return json({ payment: record, business: ws });
    }
  }

  fail('Not found', 404);
  return undefined as never;
}
