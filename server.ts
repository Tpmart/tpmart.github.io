import express from 'express';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { WebSocketServer, WebSocket } from 'ws';
import {
  createDefaultSeedInvoice,
  createInitialStoreState,
  STORE_SCHEMA_VERSION,
} from './src/data/seed.ts';
import {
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
import type {
  InvoiceDraft,
  MobileScanEvent,
  Product,
  Sale,
  StockAdjustment,
  StoreState,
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
const PORT = Number(process.env.PORT) || 3000;
const SINGLE_SESSION_ID = 'POS-MAIN';

function normalizeStoreState(raw: Partial<StoreState>): StoreState {
  const fallback = createInitialStoreState();
  if (raw.schemaVersion !== STORE_SCHEMA_VERSION) {
    return fallback;
  }

  const invoices =
    Array.isArray(raw.invoices) && raw.invoices.length > 0
      ? raw.invoices
      : [createDefaultSeedInvoice()];
  const activeInvoiceId =
    raw.activeInvoiceId && invoices.some((inv) => inv.id === raw.activeInvoiceId)
      ? raw.activeInvoiceId
      : invoices[0].id;

  return {
    schemaVersion: STORE_SCHEMA_VERSION,
    storeName: raw.storeName || fallback.storeName,
    storeAddress: raw.storeAddress || fallback.storeAddress,
    storePhone: typeof raw.storePhone === 'string' ? raw.storePhone : fallback.storePhone,
    taxRate: 0,
    products: Array.isArray(raw.products) ? raw.products : fallback.products,
    sales: Array.isArray(raw.sales) ? raw.sales : fallback.sales,
    stockAdjustments: Array.isArray(raw.stockAdjustments)
      ? raw.stockAdjustments
      : fallback.stockAdjustments,
    invoices,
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

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '25mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, serverTime: new Date().toISOString() });
  });

  app.get('/api/store', (_req, res) => {
    res.json(readStoreDb());
  });

  app.put('/api/invoices', (req, res) => {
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
      invoices: body.invoices,
      activeInvoiceId,
    };
    writeStoreDb(nextState);
    broadcastStoreState(nextState, body.clientId);
    res.json({ ok: true, state: nextState });
  });

  app.post('/api/invoices/merge', (req, res) => {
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
      invoices: merged.invoices,
      activeInvoiceId: merged.activeInvoiceId,
    };
    writeStoreDb(nextState);
    broadcastStoreState(nextState, body.clientId);
    res.json({ ok: true, state: nextState });
  });

  app.post('/api/sales', (req, res) => {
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
    const resolvedSale = existingWithSameId ?? resolveUniqueReceiptNumber(currentDb.sales, sale);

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

  app.delete('/api/sales/:id', (req, res) => {
    const saleId = req.params.id;
    if (!saleId) {
      res.status(400).json({ ok: false, error: 'Sale ID required' });
      return;
    }
    const nextState = deleteSaleFromState(readStoreDb(), saleId, true);
    writeStoreDb(nextState);
    broadcastStoreState(nextState);
    res.json({ ok: true, state: nextState });
  });

  app.post('/api/products', (req, res) => {
    const product = req.body as Product | undefined;
    if (!product || !product.id || !product.name || !product.barcode) {
      res.status(400).json({ ok: false, error: 'Invalid product payload' });
      return;
    }
    const nextState = upsertProductInState(readStoreDb(), product);
    writeStoreDb(nextState);
    broadcastStoreState(nextState);
    res.json({ ok: true, state: nextState });
  });

  app.delete('/api/products/:id', (req, res) => {
    const productId = req.params.id;
    if (!productId) {
      res.status(400).json({ ok: false, error: 'Product ID required' });
      return;
    }
    const nextState = deleteProductFromState(readStoreDb(), productId);
    writeStoreDb(nextState);
    broadcastStoreState(nextState);
    res.json({ ok: true, state: nextState });
  });

  app.post('/api/stock-adjustments', (req, res) => {
    const adj = req.body as StockAdjustment | undefined;
    if (!adj || !adj.id || !adj.productId) {
      res.status(400).json({ ok: false, error: 'Invalid stock adjustment payload' });
      return;
    }
    const nextState = applyStockAdjustmentToState(readStoreDb(), adj);
    writeStoreDb(nextState);
    broadcastStoreState(nextState);
    res.json({ ok: true, state: nextState });
  });

  app.post('/api/reset-demo', (_req, res) => {
    const initial = createInitialStoreState();
    writeStoreDb(initial);
    broadcastStoreState(initial);
    res.json({ ok: true, state: initial });
  });

  app.post('/api/restore', (req, res) => {
    const raw = req.body as Partial<StoreState> | undefined;
    if (
      !raw ||
      !Array.isArray(raw.products) ||
      raw.products.length === 0 ||
      !Array.isArray(raw.sales)
    ) {
      res.status(400).json({ ok: false, error: 'Invalid restore backup payload' });
      return;
    }
    const normalized = normalizeStoreState({
      ...raw,
      schemaVersion: STORE_SCHEMA_VERSION,
      taxRate: 0,
    });
    writeStoreDb(normalized);
    broadcastStoreState(normalized);
    res.json({ ok: true, state: normalized });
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
    console.log(`tpmart POS listening on http://localhost:${PORT}`);
  });
}

startServer();
