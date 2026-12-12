import express from 'express';
import crypto from 'node:crypto';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { WebSocketServer, WebSocket } from 'ws';
import {
  CASHIER_NAME,
  createBlankFormattedStoreState,
  createDefaultLayoutConfig,
  createDefaultNavTabs,
  createDefaultSeedInvoice,
  createInitialStoreState,
  STORE_SCHEMA_VERSION,
} from './src/data/seed.ts';
import {
  appendSystemLog,
  applySaleRecordToState,
  applyStockAdjustmentToState,
  closeInvoiceTabSafely,
  deleteProductFromState,
  deleteSaleFromState,
  mergeOfflineInvoicesWithoutCollision,
  reopenSaleAsInvoiceState,
  resolveUniqueReceiptNumber,
  upsertProductInState,
} from './src/utils/posLogic.ts';
import {
  DEFAULT_PET_TYPES,
  PET_CATEGORIES,
  type AuthUser,
  type InvoiceDraft,
  type LayoutConfig,
  type MobileScanEvent,
  type Product,
  type Sale,
  type StockAdjustment,
  type StoreState,
} from './src/types/pos.ts';

dotenv.config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
function resolveDataDir(): string {
  const localDir = path.resolve(__dirname, '.data');
  try {
    if (!fs.existsSync(localDir)) {
      fs.mkdirSync(localDir, { recursive: true });
    }
    fs.accessSync(localDir, fs.constants.W_OK);
    return localDir;
  } catch {
    const tmpDir = '/tmp/tpmart-pos-data';
    if (!fs.existsSync(tmpDir)) {
      fs.mkdirSync(tmpDir, { recursive: true });
    }
    return tmpDir;
  }
}

const DATA_DIR = resolveDataDir();
const DB_FILE = path.join(DATA_DIR, 'store-db.json');
const SESSION_SECRET_FILE = path.join(DATA_DIR, '.session-secret');
const PORT = Number(process.env.PORT) || 3000;
const SINGLE_SESSION_ID = 'POS-MAIN';
const SESSION_COOKIE_NAME = 'tpmart_pos_session';
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;

// Salted scrypt digests (saltHex:derivedKeyHex) — zero plaintext passwords in code
const DEFAULT_USER_HASHES: Record<'tharushi' | 'nimali', { canonical: 'Tharushi' | 'Nimali'; hash: string }> = {
  tharushi: {
    canonical: 'Tharushi',
    hash:
      process.env.POS_AUTH_THARUSHI_HASH ||
      'be45c3315571c59da540af641a3c5f4f:96e8d4e9dfea0e45e10c9e447ff88deac9f569d4c8581730bf69ca9227f73239cb8e34e844508f85bd51d0bb4c713b403e011590b3c8ba40ff13ebf0d65d6188',
  },
  nimali: {
    canonical: 'Nimali',
    hash:
      process.env.POS_AUTH_NIMALI_HASH ||
      '08ca3e718987dfeaffdf68d6b12c7b80:6f44a9613c8e9ef7eae37174245708f151f3ae08ea78b82ab31511c871e6409bfdcffda6db734a8bce188580c0c85b0e760b9325677713b35a250065d52a9f3f',
  },
};

const FORMAT_PIN_HASH =
  process.env.POS_FORMAT_PIN_HASH ||
  '8fa6a17436287da6649f5144ce2573b2:37216ce4d6e237dc64a3dc8c7e19c997fbc005b731905de79fd350db59853ec92fa62c0cddb409765927eb8429348c6607899cc2e0d89c36cb5b113db338a599';

