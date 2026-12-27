import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  signal
} from '@angular/core';

import {
  BranchDashboardOperations,
  type BranchDashboardOperationsModel
} from './components/branch-dashboard-operations/branch-dashboard-operations';

import {
  WorkspaceContextService
} from '../../../../core/workspace/services/workspace-context.service';

// =============================================================
// iPOS | ENTERPRISE BRANCH OPERATIONS COMMAND CENTER
//
// Component Architecture:
// - Existing authorized workspace context
// - Independent read-only demonstration data source
// - Computed business intelligence indicators
// - Interactive analytics period selection
// - No database writes or operational side effects
// - Future branch-scoped API integration
// =============================================================


// =============================================================
// 01. DATA CONTRACTS
// =============================================================

type DashboardTone =
  | 'primary'
  | 'success'
  | 'warning'
  | 'danger'
  | 'purple'
  | 'cyan'
  | 'neutral';

type DashboardPeriod = 7 | 14 | 30;

type TrendDirection =
  | 'up'
  | 'down'
  | 'neutral';

interface DashboardKpi {

  readonly key: string;

  readonly label: string;

  readonly value: string;

  readonly icon: string;

  readonly tone: DashboardTone;

  readonly trend: string;

  readonly comparison: string;

  readonly direction: TrendDirection;

  readonly sparkline: readonly number[];
}

interface DashboardPeriodOption {

  readonly value: DashboardPeriod;

  readonly label: string;
}

interface SalesPoint {

  readonly date: string;

  readonly label: string;

  readonly amount: number;

  readonly transactions: number;
}

interface ChartPoint {

  readonly x: number;

  readonly y: number;

  readonly label: string;

  readonly date: string;

  readonly amount: number;
}

interface ChartGridLine {

  readonly value: number;

  readonly y: number;

  readonly label: string;
}

interface PaymentMethod {

  readonly name: string;

  readonly percent: number;

  readonly color: string;

  readonly icon: string;
}

interface PaymentSummary extends PaymentMethod {

  readonly amount: number;
}

interface TopProduct {

  readonly code: string;

  readonly name: string;

  readonly category: string;

  readonly quantity: number;

  readonly revenue: number;

  readonly unit: string;

  readonly icon: string;

  readonly tone: DashboardTone;
}

interface RecentSale {

  readonly invoice: string;

  readonly time: string;

  readonly customer: string;

  readonly items: number;

  readonly total: number;

  readonly payment: string;

  readonly counter: string;

  readonly status: 'Completed';
}

interface StockAlert {

  readonly code: string;

  readonly product: string;

  readonly category: string;

  readonly stock: number;

  readonly reorder: number;

  readonly unit: string;

  readonly status: 'Low Stock' | 'Critical';
}

interface PosCounter {

  readonly code: string;

  readonly name: string;

  readonly operator: string;

  readonly transactions: number;

  readonly sales: number;

  readonly status: 'Online' | 'Offline';
}

interface Warehouse {

  readonly code: string;

  readonly name: string;

  readonly location: string;

  readonly stockUnits: number;

  readonly status: 'Active' | 'Inactive';
}

interface ScheduleItem {

  readonly title: string;

  readonly time: string;

  readonly description: string;

  readonly icon: string;

  readonly tone: DashboardTone;
}

interface QuickAction {

  readonly label: string;

  readonly description: string;

  readonly icon: string;

  readonly tone: DashboardTone;
}

interface ManagementInsight {

  readonly key: string;

  readonly title: string;

  readonly description: string;

  readonly value: string;

  readonly icon: string;

  readonly tone: DashboardTone;
}

interface ReadinessMetric {

  readonly label: string;

  readonly value: string;

  readonly percentage: number;

  readonly icon: string;

  readonly tone: DashboardTone;
}

interface SummaryMetric {

  readonly label: string;

  readonly value: string;

  readonly icon: string;

  readonly tone: DashboardTone;
}

interface BranchDemoSnapshot {

  readonly todaySales: number;

  readonly previousDaySales: number;

  readonly todayTransactions: number;

  readonly previousDayTransactions: number;

  readonly actualCash: number;

  readonly expectedCash: number;

  readonly lowStockItems: number;

  readonly criticalStockItems: number;

  readonly pendingOrders: number;

  readonly staffOnDuty: number;

  readonly totalStaff: number;

  readonly totalProducts: number;

  readonly stockValue: number;

  readonly stockReceived: number;

  readonly stockIssued: number;
}


// =============================================================
// 02. READ-ONLY DASHBOARD DEMONSTRATION SOURCE
//
// All financial values, transactions, inventory figures,
// staff assignments and counter connectivity below are
// synthetic examples, not live operational records.
// =============================================================

const BRANCH_DEMO_SNAPSHOT: BranchDemoSnapshot = {

  todaySales: 125430,

  previousDaySales: 111493,

  todayTransactions: 428,

  previousDayTransactions: 395,

  actualCash: 68250,

  expectedCash: 65000,

  lowStockItems: 12,

  criticalStockItems: 3,

  pendingOrders: 18,

  staffOnDuty: 12,

  totalStaff: 28,

  totalProducts: 2846,

  stockValue: 842750,

  stockReceived: 126,

  stockIssued: 98
};


// =============================================================
// 03. DEMONSTRATION SALES HISTORY
// =============================================================

