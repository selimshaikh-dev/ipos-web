import {
  ChangeDetectionStrategy,
  Component,
  input,
  output
} from '@angular/core';

import type { BranchDashboard } from '../../branch-dashboard';

export type BranchDashboardOperationsModel = Pick<
  BranchDashboard,
  | 'topProducts'
  | 'topProductRevenue'
  | 'visibleCriticalAlerts'
  | 'selectedStockFilter'
  | 'stockAlerts'
  | 'filteredStockAlerts'
  | 'demoData'
  | 'recentSales'
  | 'recentSalesTotal'
  | 'onlineCounters'
  | 'totalCounters'
  | 'counterMetrics'
  | 'posCounters'
  | 'counterSales'
  | 'totalWarehouses'
  | 'inventoryMetrics'
  | 'activeWarehouses'
  | 'warehouses'
  | 'warehouseStockUnits'
  | 'schedule'
  | 'businessDate'
  | 'quickActions'
  | 'getProductPerformance'
  | 'formatNumber'
  | 'formatCurrency'
  | 'getStockLevel'
  | 'getCounterPerformance'
  | 'calculateRatio'
>;

@Component({
  selector: 'app-branch-dashboard-operations',
  standalone: true,
  templateUrl: './branch-dashboard-operations.html',
  styleUrl: './branch-dashboard-operations.scss',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class BranchDashboardOperations {
  readonly model = input.required<BranchDashboardOperationsModel>();
  readonly stockFilterChange = output<'all' | 'critical'>();
}