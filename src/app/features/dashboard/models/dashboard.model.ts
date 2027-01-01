export type DashboardScope = 'company' | 'branch';

export interface DashboardStatusCount {
  readonly active: number;
  readonly inactive: number;
}

export interface DashboardReviewItem {
  readonly id: number;
  readonly reference: string;
  readonly title: string;
  readonly branchId: number | null;
  readonly branchName: string | null;
  readonly submittedAtUtc: string | null;
}

export interface DashboardReviewQueue {
  readonly totalCount: number;
  readonly canApprove: boolean;
  readonly canReject: boolean;
  readonly items: readonly DashboardReviewItem[];
}

export interface DashboardCompanyMetrics {
  readonly activeProducts: number | null;
  readonly activeSuppliers: number | null;
  readonly branches: DashboardStatusCount | null;
}

export interface DashboardBranchMetrics {
  readonly warehouses: DashboardStatusCount | null;
  readonly posCounters: DashboardStatusCount | null;
}

export interface DashboardSupplierApprovals {
  readonly notSubmitted: number;
  readonly pending: number;
  readonly approved: number;
  readonly rejected: number;
  readonly reviewQueue: DashboardReviewQueue | null;
}

export interface DashboardRequisitionSummary {
  readonly draft: number;
  readonly pendingApproval: number;
  readonly approved: number;
  readonly rejected: number;
  readonly cancelled: number;
  readonly reviewQueue: DashboardReviewQueue | null;
}

export interface DashboardRfqSummary {
  readonly draft: number;
  readonly issued: number;
  readonly closed: number;
  readonly cancelled: number;
}

export interface DashboardBranchOption {
  readonly id: number;
  readonly code: string;
  readonly name: string;
}

export interface DashboardAccessibleBranches {
  readonly totalCount: number;
  readonly items: readonly DashboardBranchOption[];
}

export interface DashboardOverview {
  readonly companyId: number;
  readonly branchId: number | null;
  readonly scope: DashboardScope;
  readonly generatedAtUtc: string;
  readonly roleNames: readonly string[];
  readonly companyMetrics: DashboardCompanyMetrics | null;
  readonly branchMetrics: DashboardBranchMetrics | null;
  readonly supplierApprovals: DashboardSupplierApprovals | null;
  readonly purchaseRequisitions: DashboardRequisitionSummary | null;
  readonly requestsForQuotation: DashboardRfqSummary | null;
  readonly accessibleBranches: DashboardAccessibleBranches | null;
}