const DEMO_SALES_HISTORY = [

  45200,
  48650,
  42300,
  54800,
  56200,
  51900,
  63400,
  58200,
  67900,
  61200,
  69800,
  72500,
  68400,
  77900,
  81200,
  76400,
  85200,
  87900,
  79400,
  92100,
  98500,
  87300,
  102400,
  48200,
  52600,
  68450,
  65780,
  89400,
  111493,
  125430

] as const;


// =============================================================
// 04. PAYMENT METHOD DATA
// =============================================================

const DEMO_PAYMENT_METHODS: readonly PaymentMethod[] = [

  {
    name: 'Cash',
    percent: 45,
    color: '#2563eb',
    icon: 'payments'
  },

  {
    name: 'Card',
    percent: 28,
    color: '#12b76a',
    icon: 'credit_card'
  },

  {
    name: 'Mobile Banking',
    percent: 18,
    color: '#7f56d9',
    icon: 'smartphone'
  },

  {
    name: 'Credit',
    percent: 9,
    color: '#f79009',
    icon: 'account_balance_wallet'
  }

];


// =============================================================
// 05. TOP PRODUCT DATA
//
// Monthly sample performance, not today's sales.
// =============================================================

const DEMO_TOP_PRODUCTS: readonly TopProduct[] = [

  {
    code: 'PRD001',
    name: 'City Cream Biscuit',
    category: 'Biscuits & Snacks',
    quantity: 1240,
    revenue: 24800,
    unit: 'pcs',
    icon: 'cookie',
    tone: 'warning'
  },

  {
    code: 'PRD002',
    name: 'Fresh Milk 1 Ltr',
    category: 'Dairy Products',
    quantity: 980,
    revenue: 63700,
    unit: 'pcs',
    icon: 'local_drink',
    tone: 'primary'
  },

  {
    code: 'PRD003',
    name: 'Premium Sugar 1kg',
    category: 'Food & Grocery',
    quantity: 850,
    revenue: 53550,
    unit: 'pcs',
    icon: 'inventory_2',
    tone: 'purple'
  },

  {
    code: 'PRD004',
    name: 'Cooking Oil 5 Ltr',
    category: 'Cooking Essentials',
    quantity: 720,
    revenue: 86400,
    unit: 'pcs',
    icon: 'water_drop',
    tone: 'cyan'
  },

  {
    code: 'PRD005',
    name: 'Dettol Handwash',
    category: 'Personal Care',
    quantity: 250,
    revenue: 30000,
    unit: 'pcs',
    icon: 'soap',
    tone: 'success'
  }

];


// =============================================================
// 06. RECENT SALES DATA
// =============================================================

const DEMO_RECENT_SALES: readonly RecentSale[] = [

  {
    invoice: 'BR-001248',
    time: '04:36 PM',
    customer: 'Walk-in Customer',
    items: 3,
    total: 2450,
    payment: 'Cash',
    counter: 'POS001',
    status: 'Completed'
  },

  {
    invoice: 'BR-001247',
    time: '04:22 PM',
    customer: 'Demo Customer 01',
    items: 5,
    total: 12300,
    payment: 'Card',
    counter: 'POS002',
    status: 'Completed'
  },

  {
    invoice: 'BR-001246',
    time: '04:10 PM',
    customer: 'Walk-in Customer',
    items: 2,
    total: 1280,
    payment: 'Mobile Banking',
    counter: 'POS003',
    status: 'Completed'
  },

  {
    invoice: 'BR-001245',
    time: '03:57 PM',
    customer: 'Demo Customer 02',
    items: 7,
    total: 6950,
    payment: 'Cash',
    counter: 'POS004',
    status: 'Completed'
  },

  {
    invoice: 'BR-001244',
    time: '03:41 PM',
    customer: 'Walk-in Customer',
    items: 1,
    total: 950,
    payment: 'Cash',
    counter: 'POS001',
    status: 'Completed'
  }

];


// =============================================================
// 07. STOCK ALERT DATA
// =============================================================

const DEMO_STOCK_ALERTS: readonly StockAlert[] = [

  {
    code: 'STK001',
    product: 'Dettol Handwash',
    category: 'Personal Care',
    stock: 4,
    reorder: 30,
    unit: 'pcs',
    status: 'Critical'
  },

  {
    code: 'STK002',
    product: 'Fresh Milk 1 Ltr',
    category: 'Dairy Products',
    stock: 3,
    reorder: 25,
    unit: 'pcs',
    status: 'Critical'
  },

  {
    code: 'STK003',
    product: 'Lux Soap 100g',
    category: 'Personal Care',
    stock: 5,
    reorder: 40,
    unit: 'pcs',
    status: 'Critical'
  },

  {
    code: 'STK004',
    product: 'Coca Cola 500ml',
    category: 'Soft Drinks',
    stock: 8,
    reorder: 50,
    unit: 'pcs',
    status: 'Low Stock'
  },

  {
    code: 'STK005',
    product: 'Parachute Hair Oil 200ml',
    category: 'Personal Care',
    stock: 7,
    reorder: 40,
    unit: 'pcs',
    status: 'Low Stock'
  }

];


// =============================================================
// 08. POS COUNTER DATA
// =============================================================

