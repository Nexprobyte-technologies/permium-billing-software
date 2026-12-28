import fs from 'fs';
import path from 'path';
import type { BusinessWorkspace, RolePermissionsMatrix, StoreData } from './types.ts';
import { normalizeHardwareSettings } from './hardware.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const STORE_PATH = path.join(DATA_DIR, 'billing-store.json');

export function createDefaultRolePermissions(): RolePermissionsMatrix {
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

function emptyStore(): StoreData {
  return {
    nextBusinessId: 1,
    nextRecordId: 100,
    users: [],
    businesses: [],
  };
}

let cachedStore: StoreData | null = null;
let writeQueue: Promise<void> = Promise.resolve();

export function readStore(): StoreData {
  if (cachedStore) {
    return cachedStore;
  }
  try {
    if (!fs.existsSync(STORE_PATH)) {
      cachedStore = emptyStore();
      return cachedStore;
    }
    const raw = fs.readFileSync(STORE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Partial<StoreData>;
    cachedStore = {
      nextBusinessId: typeof parsed.nextBusinessId === 'number' ? parsed.nextBusinessId : 1,
      nextRecordId: typeof parsed.nextRecordId === 'number' ? parsed.nextRecordId : 100,
      users: Array.isArray(parsed.users) ? parsed.users : [],
      businesses: Array.isArray(parsed.businesses)
        ? parsed.businesses
        : Array.isArray((parsed as { workspaces?: BusinessWorkspace[] }).workspaces)
          ? (parsed as { workspaces: BusinessWorkspace[] }).workspaces
          : [],
    };
    // Safe in-memory migration: fill hardware defaults for older profiles.
    for (const ws of cachedStore.businesses) {
      if (ws?.profile && !ws.profile.hardware) {
        ws.profile.hardware = normalizeHardwareSettings(undefined);
      } else if (ws?.profile?.hardware) {
        ws.profile.hardware = normalizeHardwareSettings(ws.profile.hardware);
      }
    }
    return cachedStore;
  } catch {
    cachedStore = emptyStore();
    return cachedStore;
  }
}

export async function saveStore(store: StoreData): Promise<void> {
  cachedStore = store;
  writeQueue = writeQueue.then(async () => {
    await fs.promises.mkdir(DATA_DIR, { recursive: true });
    const tmpPath = `${STORE_PATH}.${process.pid}.${Date.now()}.tmp`;
    await fs.promises.writeFile(tmpPath, JSON.stringify(store, null, 2), 'utf8');
    await fs.promises.rename(tmpPath, STORE_PATH);
  });
  return writeQueue;
}

export function allocateId(store: StoreData): number {
  const id = store.nextRecordId;
  store.nextRecordId += 1;
  return id;
}