function verifyScryptSecret(input: string, storedDigest: string): boolean {
  const parts = storedDigest.split(':');
  if (parts.length !== 2) return false;
  const [saltHex, keyHex] = parts;
  if (!saltHex || !keyHex) return false;
  try {
    const expected = Buffer.from(keyHex, 'hex');
    const derived = crypto.scryptSync(input, saltHex, expected.length);
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

function resolveSessionSecret(): string {
  if (process.env.POS_SESSION_SECRET && process.env.POS_SESSION_SECRET.length >= 16) {
    return process.env.POS_SESSION_SECRET;
  }
  try {
    if (fs.existsSync(SESSION_SECRET_FILE)) {
      const existing = fs.readFileSync(SESSION_SECRET_FILE, 'utf8').trim();
      if (existing.length >= 32) return existing;
    }
    const generated = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(SESSION_SECRET_FILE, generated, { encoding: 'utf8', mode: 0o600 });
    return generated;
  } catch {
    return crypto.randomBytes(32).toString('hex');
  }
}

const SESSION_SECRET = resolveSessionSecret();

interface SessionTokenPayload {
  username: 'Tharushi' | 'Nimali';
  iat: number;
  exp: number;
}

function createSignedSessionToken(username: 'Tharushi' | 'Nimali'): string {
  const now = Date.now();
  const payload: SessionTokenPayload = {
    username,
    iat: now,
    exp: now + SESSION_TTL_MS,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

function verifySignedSessionToken(token: string | undefined): SessionTokenPayload | null {
  if (!token) return null;
  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0) return null;
  const encoded = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);
  if (!encoded || !sig) return null;

  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(encoded)
    .digest('base64url');
  try {
    const sigBuf = Buffer.from(sig, 'utf8');
    const expBuf = Buffer.from(expectedSig, 'utf8');
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return null;
    }
    const payload = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8'),
    ) as Partial<SessionTokenPayload>;
    if (
      (payload.username !== 'Tharushi' && payload.username !== 'Nimali') ||
      typeof payload.exp !== 'number' ||
      Date.now() > payload.exp
    ) {
      return null;
    }
    return payload as SessionTokenPayload;
  } catch {
    return null;
  }
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const eq = part.indexOf('=');
    if (eq <= 0) continue;
    const k = part.slice(0, eq).trim();
    const v = part.slice(eq + 1).trim();
    try {
      out[k] = decodeURIComponent(v);
    } catch {
      out[k] = v;
    }
  }
  return out;
}

function getAuthenticatedUserFromCookieHeader(
  cookieHeader: string | undefined,
): AuthUser | null {
  const cookies = parseCookies(cookieHeader);
  const token = cookies[SESSION_COOKIE_NAME];
  const payload = verifySignedSessionToken(token);
  if (!payload) return null;
  return { username: payload.username };
}

function buildSessionCookieString(
  req: express.Request,
  value: string,
  maxAgeSeconds: number,
): string {
  const isHttps =
    req.secure ||
    req.get('x-forwarded-proto')?.split(',')[0]?.trim().toLowerCase() === 'https';
  const base = `${SESSION_COOKIE_NAME}=${encodeURIComponent(
    value,
  )}; Path=/; Max-Age=${maxAgeSeconds}; HttpOnly`;
  return isHttps ? `${base}; SameSite=None; Secure; Partitioned` : `${base}; SameSite=Lax`;
}

function normalizeLayoutConfig(raw?: Partial<LayoutConfig>): LayoutConfig {
  const def = createDefaultLayoutConfig();
  const defaultTabs = createDefaultNavTabs();
  let navTabs = defaultTabs;
  if (Array.isArray(raw?.navTabs) && raw.navTabs.length > 0) {
    const byId = new Map(raw.navTabs.map((t) => [t.id, t]));
    const mergedTabs = raw.navTabs.filter((t) =>
      defaultTabs.some((dt) => dt.id === t.id),
    );
    for (const dt of defaultTabs) {
      if (!byId.has(dt.id)) {
        mergedTabs.push(dt);
      }
    }
    navTabs = mergedTabs.map((t) => {
      const dt = defaultTabs.find((d) => d.id === t.id)!;
      return {
        id: t.id,
        label: typeof t.label === 'string' && t.label.trim() ? t.label : dt.label,
        icon: typeof t.icon === 'string' && t.icon.trim() ? t.icon : dt.icon,
        color: typeof t.color === 'string' && t.color.trim() ? t.color : dt.color,
        visible: typeof t.visible === 'boolean' ? t.visible : dt.visible,
      };
    });
  }

  return {
    posBrandName:
      raw?.posBrandName?.trim() || def.posBrandName,
    receiptShopName:
      raw?.receiptShopName?.trim() || def.receiptShopName,
    customerWelcomeTitle:
      raw?.customerWelcomeTitle?.trim() || def.customerWelcomeTitle,
    customerWelcomeSubtitle:
      raw?.customerWelcomeSubtitle?.trim() || def.customerWelcomeSubtitle,
    searchPlaceholder:
      raw?.searchPlaceholder?.trim() || def.searchPlaceholder,
    categoriesTitle:
      raw?.categoriesTitle?.trim() || def.categoriesTitle,
    invoiceCashierLabel:
      raw?.invoiceCashierLabel?.trim() || def.invoiceCashierLabel,
    closeSaleButtonText:
      raw?.closeSaleButtonText?.trim() || def.closeSaleButtonText,
    lankaQrLabel:
      raw?.lankaQrLabel?.trim() || def.lankaQrLabel,
    accentColor:
      raw?.accentColor?.trim() || def.accentColor,
    navTabs,
  };
}