const DEMO_POS_COUNTERS: readonly PosCounter[] = [

  {
    code: 'POS001',
    name: 'Main Billing Counter',
    operator: 'Cashier 01',
    transactions: 132,
    sales: 38650,
    status: 'Online'
  },

  {
    code: 'POS002',
    name: 'Express Counter',
    operator: 'Cashier 02',
    transactions: 108,
    sales: 31820,
    status: 'Online'
  },

  {
    code: 'POS003',
    name: 'Billing Counter 03',
    operator: 'Cashier 03',
    transactions: 102,
    sales: 29760,
    status: 'Online'
  },

  {
    code: 'POS004',
    name: 'Billing Counter 04',
    operator: 'Cashier 04',
    transactions: 86,
    sales: 25200,
    status: 'Online'
  },

  {
    code: 'POS005',
    name: 'Reserve Counter',
    operator: 'Not assigned',
    transactions: 0,
    sales: 0,
    status: 'Offline'
  }

];


// =============================================================
// 09. WAREHOUSE DATA
// =============================================================

const DEMO_WAREHOUSES: readonly Warehouse[] = [

  {
    code: 'WH001',
    name: 'Main Warehouse',
    location: 'Ground Floor',
    stockUnits: 1846,
    status: 'Active'
  },

  {
    code: 'WH002',
    name: 'Reserve Warehouse',
    location: 'First Floor',
    stockUnits: 1000,
    status: 'Active'
  }

];


// =============================================================
// 10. COMPONENT CONFIGURATION
// =============================================================

@Component({

  selector: 'app-branch-dashboard',

  standalone: true,

  imports: [BranchDashboardOperations],

  templateUrl: './branch-dashboard.html',

  styleUrl: './branch-dashboard.scss',

  changeDetection: ChangeDetectionStrategy.OnPush

})
export class BranchDashboard {

  // ===========================================================
  // 11. EXISTING WORKSPACE CONTEXT
  // ===========================================================

  readonly workspace = inject(WorkspaceContextService);


  // ===========================================================
  // 12. DASHBOARD IDENTITY AND CONFIGURATION
  // ===========================================================

  readonly dashboardTitle = 'Branch Dashboard';

  readonly dashboardEyebrow = 'BRANCH OPERATIONS';

  readonly dashboardSubtitle =
    'Financial performance, operational readiness and management insights.';

  readonly isDemoMode = true;

  readonly dataModeLabel = 'Demo Data';

  readonly dataModeDescription =
    'Illustrative business data only. No live transactions or device telemetry.';

  readonly currencyCode = 'BDT';

  readonly businessTimeZone = 'Asia/Dhaka';

  private readonly dashboardDate = new Date();

  private readonly numberFormatter =
    new Intl.NumberFormat('en-BD', {

      maximumFractionDigits: 0

    });

  private readonly decimalFormatter =
    new Intl.NumberFormat('en-BD', {

      minimumFractionDigits: 2,

      maximumFractionDigits: 2

    });

  readonly businessDate = new Intl.DateTimeFormat('en-GB', {

    weekday: 'long',

    day: 'numeric',

    month: 'long',

    year: 'numeric',

    timeZone: this.businessTimeZone

  }).format(this.dashboardDate);

  readonly greeting = this.getGreeting();


  // ===========================================================
  // 13. DASHBOARD STATE
  // ===========================================================

  readonly demoData = BRANCH_DEMO_SNAPSHOT;

  readonly selectedPeriod = signal<DashboardPeriod>(7);

  readonly periodOptions: readonly DashboardPeriodOption[] = [

    {
      value: 7,
      label: '7 Days'
    },

    {
      value: 14,
      label: '14 Days'
    },

    {
      value: 30,
      label: '30 Days'
    }

  ];

  readonly selectedStockFilter = signal<
    'all' | 'critical'
  >('all');


  // ===========================================================
  // 14. PRIMARY BUSINESS CALCULATIONS
  // ===========================================================

  readonly averageBasketValue =
    this.demoData.todayTransactions > 0

      ? this.demoData.todaySales /
        this.demoData.todayTransactions

      : 0;

  readonly previousBasketValue =
    this.demoData.previousDayTransactions > 0

      ? this.demoData.previousDaySales /
        this.demoData.previousDayTransactions

      : 0;

  readonly cashVariance =
    this.demoData.actualCash -
    this.demoData.expectedCash;

  readonly cashVariancePercentage =
    this.demoData.expectedCash > 0

      ? Math.abs(this.cashVariance) /
        this.demoData.expectedCash * 100

      : 0;

  readonly cashReconciliationStatus =
    this.cashVariance === 0

      ? 'Balanced'

      : 'Review Required';

  readonly salesGrowth =
    this.calculatePercentageChange(

      this.demoData.todaySales,

      this.demoData.previousDaySales

    );

  readonly transactionGrowth =
    this.calculatePercentageChange(

      this.demoData.todayTransactions,

      this.demoData.previousDayTransactions

    );

  readonly basketGrowth =
    this.calculatePercentageChange(

      this.averageBasketValue,

      this.previousBasketValue

    );


  // ===========================================================
  // 15. SAMPLE POS COUNTER PERFORMANCE
  // ===========================================================

  readonly posCounters = DEMO_POS_COUNTERS;

  readonly totalCounters = this.posCounters.length;

  readonly onlineCounters = this.posCounters.filter(

    counter => counter.status === 'Online'

  ).length;

  readonly offlineCounters =
    this.totalCounters - this.onlineCounters;

  readonly counterTransactions = this.posCounters.reduce(

    (total, counter) => total + counter.transactions,

    0

  );

  readonly counterSales = this.posCounters.reduce(

    (total, counter) => total + counter.sales,

    0

  );

  readonly averageSalesPerCounter =
    this.onlineCounters > 0

