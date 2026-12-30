import { SupplierApprovalStatus } from '../../supplier-directory/models/supplier.model';

export enum SupplierLedgerEntryType {
  OpeningBalance = 1,
  PurchaseInvoice = 2,
  SupplierPayment = 3,
  PurchaseReturn = 4,
  Reversal = 5
}

export enum SupplierLedgerOpeningBalanceStatus {
  PendingApproval = 1,
  Posted = 2,
  Rejected = 3
}

export interface SupplierLedgerSupplier {
  id: number;
  code: string;
  name: string;
  isActive: boolean;
  approvalStatus: SupplierApprovalStatus;
}

export interface SupplierLedgerPagedResult<T> {
  items: T[];
  pageNumber: number;
  pageSize: number;
  totalCount: number;
  totalPages: number;
}

export interface SupplierLedgerEntry {
  id: number;
  businessDate: string;
  entryType: SupplierLedgerEntryType;
  sourceDocumentId: number;
  referenceNumber: string;
  description: string | null;
  branchId: number | null;
  branchName: string | null;
  debitAmount: number;
  creditAmount: number;
  runningBalance: number;
  reversesEntryId: number | null;
  createdAtUtc: string;
}

export interface SupplierLedgerDetails extends SupplierLedgerPagedResult<SupplierLedgerEntry> {
  supplier: SupplierLedgerSupplier;
  branchId: number | null;
  branchName: string | null;
  currencyCode: string;
  availableCurrencies: string[];
  businessDate: string;
  dateFrom: string;
  dateTo: string;
  openingBalance: number;
  totalDebit: number;
  totalCredit: number;
  closingBalance: number;
}

export interface SupplierLedgerOpeningBalance {
  id: number;
  companyId: number;
  supplierId: number;
  supplierCode: string;
  supplierName: string;
  currencyCode: string;
  businessDate: string;
  referenceNumber: string;
  description: string;
  debitAmount: number;
  creditAmount: number;
  status: SupplierLedgerOpeningBalanceStatus;
  submittedByUserId: string;
  submittedByName: string | null;
  submittedAtUtc: string;
  reviewedByUserId: string | null;
  reviewedByName: string | null;
  reviewedAtUtc: string | null;
  reviewRemarks: string | null;
  ledgerEntryId: number | null;
  rowVersion: string;
}

export interface SubmitSupplierLedgerOpeningBalanceRequest {
  supplierId: number;
  submissionKey: string;
  currencyCode: string;
  businessDate: string;
  referenceNumber: string;
  description: string;
  debitAmount: number;
  creditAmount: number;
}

export interface ReviewSupplierLedgerOpeningBalanceRequest {
  decision: SupplierLedgerOpeningBalanceStatus.Posted | SupplierLedgerOpeningBalanceStatus.Rejected;
  remarks: string | null;
  rowVersion: string;
}

export interface SupplierLedgerQuery {
  currencyCode?: string;
  dateFrom?: string;
  dateTo?: string;
  pageNumber: number;
  pageSize: number;
}
