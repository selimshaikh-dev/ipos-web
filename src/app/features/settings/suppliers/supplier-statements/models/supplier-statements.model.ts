import {
  SupplierLedgerDetails,
  SupplierLedgerEntry,
  SupplierLedgerPagedResult,
  SupplierLedgerSupplier
} from '../../supplier-ledger/models/supplier-ledger.model';

// Statements use the same posted financial snapshot as the supplier ledger.
export type SupplierStatementSupplier = SupplierLedgerSupplier;
export type SupplierStatementEntry = SupplierLedgerEntry;
export type SupplierStatementSupplierPage = SupplierLedgerPagedResult<SupplierStatementSupplier>;
export type SupplierStatementDetails = SupplierLedgerDetails;

export interface SupplierStatementFilters {
  currencyCode?: string;
  dateFrom?: string;
  dateTo?: string;
}

export interface SupplierStatementQuery extends SupplierStatementFilters {
  pageNumber: number;
  pageSize: number;
}