      ? this.counterSales / this.onlineCounters

      : 0;

  readonly counterAvailability =
    this.calculateRatio(

      this.onlineCounters,

      this.totalCounters

    );

  readonly maximumCounterSales = Math.max(

    1,

    ...this.posCounters.map(counter => counter.sales)

  );


  // ===========================================================
  // 16. WAREHOUSE PERFORMANCE
  // ===========================================================

  readonly warehouses = DEMO_WAREHOUSES;

  readonly totalWarehouses = this.warehouses.length;

  readonly activeWarehouses = this.warehouses.filter(

    warehouse => warehouse.status === 'Active'

  ).length;

  readonly warehouseAvailability =
    this.calculateRatio(

      this.activeWarehouses,

      this.totalWarehouses

    );

  readonly warehouseStockUnits =
    this.warehouses.reduce(

      (total, warehouse) => total + warehouse.stockUnits,

      0

    );

  readonly staffAvailability =
    this.calculateRatio(

      this.demoData.staffOnDuty,

      this.demoData.totalStaff

    );


  // ===========================================================
  // 17. EXECUTIVE KPI CARDS
  // ===========================================================

  readonly stats: readonly DashboardKpi[] = [

    {
      key: 'sales',

      label: "Today's Sales",

      value: this.formatCurrency(

        this.demoData.todaySales

      ),

      icon: 'monitoring',

      tone: 'success',

      trend: this.formatSignedPercentage(

        this.salesGrowth

      ),

      comparison: 'vs. previous day',

      direction: this.getDirection(

        this.salesGrowth

      ),

      sparkline: DEMO_SALES_HISTORY.slice(-7)
    },

    {
      key: 'transactions',

      label: 'Transactions',

      value: this.formatNumber(

        this.demoData.todayTransactions

      ),

      icon: 'receipt_long',

      tone: 'primary',

      trend: this.formatSignedPercentage(

        this.transactionGrowth

      ),

      comparison: 'vs. previous day',

      direction: this.getDirection(

        this.transactionGrowth

      ),

      sparkline: [

        182, 225, 270, 256, 320, 395, 428

      ]
    },

    {
      key: 'basket',

      label: 'Average Basket Value',

      value: this.formatCurrency(

        this.averageBasketValue

      ),

      icon: 'shopping_basket',

      tone: 'purple',

      trend: this.formatSignedPercentage(

        this.basketGrowth

      ),

      comparison: 'vs. previous day',

      direction: this.getDirection(

        this.basketGrowth

      ),

      sparkline: [

        265, 234, 254, 257, 279, 282, 293

      ]
    },

    {
      key: 'cash',

      label: 'Cash Variance',

      value: this.formatSignedCurrency(

        this.cashVariance

      ),

      icon: 'account_balance_wallet',

      tone: this.cashVariance === 0

        ? 'success'

        : 'warning',

      trend: this.cashReconciliationStatus,

      comparison: 'Cash reconciliation',

      direction: 'neutral',

      sparkline: []
    },

    {
      key: 'stock',

      label: 'Stock Alerts',

      value: this.formatNumber(

        this.demoData.lowStockItems

      ),

      icon: 'inventory_2',

      tone: 'danger',

      trend: `${this.demoData.criticalStockItems} Critical`,

      comparison: 'Requires attention',

      direction: 'neutral',

      sparkline: []
    },

    {
      key: 'counters',

      label: 'POS Counters',

      value: `${this.onlineCounters} / ${this.totalCounters}`,

      icon: 'point_of_sale',

      tone: 'cyan',

      trend: `${this.counterAvailability}% Online`,

      comparison: 'Sample availability',

      direction: 'neutral',

      sparkline: []
    }

  ];


  // ===========================================================
  // 18. SECONDARY OPERATING INDICATORS
  // ===========================================================

  readonly secondaryMetrics: readonly SummaryMetric[] = [

    {
      label: 'Cash in Drawer',

      value: this.formatCurrency(

        this.demoData.actualCash

      ),

      icon: 'payments',

      tone: 'success'
    },

    {
      label: 'Pending Orders',

      value: this.formatNumber(

        this.demoData.pendingOrders

      ),

      icon: 'pending_actions',

      tone: 'warning'
    },

    {
      label: 'Staff on Duty',

      value: `${this.demoData.staffOnDuty} / ${this.demoData.totalStaff}`,

      icon: 'groups',

      tone: 'primary'
    },

    {
      label: 'Active Warehouses',

      value: `${this.activeWarehouses} / ${this.totalWarehouses}`,

      icon: 'warehouse',

      tone: 'purple'
    }

  ];


  // ===========================================================
  // 19. SALES HISTORY AND PERIOD SELECTION
  // ===========================================================

  readonly salesHistory: readonly SalesPoint[] =
    this.createSalesHistory();

  readonly salesTrend = computed(

    () => this.salesHistory.slice(

      -this.selectedPeriod()

    )

  );

  readonly salesPeriodLabel = computed(

    () => `Last ${this.selectedPeriod()} Days`

  );

  readonly totalPeriodSales = computed(

    () => this.salesTrend().reduce(

      (total, point) => total + point.amount,

      0

    )

  );

  readonly averageDailySales = computed(

    () => {

      const points = this.salesTrend();

      return points.length > 0

        ? this.totalPeriodSales() / points.length

        : 0;

    }

  );

