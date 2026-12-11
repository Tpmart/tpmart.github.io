export type PetCategory =
  | 'CAT FOOD'
  | 'DOG FOOD'
  | 'PUPPY FOOD'
  | 'PET FOOD'
  | 'PET CARE'
  | 'PET SUPPLEMENT'
  | 'VETERINARY PRODUCT';

export const PET_CATEGORIES: PetCategory[] = [
  'CAT FOOD',
  'DOG FOOD',
  'PUPPY FOOD',
  'PET FOOD',
  'PET CARE',
  'PET SUPPLEMENT',
  'VETERINARY PRODUCT',
];

export type PaymentMethod = 'cash' | 'online';

export interface Product {
  id: string;
  sku: string;
  barcode: string;
  name: string;
  category: PetCategory;
  petType: 'Dog' | 'Cat' | 'All Pets';
  price: number;
  stock: number;
  reorderLevel: number;
  unit: string;
  isCustomQuantity?: boolean;
  customUnitKg?: number;
  imageUrl?: string;
  updatedAt: string;
}

export interface CartItem {
  productId: string;
  barcode: string;
  name: string;
  unitPrice: number;
  quantity: number;
  category: PetCategory;
  isCustomQuantity?: boolean;
  customUnitKg?: number;
}

export interface InvoiceDraft {
  id: string;
  label: string;
  items: CartItem[];
  paymentMethod: PaymentMethod;
  cashTenderedInput: string;
  createdAt: string;
}

export interface SaleItem {
  productId: string;
  barcode: string;
  name: string;
  category: PetCategory;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
  isCustomQuantity?: boolean;
  customUnitKg?: number;
}

export interface Sale {
  id: string;
  receiptNumber: string;
  createdAt: string;
  cashierName: string;
  items: SaleItem[];
  subtotal: number;
  taxRate: number;
  taxAmount: number;
  total: number;
  paymentMethod: PaymentMethod;
  amountTendered: number;
  changeDue: number;
}

export interface StockAdjustment {
  id: string;
  productId: string;
  productName: string;
  delta: number;
  previousStock: number;
  newStock: number;
  reason: string;
  createdAt: string;
}

export interface StoreState {
  schemaVersion: number;
  storeName: string;
  storeAddress: string;
  storePhone: string;
  taxRate: number;
  products: Product[];
  sales: Sale[];
  stockAdjustments: StockAdjustment[];
  invoices: InvoiceDraft[];
  activeInvoiceId: string;
}

export type AnalyticsRange = 'today' | '7d' | '30d' | 'all';

export interface DailyRevenuePoint {
  dateKey: string;
  label: string;
  revenue: number;
  transactions: number;
}

export interface CategorySalesMetric {
  category: PetCategory;
  revenue: number;
  units: number;
  sharePercent: number;
}

export interface TopProductMetric {
  productId: string;
  name: string;
  category: PetCategory;
  unitsSold: number;
  revenue: number;
}

export interface AnalyticsSummary {
  totalRevenue: number;
  transactionCount: number;
  averageBasket: number;
  unitsSold: number;
  dailyTrend: DailyRevenuePoint[];
  categoryBreakdown: CategorySalesMetric[];
  paymentBreakdown: Record<PaymentMethod, number>;
  topProducts: TopProductMetric[];
}

export interface PeriodSnapshot {
  revenue: number;
  transactionCount: number;
  averageBasket: number;
  unitsSold: number;
}

export interface CategoryComparisonMetric {
  category: PetCategory;
  todayRevenue: number;
  lastWeekDailyAvgRevenue: number;
  deltaPct: number | null;
}

export interface TodayVsLastWeekReport {
  todayDateKey: string;
  sameDayLastWeekDateKey: string;
  today: PeriodSnapshot;
  lastWeekDailyAvg: PeriodSnapshot;
  lastWeekTotal: PeriodSnapshot;
  sameDayLastWeek: PeriodSnapshot;
  revenueVsAvgPct: number | null;
  transactionsVsAvgPct: number | null;
  basketVsAvgPct: number | null;
  categoryComparison: CategoryComparisonMetric[];
}

export interface MobileScanEvent {
  scanId: string;
  sessionId: string;
  code: string;
  timestamp: string;
}
