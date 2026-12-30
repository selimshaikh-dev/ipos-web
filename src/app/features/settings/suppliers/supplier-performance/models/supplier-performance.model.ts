import { SupplierApprovalStatus } from '../../supplier-directory/models/supplier.model';

export type SupplierPerformanceStatus = 'all' | 'approved' | 'inactive' | 'other';
export type SupplierPerformanceSortBy = 'name' | 'invoiceamount' | 'purchasepacks' | 'lastactivity';
export type SupplierPerformanceSortDirection = 'asc' | 'desc';

export interface SupplierPerformanceQuery {
  dateFrom?: string;
  dateTo?: string;
  currencyCode?: string;
  search: string;
  supplierStatus: SupplierPerformanceStatus;
  sortBy: SupplierPerformanceSortBy;
  sortDirection: SupplierPerformanceSortDirection;
  pageNumber: number;
  pageSize: number;
}

export interface SupplierPerformanceItem {
  supplierId: number;
  supplierCode: string;
  supplierName: string;
  isActive: boolean;
  approvalStatus: SupplierApprovalStatus;
  eligiblePurchasePacks: number;
  preferredPurchasePacks: number;
  leadTimeConfiguredPacks: number;
  averageConfiguredLeadTimeDays: number | null;
  invoiceCount: number;
  invoiceAmount: number;
  returnCount: number;
  returnAmount: number;
  paymentCount: number;
  paymentAmount: number;
  lastActivityDate: string | null;
}

export interface SupplierPerformanceData {
  currencyCode: string;
  availableCurrencies: string[];
  businessDate: string;
  dateFrom: string;
  dateTo: string;
  totalSuppliers: number;
  approvedActiveSuppliers: number;
  suppliersWithActivity: number;
  eligiblePurchasePacks: number;
  invoiceCount: number;
  invoiceAmount: number;
  returnCount: number;
  returnAmount: number;
  paymentCount: number;
  paymentAmount: number;
  items: SupplierPerformanceItem[];
  pageNumber: number;
  pageSize: number;
  totalCount: number;
  totalPages: number;
}