  readonly periodTransactions = computed(

    () => this.salesTrend().reduce(

      (total, point) => total + point.transactions,

      0

    )

  );

  readonly highestDailySales = computed(

    () => Math.max(

      0,

      ...this.salesTrend().map(

        point => point.amount

      )

    )

  );

  readonly periodSalesGrowth = computed(

    () => {

      const points = this.salesTrend();

      if (points.length < 2) {

        return 0;

      }

      return this.calculatePercentageChange(

        points[points.length - 1].amount,

        points[0].amount

      );

    }

  );


  // ===========================================================
  // 20. RESPONSIVE SALES CHART ENGINE
  //
  // Dependency-free SVG chart.
  // Chart geometry is derived from selected period data.
  // ===========================================================

  readonly chartWidth = 760;

  readonly chartHeight = 270;

  readonly chartLeft = 65;

  readonly chartRight = 733;

  readonly chartTop = 20;

  readonly chartBottom = 228;

  readonly chartMaximum = computed(

    () => {

      const maximum = Math.max(

        1,

        ...this.salesTrend().map(

          point => point.amount

        )

      );

      return Math.max(

        40000,

        Math.ceil(maximum / 40000) * 40000

      );

    }

  );

  readonly chartGridLines = computed<

    readonly ChartGridLine[]

  >(

    () => Array.from(

      { length: 5 },

      (_, index) => {

        const value =
          this.chartMaximum() *
          (1 - index / 4);

        return {

          value,

          y: this.getChartY(value),

          label: this.formatCompactNumber(value)

        };

      }

    )

  );

  readonly chartPoints = computed<

    readonly ChartPoint[]

  >(

    () => {

      const points = this.salesTrend();

      return points.map(

        (point, index) => ({

          x: this.chartLeft +

            (
              index /
              Math.max(1, points.length - 1)
            ) *

            (this.chartRight - this.chartLeft),

          y: this.getChartY(point.amount),

          amount: point.amount,

          label: point.label,

          date: point.date

        })

      );

    }

  );

  readonly chartAxisPoints = computed(

    () => {

      const points = this.chartPoints();

      if (points.length <= 7) {

        return points;

      }

      const step = Math.ceil(

        (points.length - 1) / 6

      );

      return points.filter(

        (_, index) =>

          index === 0 ||

          index === points.length - 1 ||

          (
            index % step === 0 &&
            points.length - 1 - index >= step / 2
          )

      );

    }

  );

  readonly salesChartLine = computed(

    () => this.createChartLine(

      this.chartPoints()

    )

  );

  readonly salesChartArea = computed(

    () => {

      const points = this.chartPoints();

      if (points.length === 0) {

        return '';

      }

      const first = points[0];

      const last = points[points.length - 1];

      return this.salesChartLine() +

        ` L ${last.x} ${this.chartBottom}` +

        ` L ${first.x} ${this.chartBottom} Z`;

    }

  );


  // ===========================================================
  // 21. PAYMENT ANALYTICS
  // ===========================================================

  readonly paymentMethods: readonly PaymentSummary[] =
    this.createPaymentSummary();

  readonly paymentDonutBackground =
    this.createPaymentDonut();

  readonly leadingPaymentMethod =
    [...this.paymentMethods].sort(

      (first, second) =>

        second.percent - first.percent

    )[0];

  readonly totalPaymentAmount =
    this.paymentMethods.reduce(

      (total, method) => total + method.amount,

      0

    );


  // ===========================================================
  // 22. TOP PRODUCT PERFORMANCE
  // ===========================================================

  readonly topProducts = [...DEMO_TOP_PRODUCTS].sort(

    (first, second) =>

      second.quantity - first.quantity

  );

  readonly maximumProductQuantity = Math.max(

    1,

    ...this.topProducts.map(

      product => product.quantity

    )

  );

  readonly topProductRevenue = this.topProducts.reduce(

    (total, product) => total + product.revenue,

    0

  );


  // ===========================================================
  // 23. RECENT TRANSACTIONS
  // ===========================================================

  readonly recentSales = DEMO_RECENT_SALES;

  readonly recentSalesTotal =
    this.recentSales.reduce(

      (total, sale) => total + sale.total,

      0

    );


  // ===========================================================
  // 24. INVENTORY EXCEPTION MANAGEMENT
  // ===========================================================

  readonly stockAlerts = DEMO_STOCK_ALERTS;

  readonly filteredStockAlerts = computed(

    () => {

      if (this.selectedStockFilter() === 'critical') {

        return this.stockAlerts.filter(

          item => item.status === 'Critical'

        );

      }

      return this.stockAlerts;

    }

  );

  readonly visibleCriticalAlerts =
    this.stockAlerts.filter(

      item => item.status === 'Critical'

    ).length;


  // ===========================================================
  // 25. CASH RECONCILIATION SUMMARY
  // ===========================================================

  readonly cashMetrics: readonly SummaryMetric[] = [

    {
      label: 'Expected Cash',

      value: this.formatCurrency(

        this.demoData.expectedCash

      ),

      icon: 'calculate',

      tone: 'primary'
    },

    {
      label: 'Actual Cash',

      value: this.formatCurrency(

        this.demoData.actualCash

      ),

      icon: 'payments',

      tone: 'success'
    },

    {
      label: 'Cash Variance',

      value: this.formatSignedCurrency(

        this.cashVariance

      ),

      icon: 'difference',

      tone: this.cashVariance === 0

        ? 'success'

        : 'warning'
    }

  ];