// Preserves all existing records smoothly across schema upgrades — NEVER discards previous data
function normalizeStoreState(raw: Partial<StoreState>): StoreState {
  const fallback = createInitialStoreState();
  const isLegacyV2OrLess =
    typeof raw.schemaVersion !== 'number' || raw.schemaVersion < STORE_SCHEMA_VERSION;

  const rawInvoices =
    Array.isArray(raw.invoices) && raw.invoices.length > 0
      ? raw.invoices.map((inv) => ({
          ...inv,
          label: isLegacyV2OrLess
            ? inv.label.replace(/^Invoice\s*#(\d+)/i, 'Invoice -$1')
            : inv.label,
        }))
      : [createDefaultSeedInvoice()];

  const activeInvoiceId =
    raw.activeInvoiceId && rawInvoices.some((inv) => inv.id === raw.activeInvoiceId)
      ? raw.activeInvoiceId
      : rawInvoices[0].id;

  const rawStoreName = raw.storeName?.trim() || '';
  const migratedStoreName =
    isLegacyV2OrLess && (!rawStoreName || rawStoreName === 'tpmart POS')
      ? 'Tharushi Pet Mart POS'
      : rawStoreName || fallback.storeName;

  const layoutCfg = normalizeLayoutConfig(raw.layoutConfig);
  if (migratedStoreName && migratedStoreName !== 'tpmart POS' && !raw.layoutConfig?.posBrandName) {
    layoutCfg.posBrandName = migratedStoreName;
  }

  return {
    schemaVersion: STORE_SCHEMA_VERSION,
    storeName: migratedStoreName,
    storeAddress: raw.storeAddress || fallback.storeAddress,
    storePhone: typeof raw.storePhone === 'string' ? raw.storePhone : fallback.storePhone,
    taxRate: 0,
    activeCashierName: raw.activeCashierName || CASHIER_NAME,
    categories:
      Array.isArray(raw.categories) && raw.categories.length > 0
        ? raw.categories
        : [...PET_CATEGORIES],
    petTypes:
      Array.isArray(raw.petTypes) && raw.petTypes.length > 0
        ? raw.petTypes
        : [...DEFAULT_PET_TYPES],
    layoutConfig: layoutCfg,
    systemLogs: Array.isArray(raw.systemLogs) ? raw.systemLogs.slice(0, 100) : [],
    products: Array.isArray(raw.products) ? raw.products : fallback.products,
    sales: Array.isArray(raw.sales) ? raw.sales : fallback.sales,
    stockAdjustments: Array.isArray(raw.stockAdjustments)
      ? raw.stockAdjustments
      : fallback.stockAdjustments,
    invoices: rawInvoices,
    activeInvoiceId,
  };
}

function readStoreDb(): StoreState {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (!fs.existsSync(DB_FILE)) {
      const initial = createInitialStoreState();
      fs.writeFileSync(DB_FILE, JSON.stringify(initial, null, 2), 'utf8');
      return initial;
    }
    const raw = fs.readFileSync(DB_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<StoreState>;
    const normalized = normalizeStoreState(parsed);
    if (parsed.schemaVersion !== STORE_SCHEMA_VERSION) {
      writeStoreDb(normalized);
    }
    return normalized;
  } catch (err) {
    console.error('Failed to read store DB, falling back to seed state:', err);
    return createInitialStoreState();
  }
}

function writeStoreDb(state: StoreState): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const tmpFile = `${DB_FILE}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(state, null, 2), 'utf8');
  fs.renameSync(tmpFile, DB_FILE);
}

interface SharedPosRoom {
  posClients: Set<WebSocket>;
  scannerClients: Set<WebSocket>;
  customerClients: Set<WebSocket>;
  seenScanIds: Set<string>;
  recentScans: MobileScanEvent[];
}

const mainRoom: SharedPosRoom = {
  posClients: new Set(),
  scannerClients: new Set(),
  customerClients: new Set(),
  seenScanIds: new Set(),
  recentScans: [],
};

function broadcastPresence(): void {
  const payload = JSON.stringify({
    type: 'session:presence',
    sessionId: SINGLE_SESSION_ID,
    posCount: mainRoom.posClients.size,
    scannerCount: mainRoom.scannerClients.size,
    customerCount: mainRoom.customerClients.size,
  });
  for (const client of [
    ...mainRoom.posClients,
    ...mainRoom.scannerClients,
    ...mainRoom.customerClients,
  ]) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(payload);
    }
  }
}

function broadcastStoreState(state: StoreState, originClientId?: string): void {
  const payload = JSON.stringify({
    type: 'store:state',
    state,
    originClientId,
  });
  for (const client of [...mainRoom.posClients, ...mainRoom.customerClients]) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(payload);
    }
  }
}

function broadcastSaleCompleted(sale: Sale): void {
  const payload = JSON.stringify({
    type: 'sale:completed',
    sale,
  });
  for (const client of mainRoom.customerClients) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(payload);
    }
  }
}

function broadcastSaleDismissed(): void {
  const payload = JSON.stringify({
    type: 'sale:dismissed',
    dismissedAt: new Date().toISOString(),
  });
  for (const client of mainRoom.customerClients) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(payload);
    }
  }
}

function dispatchScanToMainPos(
  scanId: string,
  rawCode: string,
): { accepted: boolean; event?: MobileScanEvent } {
  const code = rawCode.trim();
  if (!scanId || !code) {
    return { accepted: false };
  }
  if (mainRoom.seenScanIds.has(scanId)) {
    return { accepted: false };
  }
  mainRoom.seenScanIds.add(scanId);
  if (mainRoom.seenScanIds.size > 500) {
    const oldest = mainRoom.seenScanIds.values().next().value;
    if (oldest) mainRoom.seenScanIds.delete(oldest);
  }

  const event: MobileScanEvent = {
    scanId,
    sessionId: SINGLE_SESSION_ID,
    code,
    timestamp: new Date().toISOString(),
  };
  mainRoom.recentScans = [event, ...mainRoom.recentScans].slice(0, 20);

  const message = JSON.stringify({ type: 'scan:code', ...event });
  for (const posClient of mainRoom.posClients) {
    if (posClient.readyState === WebSocket.OPEN) {
      posClient.send(message);
    }
  }
  return { accepted: true, event };
}

type AuthenticatedRequest = express.Request & { authUser?: AuthUser };

function requireCsrfHeader(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction,
): void {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    next();
    return;
  }
  const requestedWith = req.get('x-requested-with');
  if (requestedWith === 'tpmart-pos' || requestedWith === 'XMLHttpRequest') {
    next();
    return;
  }
  res.status(403).json({ ok: false, error: 'CSRF check failed' });
}

function requireAuth(
  req: AuthenticatedRequest,
  res: express.Response,
  next: express.NextFunction,
): void {
  const user = getAuthenticatedUserFromCookieHeader(req.headers.cookie);
  if (!user) {
    res.status(401).json({ ok: false, error: 'Authentication required' });
    return;
  }
  req.authUser = user;
  next();
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '25mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, serverTime: new Date().toISOString() });
  });

  app.get('/api/auth/me', (req, res) => {
    const user = getAuthenticatedUserFromCookieHeader(req.headers.cookie);
    if (!user) {
      res.status(401).json({ ok: false, authenticated: false });
      return;
    }
    res.json({ ok: true, authenticated: true, user });
  });

  app.post('/api/auth/login', requireCsrfHeader, (req, res) => {
    const body = req.body as { username?: string; password?: string } | undefined;
    const rawUser = body?.username?.trim().toLowerCase() ?? '';
    const password = body?.password ?? '';

    const account =
      rawUser === 'tharushi' || rawUser === 'nimali'
        ? DEFAULT_USER_HASHES[rawUser]
        : null;

    if (!account || !verifyScryptSecret(password, account.hash)) {
      res.status(401).json({ ok: false, error: 'Invalid username or password' });
      return;
    }

    const token = createSignedSessionToken(account.canonical);
    res.setHeader('Set-Cookie', buildSessionCookieString(req, token, SESSION_TTL_MS / 1000));

    // Update active cashier in DB so customer screen & POS reflect logged-in cashier
    const current = readStoreDb();
    const updated: StoreState = {
      ...current,
      activeCashierName: account.canonical,
    };
    writeStoreDb(updated);
    broadcastStoreState(updated);

    res.json({ ok: true, user: { username: account.canonical } });
  });

  app.post('/api/auth/logout', requireCsrfHeader, (req, res) => {
    res.setHeader('Set-Cookie', buildSessionCookieString(req, '', 0));
    res.json({ ok: true });
  });

  // Protect ALL remaining /api/* routes with authentication & CSRF check
  app.use('/api', requireAuth, requireCsrfHeader);

  app.get('/api/store', (req: AuthenticatedRequest, res) => {
    const current = readStoreDb();
    if (req.authUser && current.activeCashierName !== req.authUser.username) {
      const synced = { ...current, activeCashierName: req.authUser.username };
      writeStoreDb(synced);
      res.json(synced);
      return;
    }
    res.json(current);
  });

  app.put('/api/invoices', (req: AuthenticatedRequest, res) => {
    const body = req.body as
      | { invoices?: InvoiceDraft[]; activeInvoiceId?: string; clientId?: string }
      | undefined;
    if (!body || !Array.isArray(body.invoices) || body.invoices.length === 0) {
      res.status(400).json({ ok: false, error: 'Invalid invoices payload' });
      return;
    }
    const current = readStoreDb();
    const activeInvoiceId =
      body.activeInvoiceId &&
      body.invoices.some((inv) => inv.id === body.activeInvoiceId)
        ? body.activeInvoiceId
        : body.invoices[0].id;
    const nextState: StoreState = {
      ...current,
      activeCashierName: req.authUser?.username || current.activeCashierName,
      invoices: body.invoices,
      activeInvoiceId,
    };
    writeStoreDb(nextState);
    broadcastStoreState(nextState, body.clientId);
    res.json({ ok: true, state: nextState });
  });

  app.post('/api/invoices/merge', (req: AuthenticatedRequest, res) => {
    const body = req.body as
      | { invoices?: InvoiceDraft[]; activeInvoiceId?: string; clientId?: string }
      | undefined;
    if (!body || !Array.isArray(body.invoices) || body.invoices.length === 0) {
      res.status(400).json({ ok: false, error: 'Invalid invoices payload' });
      return;
    }
    const current = readStoreDb();
    const merged = mergeOfflineInvoicesWithoutCollision(
      current.invoices,
      current.activeInvoiceId,
      body.invoices,
      body.activeInvoiceId ?? current.activeInvoiceId,
    );
    const nextState: StoreState = {
      ...current,
      activeCashierName: req.authUser?.username || current.activeCashierName,
      invoices: merged.invoices,
      activeInvoiceId: merged.activeInvoiceId,
    };
    writeStoreDb(nextState);
    broadcastStoreState(nextState, body.clientId);
    res.json({ ok: true, state: nextState });
  });

  app.post('/api/sales', (req: AuthenticatedRequest, res) => {
    const body = req.body as
      | (Sale & { closedInvoiceId?: string })
      | { sale?: Sale; closedInvoiceId?: string }
      | undefined;
    const sale =
      body && 'sale' in body && body.sale
        ? body.sale
        : (body as Sale | undefined);
    const closedInvoiceId =
      body && 'closedInvoiceId' in body ? body.closedInvoiceId : undefined;

    if (!sale || !sale.id || !Array.isArray(sale.items)) {
      res.status(400).json({ ok: false, error: 'Invalid sale payload' });
      return;
    }

    const currentDb = readStoreDb();
    const existingWithSameId = currentDb.sales.find((s) => s.id === sale.id);
    const resolvedSale = existingWithSameId ?? resolveUniqueReceiptNumber(currentDb.sales, {
      ...sale,
      cashierName: sale.cashierName || req.authUser?.username || CASHIER_NAME,
    });

    let nextState = applySaleRecordToState(currentDb, resolvedSale);
    if (closedInvoiceId) {
      const closed = closeInvoiceTabSafely(
        nextState.invoices,
        nextState.activeInvoiceId,
        closedInvoiceId,
      );
      nextState = {
        ...nextState,
        invoices: closed.nextTabs,
        activeInvoiceId: closed.nextActiveId,
      };
    }

    writeStoreDb(nextState);
    broadcastStoreState(nextState);
    broadcastSaleCompleted(resolvedSale);
    res.json({ ok: true, state: nextState, sale: resolvedSale });
  });

  app.post('/api/customer/dismiss-completed', (_req, res) => {
    broadcastSaleDismissed();
    res.json({ ok: true });
  });

  app.post('/api/sales/:id/reopen', (req, res) => {
    const saleId = req.params.id;
    if (!saleId) {
      res.status(400).json({ ok: false, error: 'Sale ID required' });
      return;
    }
    const { state: nextState, reopenedInvoice } = reopenSaleAsInvoiceState(
      readStoreDb(),
      saleId,
    );
    if (!reopenedInvoice) {
      res.status(404).json({ ok: false, error: 'Invoice not found' });
      return;
    }
    writeStoreDb(nextState);
    broadcastStoreState(nextState);
    res.json({ ok: true, state: nextState, reopenedInvoice });
  });

  app.delete('/api/sales/:id', (req: AuthenticatedRequest, res) => {
    const saleId = req.params.id;
    if (!saleId) {
      res.status(400).json({ ok: false, error: 'Sale ID required' });
      return;
    }
    const current = readStoreDb();
    const target = current.sales.find((s) => s.id === saleId);
    const afterDelete = deleteSaleFromState(current, saleId, true);
    const nextState: StoreState = {
      ...afterDelete,
      systemLogs: target
        ? appendSystemLog(afterDelete.systemLogs, {
            action: 'DELETE_SALE',
            details: `Deleted invoice ${target.receiptNumber}`,
            actor: req.authUser?.username || CASHIER_NAME,
          })
        : afterDelete.systemLogs,
    };
    writeStoreDb(nextState);
    broadcastStoreState(nextState);
    res.json({ ok: true, state: nextState });
  });

  app.post('/api/products', (req: AuthenticatedRequest, res) => {
    const product = req.body as Product | undefined;
    if (!product || !product.id || !product.name || !product.barcode) {
      res.status(400).json({ ok: false, error: 'Invalid product payload' });
      return;
    }
    const current = readStoreDb();
    const isEdit = current.products.some((p) => p.id === product.id);
    const updated = upsertProductInState(current, product);
    const nextState: StoreState = {
      ...updated,
      systemLogs: appendSystemLog(updated.systemLogs, {
        action: isEdit ? 'EDIT_PRODUCT' : 'ADD_PRODUCT',
        details: `${isEdit ? 'Updated' : 'Added'} product "${product.name}" (Rs. ${product.price}, stock ${product.stock})`,
        actor: req.authUser?.username || CASHIER_NAME,
      }),
    };
    writeStoreDb(nextState);
    broadcastStoreState(nextState);
    res.json({ ok: true, state: nextState });
  });

  app.delete('/api/products/:id', (req: AuthenticatedRequest, res) => {
    const productId = req.params.id;
    if (!productId) {
      res.status(400).json({ ok: false, error: 'Product ID required' });
      return;
    }
    const current = readStoreDb();
    const target = current.products.find((p) => p.id === productId);
    const updated = deleteProductFromState(current, productId);
    const nextState: StoreState = {
      ...updated,
      systemLogs: appendSystemLog(updated.systemLogs, {
        action: 'DELETE_PRODUCT',
        details: `Deleted product "${target?.name ?? productId}"`,
        actor: req.authUser?.username || CASHIER_NAME,
      }),
    };
    writeStoreDb(nextState);
    broadcastStoreState(nextState);
    res.json({ ok: true, state: nextState });
  });

  app.post('/api/stock-adjustments', (req: AuthenticatedRequest, res) => {
    const adj = req.body as StockAdjustment | undefined;
    if (!adj || !adj.id || !adj.productId) {
      res.status(400).json({ ok: false, error: 'Invalid stock adjustment payload' });
      return;
    }
    const current = readStoreDb();
    const updated = applyStockAdjustmentToState(current, adj);
    const nextState: StoreState = {
      ...updated,
      systemLogs: appendSystemLog(updated.systemLogs, {
        action: 'ADJUST_STOCK',
        details: `${adj.productName}: ${adj.previousStock} -> ${adj.newStock} (${adj.reason})`,
        actor: req.authUser?.username || CASHIER_NAME,
      }),
    };
    writeStoreDb(nextState);
    broadcastStoreState(nextState);
    res.json({ ok: true, state: nextState });
  });

  app.put('/api/maintain', (req: AuthenticatedRequest, res) => {
    const body = req.body as
      | {
          storeName?: string;
          storeAddress?: string;
          storePhone?: string;
          categories?: string[];
          petTypes?: string[];
          categoryRenames?: Record<string, string>;
          layoutConfig?: LayoutConfig;
          logNote?: string;
        }
      | undefined;
    if (!body) {
      res.status(400).json({ ok: false, error: 'Invalid maintain payload' });
      return;
    }

    const current = readStoreDb();
    const renames = body.categoryRenames ?? {};
    const remapCategory = (cat: string) => renames[cat] ?? cat;

    const nextCategories =
      Array.isArray(body.categories) && body.categories.length > 0
        ? body.categories
        : current.categories ?? [...PET_CATEGORIES];
    const nextPetTypes =
      Array.isArray(body.petTypes) && body.petTypes.length > 0
        ? body.petTypes
        : current.petTypes ?? [...DEFAULT_PET_TYPES];
    const nextLayout = body.layoutConfig
      ? normalizeLayoutConfig(body.layoutConfig)
      : current.layoutConfig ?? createDefaultLayoutConfig();

    const nextProducts =
      Object.keys(renames).length > 0
        ? current.products.map((p) => ({
            ...p,
            category: remapCategory(p.category),
          }))
        : current.products;

    const nextStoreName =
      body.storeName?.trim() || nextLayout.posBrandName || current.storeName;

    const nextState: StoreState = {
      ...current,
      storeName: nextStoreName,
      storeAddress:
        typeof body.storeAddress === 'string' ? body.storeAddress : current.storeAddress,
      storePhone:
        typeof body.storePhone === 'string' ? body.storePhone : current.storePhone,
      categories: nextCategories,
      petTypes: nextPetTypes,
      layoutConfig: {
        ...nextLayout,
        posBrandName: nextStoreName,
      },
      products: nextProducts,
      systemLogs: appendSystemLog(current.systemLogs, {
        action: 'MAINTAIN_EDIT',
        details: body.logNote || 'Updated POS layout, texts, categories, or pet types',
        actor: req.authUser?.username || CASHIER_NAME,
      }),
    };

    writeStoreDb(nextState);
    broadcastStoreState(nextState);
    res.json({ ok: true, state: nextState });
  });

  app.post('/api/admin/verify-pin', (req, res) => {
    const body = req.body as { pin?: string } | undefined;
    const pin = String(body?.pin ?? '').trim();
    if (!verifyScryptSecret(pin, FORMAT_PIN_HASH)) {
      res.status(403).json({ ok: false, error: 'Incorrect password' });
      return;
    }
    res.json({ ok: true });
  });

  app.post('/api/admin/format', (req: AuthenticatedRequest, res) => {
    const body = req.body as { pin?: string } | undefined;
    const pin = String(body?.pin ?? '').trim();
    if (!verifyScryptSecret(pin, FORMAT_PIN_HASH)) {
      res.status(403).json({ ok: false, error: 'Incorrect password' });
      return;
    }
    const current = readStoreDb();
    const blank = createBlankFormattedStoreState(current);
    const nextState: StoreState = {
      ...blank,
      activeCashierName: req.authUser?.username || current.activeCashierName,
      systemLogs: appendSystemLog(current.systemLogs, {
        action: 'FORMAT_MASTER_DB',
        details: 'Formatted Master POS Database (master backup exported)',
        actor: req.authUser?.username || CASHIER_NAME,
      }),
    };
    writeStoreDb(nextState);
    broadcastStoreState(nextState);
    res.json({ ok: true, state: nextState });
  });

  app.post('/api/admin/clear-sales', (req: AuthenticatedRequest, res) => {
    const body = req.body as { pin?: string } | undefined;
    const pin = String(body?.pin ?? '').trim();
    if (!verifyScryptSecret(pin, FORMAT_PIN_HASH)) {
      res.status(403).json({ ok: false, error: 'Incorrect password' });
      return;
    }
    const current = readStoreDb();
    const freshInv = createDefaultSeedInvoice();
    const nextState: StoreState = {
      ...current,
      sales: [],
      invoices: [freshInv],
      activeInvoiceId: freshInv.id,
      systemLogs: appendSystemLog(current.systemLogs, {
        action: 'CLEAR_SALES',
        details: `Cleared all ${current.sales.length} recorded sales (master backup exported)`,
        actor: req.authUser?.username || CASHIER_NAME,
      }),
    };
    writeStoreDb(nextState);
    broadcastStoreState(nextState);
    res.json({ ok: true, state: nextState });
  });

  app.post('/api/reset-demo', (req: AuthenticatedRequest, res) => {
    const initial = createInitialStoreState();
    const nextState: StoreState = {
      ...initial,
      activeCashierName: req.authUser?.username || CASHIER_NAME,
      systemLogs: appendSystemLog(readStoreDb().systemLogs, {
        action: 'RESET_DEMO',
        details: 'Reset POS store to default demo catalog',
        actor: req.authUser?.username || CASHIER_NAME,
      }),
    };
    writeStoreDb(nextState);
    broadcastStoreState(nextState);
    res.json({ ok: true, state: nextState });
  });

  app.post('/api/restore', (req: AuthenticatedRequest, res) => {
    const raw = req.body as Partial<StoreState> | undefined;
    if (!raw || !Array.isArray(raw.products) || !Array.isArray(raw.sales)) {
      res.status(400).json({ ok: false, error: 'Invalid restore backup payload' });
      return;
    }
    const normalized = normalizeStoreState({
      ...raw,
      schemaVersion: STORE_SCHEMA_VERSION,
      taxRate: 0,
    });
    const nextState: StoreState = {
      ...normalized,
      activeCashierName: req.authUser?.username || normalized.activeCashierName,
      systemLogs: appendSystemLog(normalized.systemLogs, {
        action: 'RESTORE_BACKUP',
        details: `Restored ${normalized.products.length} products and ${normalized.sales.length} invoices`,
        actor: req.authUser?.username || CASHIER_NAME,
      }),
    };
    writeStoreDb(nextState);
    broadcastStoreState(nextState);
    res.json({ ok: true, state: nextState });
  });

  app.get('/api/scanner/session', (_req, res) => {
    res.json({
      sessionId: SINGLE_SESSION_ID,
      posCount: mainRoom.posClients.size,
      scannerCount: mainRoom.scannerClients.size,
      recentScans: mainRoom.recentScans,
    });
  });

  app.post('/api/scanner/scan', (req, res) => {
    const body = req.body as { scanId?: string; code?: string } | undefined;
    const scanId = body?.scanId?.trim() || `scan-${Date.now()}`;
    const code = body?.code?.trim() || '';
    if (!code) {
      res.status(400).json({ ok: false, error: 'code is required' });
      return;
    }
    const result = dispatchScanToMainPos(scanId, code);
    res.json({ ok: true, ...result });
  });

  const distDir = path.resolve(__dirname, 'dist');
  const hasBuiltDist = fs.existsSync(path.join(distDir, 'index.html'));
  const isProd =
    process.env.NODE_ENV === 'production' ||
    (process.env.npm_lifecycle_event === 'start' && hasBuiltDist);

  const server = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (request, socket, head) => {
    const url = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`);
    if (url.pathname === '/ws') {
      const user = getAuthenticatedUserFromCookieHeader(request.headers.cookie);
      if (!user) {
        socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
        socket.destroy();
        return;
      }
      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit('connection', ws, request);
      });
      return;
    }
    if (url.pathname === '/__vite_hmr') {
      return;
    }
    socket.destroy();
  });

  if (isProd) {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: {
          server,
          path: '/__vite_hmr',
        },
        watch: null,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  wss.on('connection', (ws, request) => {
    const url = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`);
    const roleParam = url.searchParams.get('role');
    const role =
      roleParam === 'scanner'
        ? 'scanner'
        : roleParam === 'customer'
          ? 'customer'
          : 'pos';

    if (role === 'scanner') {
      mainRoom.scannerClients.add(ws);
    } else if (role === 'customer') {
      mainRoom.customerClients.add(ws);
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'store:state', state: readStoreDb() }));
      }
    } else {
      mainRoom.posClients.add(ws);
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'store:state', state: readStoreDb() }));
      }
    }

    broadcastPresence();

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as {
          type?: string;
          scanId?: string;
          code?: string;
        };
        if (msg.type === 'scan:code' && msg.code) {
          const scanId =
            msg.scanId || `scan-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
          const result = dispatchScanToMainPos(scanId, msg.code);
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(
              JSON.stringify({
                type: 'scan:ack',
                scanId,
                accepted: result.accepted,
                posCount: mainRoom.posClients.size,
              }),
            );
          }
        }
      } catch {
        // Ignore malformed socket frames
      }
    });

    ws.on('close', () => {
      mainRoom.posClients.delete(ws);
      mainRoom.scannerClients.delete(ws);
      mainRoom.customerClients.delete(ws);
      broadcastPresence();
    });
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Tharushi Pet Mart POS listening on http://localhost:${PORT}`);
  });
}

startServer();
