export type SupplierBalanceType = 'payable' | 'advance' | 'all';
export type SupplierPayablesSortBy = 'balance' | 'name' | 'lastactivity';
export type SupplierPayablesSortDirection = 'asc' | 'desc';

export interface SupplierOutstandingPayablesQuery {
  asOfDate?: string;
  currencyCode?: string;
  search: string;
  balanceType: SupplierBalanceType;
  sortBy: SupplierPayablesSortBy;
  sortDirection: SupplierPayablesSortDirection;
  pageNumber: number;
  pageSize: number;
}

export interface SupplierOutstandingPayable {
  supplierId: number;
  supplierCode: string;
  supplierName: string;
  isActive: boolean;
  totalDebit: number;
  totalCredit: number;
  balance: number;
  lastActivityDate: string;
}

export interface SupplierOutstandingPayablesData {
  currencyCode: string;
  availableCurrencies: string[];
  businessDate: string;
  asOfDate: string;
  totalPayable: number;
  payableSupplierCount: number;
  totalAdvance: number;
  advanceSupplierCount: number;
  items: SupplierOutstandingPayable[];
  pageNumber: number;
  pageSize: number;
  totalCount: number;
  totalPages: number;
}