  // ===========================================================
  // 26. MANAGEMENT ATTENTION CENTER
  // ===========================================================

  readonly managementInsights: readonly ManagementInsight[] = [

    {
      key: 'stock-exception',

      title: 'Inventory Replenishment',

      description:
        `${this.demoData.criticalStockItems} critical items within sample stock alerts.`,

      value: `${this.demoData.lowStockItems} Items`,

      icon: 'inventory_2',

      tone: 'danger'
    },

    {
      key: 'cash-exception',

      title: 'Cash Reconciliation',

      description: this.cashVariance === 0

        ? 'Sample cash balance is reconciled.'

        : 'Review the difference between expected and actual cash.',

      value: this.formatSignedCurrency(

        this.cashVariance

      ),

      icon: 'account_balance_wallet',

      tone: this.cashVariance === 0

        ? 'success'

        : 'warning'
    },

    {
      key: 'counter-exception',

      title: 'Counter Availability',

      description: this.offlineCounters > 0

        ? 'Sample counters are awaiting activation.'

        : 'All sample counters are available.',

      value: `${this.offlineCounters} Offline`,

      icon: 'desktop_windows',

      tone: this.offlineCounters > 0

        ? 'warning'

        : 'success'
    },

    {
      key: 'order-exception',

      title: 'Pending Orders',

      description:
        'Sample orders awaiting further processing.',

      value: `${this.demoData.pendingOrders} Orders`,

      icon: 'pending_actions',

      tone: 'primary'
    }

  ];


  // ===========================================================
  // 27. OPERATIONAL READINESS
  // ===========================================================

  readonly readinessMetrics: readonly ReadinessMetric[] = [

    {
      label: 'POS Counter Availability',

      value: `${this.onlineCounters} of ${this.totalCounters}`,

      percentage: this.counterAvailability,

      icon: 'point_of_sale',

      tone: 'success'
    },

    {
      label: 'Warehouse Availability',

      value: `${this.activeWarehouses} of ${this.totalWarehouses}`,

      percentage: this.warehouseAvailability,

      icon: 'warehouse',

      tone: 'primary'
    },

    {
      label: 'Staff on Duty',

      value: `${this.demoData.staffOnDuty} of ${this.demoData.totalStaff}`,

      percentage: this.staffAvailability,

      icon: 'groups',

      tone: 'purple'
    }

  ];


  // ===========================================================
  // 28. INVENTORY SUMMARY
  // ===========================================================

  readonly inventoryMetrics: readonly SummaryMetric[] = [

    {
      label: 'Total Products',

      value: this.formatNumber(

        this.demoData.totalProducts

      ),

      icon: 'inventory_2',

      tone: 'primary'
    },

    {
      label: 'Total Stock Value',

      value: this.formatCurrency(

        this.demoData.stockValue

      ),

      icon: 'layers',

      tone: 'purple'
    },

    {
      label: 'Stock Received',

      value: `${this.formatNumber(

        this.demoData.stockReceived

      )} items`,

      icon: 'move_to_inbox',

      tone: 'success'
    },

    {
      label: 'Stock Issued',

      value: `${this.formatNumber(

        this.demoData.stockIssued

      )} items`,

      icon: 'outbox',

      tone: 'warning'
    }

  ];


  // ===========================================================
  // 29. COUNTER PERFORMANCE SUMMARY
  // ===========================================================

  readonly counterMetrics: readonly SummaryMetric[] = [

    {
      label: 'Online Counters',

      value: this.formatNumber(

        this.onlineCounters

      ),

      icon: 'desktop_windows',

      tone: 'success'
    },

    {
      label: 'Offline Counters',

      value: this.formatNumber(

        this.offlineCounters

      ),

      icon: 'desktop_access_disabled',

      tone: 'neutral'
    },

    {
      label: 'Transactions',

      value: this.formatNumber(

        this.counterTransactions

      ),

      icon: 'swap_horiz',

      tone: 'primary'
    },

    {
      label: 'Average Sales / Online Counter',

      value: this.formatCurrency(

        this.averageSalesPerCounter

      ),

      icon: 'monitoring',

      tone: 'purple'
    }

  ];


  // ===========================================================
  // 30. DAILY OPERATING SCHEDULE
  // ===========================================================

  readonly schedule: readonly ScheduleItem[] = [

    {
      title: 'Morning Shift',

      time: '08:00 AM – 04:00 PM',

      description: '12 Staff',

      icon: 'wb_sunny',

      tone: 'warning'
    },

    {
      title: 'Evening Shift',

      time: '04:00 PM – 12:00 AM',

      description: '10 Staff',

      icon: 'dark_mode',

      tone: 'purple'
    },

    {
      title: 'Stock Replenishment',

      time: '06:00 PM',

      description: 'Scheduled',

      icon: 'inventory',

      tone: 'primary'
    },

    {
      title: 'Daily Cash Review',

      time: '11:30 PM',

      description: 'Scheduled',

      icon: 'calculate',

      tone: 'success'
    }

  ];


  // ===========================================================
  // 31. PLANNED OPERATIONAL SHORTCUTS
  //
  // Display-only until authorized workflows are integrated.
  // ===========================================================

  readonly quickActions: readonly QuickAction[] = [

    {
      label: 'New Sale',

      description: 'Start a billing transaction',

      icon: 'point_of_sale',

      tone: 'primary'
    },

    {
      label: 'Stock In',

      description: 'Receive branch inventory',

      icon: 'move_to_inbox',

      tone: 'success'
    },

    {
      label: 'Stock Transfer',

      description: 'Transfer warehouse inventory',

      icon: 'swap_horiz',

      tone: 'purple'
    },

    {
      label: 'Cash Review',

      description: 'Review cash reconciliation',

      icon: 'account_balance_wallet',

      tone: 'warning'
    },

    {
      label: 'Reports',

      description: 'Review branch performance',

      icon: 'assessment',

      tone: 'cyan'
    },

    {
      label: 'POS Settings',

      description: 'Manage billing counters',

      icon: 'settings',

      tone: 'neutral'
    }

  ];


  // Read-only presentation model for inventory and branch operations.
  readonly operationsModel: BranchDashboardOperationsModel = {
    topProducts: this.topProducts,
    topProductRevenue: this.topProductRevenue,
    visibleCriticalAlerts: this.visibleCriticalAlerts,
    selectedStockFilter: this.selectedStockFilter,
    stockAlerts: this.stockAlerts,
    filteredStockAlerts: this.filteredStockAlerts,
    demoData: this.demoData,
    recentSales: this.recentSales,
    recentSalesTotal: this.recentSalesTotal,
    onlineCounters: this.onlineCounters,
    totalCounters: this.totalCounters,
    counterMetrics: this.counterMetrics,
    posCounters: this.posCounters,
    counterSales: this.counterSales,
    totalWarehouses: this.totalWarehouses,
    inventoryMetrics: this.inventoryMetrics,
    activeWarehouses: this.activeWarehouses,
    warehouses: this.warehouses,
    warehouseStockUnits: this.warehouseStockUnits,
    schedule: this.schedule,
    businessDate: this.businessDate,
    quickActions: this.quickActions,
    getProductPerformance: this.getProductPerformance.bind(this),
    formatNumber: this.formatNumber.bind(this),
    formatCurrency: this.formatCurrency.bind(this),
    getStockLevel: this.getStockLevel.bind(this),
    getCounterPerformance: this.getCounterPerformance.bind(this),
    calculateRatio: this.calculateRatio.bind(this),
  };


  // ===========================================================
  // 32. READ-ONLY INTERACTIVE DASHBOARD ACTIONS
  // ===========================================================

  selectPeriod(period: DashboardPeriod): void {

    if (

      period !== 7 &&

      period !== 14 &&

      period !== 30

    ) {

      return;

    }

    if (this.selectedPeriod() === period) {

      return;

    }

    this.selectedPeriod.set(period);
  }

  selectStockFilter(

    filter: 'all' | 'critical'

  ): void {

    if (filter !== 'all' && filter !== 'critical') {

      return;

    }

    this.selectedStockFilter.set(filter);
  }


  // ===========================================================
  // 33. NUMBER AND CURRENCY FORMATTING
  // ===========================================================

  formatNumber(value: number): string {

    return Number.isFinite(value)

      ? this.numberFormatter.format(value)

      : '—';

  }

  formatDecimal(value: number): string {

    return Number.isFinite(value)

      ? this.decimalFormatter.format(value)

      : '—';

  }

  formatCurrency(value: number): string {

    if (!Number.isFinite(value)) {

      return '—';

    }

    return '\u09F3 ' + this.formatNumber(value);

  }

  formatSignedCurrency(value: number): string {

    if (!Number.isFinite(value)) {

      return '—';

    }

    const prefix =

      value > 0

        ? '+'

        : value < 0

          ? '-'

          : '';

    return prefix +

      this.formatCurrency(Math.abs(value));

  }

  formatCompactNumber(value: number): string {

    if (!Number.isFinite(value)) {

      return '—';

    }

    if (value >= 1000000) {

      return `${+(value / 1000000).toFixed(1)}M`;

    }

    if (value >= 1000) {

      return `${+(value / 1000).toFixed(1)}K`;

    }

    return this.formatNumber(value);
  }

  formatSignedPercentage(value: number): string {

    if (!Number.isFinite(value)) {

      return 'N/A';

    }

    const prefix = value > 0 ? '+' : '';

    return `${prefix}${value.toFixed(1)}%`;

  }


  // ===========================================================
  // 34. BUSINESS CALCULATION HELPERS
  // ===========================================================

  calculatePercentageChange(

    current: number,

    previous: number

  ): number {

    if (

      !Number.isFinite(current) ||

      !Number.isFinite(previous) ||

      previous <= 0

    ) {

      return 0;

    }

    return (

      (current - previous) /

      previous

    ) * 100;

  }

  calculateRatio(

    numerator: number,

    denominator: number

  ): number {

    if (

      !Number.isFinite(numerator) ||

      !Number.isFinite(denominator) ||

      denominator <= 0

    ) {

      return 0;

    }

    return Math.min(

      100,

      Math.max(

        0,

        Math.round(

          numerator / denominator * 100

        )

      )

    );

  }

  getDirection(value: number): TrendDirection {

    if (value > 0) {

      return 'up';

    }

    if (value < 0) {

      return 'down';

    }

    return 'neutral';

  }

  getProductPerformance(

    quantity: number

  ): number {

    return this.calculateRatio(

      quantity,

      this.maximumProductQuantity

    );

  }

  getCounterPerformance(

    sales: number

  ): number {

    return this.calculateRatio(

      sales,

      this.maximumCounterSales

    );

  }

  getStockLevel(

    stock: number,

    reorder: number

  ): number {

    return this.calculateRatio(

      stock,

      reorder

    );

  }


  // ===========================================================
  // 35. KPI SPARKLINE GENERATOR
  // ===========================================================

  getSparklinePath(

    values: readonly number[]

  ): string {

    if (values.length < 2) {

      return '';

    }

    const width = 104;

    const height = 34;

    const padding = 3;

    const minimum = Math.min(...values);

    const maximum = Math.max(...values);

    const range = Math.max(

      1,

      maximum - minimum

    );

    const points = values.map(

      (value, index) => {

        const x = padding +

          (
            index / (values.length - 1)
          ) *

          (width - padding * 2);

        const y = height - padding -

          (
            (value - minimum) / range
          ) *

          (height - padding * 2);

        return {

          x,

          y

        };

      }

    );

    return this.createChartLine(points);
  }


  // ===========================================================
  // 36. SALES CHART COORDINATE HELPERS
  // ===========================================================

  getChartY(amount: number): number {

    const maximum = this.chartMaximum();

    const safeAmount = Math.min(

      maximum,

      Math.max(

        0,

        amount

      )

    );

    return this.chartBottom -

      (
        safeAmount / maximum
      ) *

      (this.chartBottom - this.chartTop);

  }

  private createChartLine(

    points: readonly {

      x: number;

      y: number;

    }[]

  ): string {

    if (points.length === 0) {

      return '';

    }

    let path =

      `M ${points[0].x} ${points[0].y}`;

    for (

      let index = 1;

      index < points.length;

      index++

    ) {

      const previous = points[index - 1];

      const current = points[index];

      const midpointX =

        (previous.x + current.x) / 2;

      path +=

        ` C ${midpointX} ${previous.y}` +

        ` ${midpointX} ${current.y}` +

        ` ${current.x} ${current.y}`;

    }

    return path;
  }


  // ===========================================================
  // 37. DATE-AWARE SALES DEMO HISTORY
  // ===========================================================

  private createSalesHistory():

    readonly SalesPoint[] {

    const dateParts =

      new Intl.DateTimeFormat('en-GB', {

        year: 'numeric',

        month: '2-digit',

        day: '2-digit',

        timeZone: this.businessTimeZone

      }).formatToParts(this.dashboardDate);

    const year = Number(

      dateParts.find(

        part => part.type === 'year'

      )?.value

    );

    const month = Number(

      dateParts.find(

        part => part.type === 'month'

      )?.value

    );

    const day = Number(

      dateParts.find(

        part => part.type === 'day'

      )?.value

    );

    const businessDay = Date.UTC(

      year,

      month - 1,

      day

    );

    const shortDateFormatter =

      new Intl.DateTimeFormat('en-GB', {

        day: 'numeric',

        month: 'short',

        timeZone: 'UTC'

      });

    const fullDateFormatter =

      new Intl.DateTimeFormat('en-GB', {

        day: 'numeric',

        month: 'long',

        year: 'numeric',

        timeZone: 'UTC'

      });

    return DEMO_SALES_HISTORY.map(

      (amount, index) => {

        const daysAgo =

          DEMO_SALES_HISTORY.length - 1 - index;

        const date = new Date(

          businessDay -

          daysAgo * 86400000

        );

        let transactions = Math.round(

          amount / 280

        );

        if (daysAgo === 0) {

          transactions =

            this.demoData.todayTransactions;

        } else if (daysAgo === 1) {

          transactions =

            this.demoData.previousDayTransactions;

        }

        return {

          date: fullDateFormatter.format(date),

          label: shortDateFormatter.format(date),

          amount,

          transactions

        };

      }

    );

  }


  // ===========================================================
  // 38. PAYMENT AMOUNT RECONCILIATION
  //
  // The final payment category receives any rounding
  // remainder, keeping the displayed sample total consistent.
  // ===========================================================

  private createPaymentSummary():

    readonly PaymentSummary[] {

    let allocatedAmount = 0;

    return DEMO_PAYMENT_METHODS.map(

      (method, index) => {

        const isLast =

          index === DEMO_PAYMENT_METHODS.length - 1;

        const amount = isLast

          ? this.demoData.todaySales -

            allocatedAmount

          : Math.round(

              this.demoData.todaySales *

              method.percent / 100

            );

        allocatedAmount += amount;

        return {

          ...method,

          amount

        };

      }

    );

  }


  // ===========================================================
  // 39. PAYMENT DONUT CHART GENERATOR
  // ===========================================================

  private createPaymentDonut(): string {

    let cumulativePercent = 0;

    const segments = this.paymentMethods.map(

      method => {

        const start = cumulativePercent;

        cumulativePercent += method.percent;

        return `${method.color} ${start}% ${cumulativePercent}%`;

      }

    );

    return `conic-gradient(${segments.join(', ')})`;

  }


  // ===========================================================
  // 40. BUSINESS GREETING
  // ===========================================================

  private getGreeting(): string {

    const hour = Number(

      new Intl.DateTimeFormat('en-GB', {

        hour: '2-digit',

        hourCycle: 'h23',

        timeZone: this.businessTimeZone

      }).format(this.dashboardDate)

    );

    if (hour >= 5 && hour < 12) {

      return 'Good morning';

    }

    if (hour >= 12 && hour < 17) {

      return 'Good afternoon';

    }

    if (hour >= 17 && hour < 21) {

      return 'Good evening';

    }

    return 'Good night';

  }

}