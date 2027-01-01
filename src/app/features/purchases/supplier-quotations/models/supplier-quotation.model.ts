export enum SupplierQuotationStatus { Draft = 1, Received = 2, Superseded = 3, Withdrawn = 4, Cancelled = 5 }
export enum SupplierQuotationTaxMode { Exclusive = 1, Inclusive = 2 }
export enum SupplierQuotationAction { Receive = 1, Cancel = 2, Withdraw = 3 }

export interface SupplierQuotationListItem {
  id: number; branchId: number; branchName: string; rfqId: number; rfqNumber: string;
  supplierId: number; supplierCode: string; supplierName: string; quotationNumber: string;
  versionNumber: number; externalReference: string; quotationDate: string; validUntil: string;
  status: SupplierQuotationStatus; currencyCode: string; totalAmount: number; lineCount: number;
  preparedByUserId: string; receivedOn: string | null;
}
export interface SupplierQuotationPage {
  items: SupplierQuotationListItem[]; pageNumber: number; pageSize: number; totalCount: number; totalPages: number;
}
export interface SupplierQuotationLine {
  rfqLineId: number; productName: string; sku: string; requestedUnit: string; baseUnit: string;
  requestedQuantity: number; conversionFactor: number; offeredQuantity: number; baseQuantity: number;
  unitPrice: number; discountPercent: number; vatPercent: number; taxMode: SupplierQuotationTaxMode;
  grossAmount: number; discountAmount: number; netAmount: number; vatAmount: number; totalAmount: number;
  notes: string | null;
}
export interface SupplierQuotationHistory {
  editVersion: number; previousStatus: SupplierQuotationStatus | null; status: SupplierQuotationStatus;
  performedByUserId: string; performedByName: string; performedAtUtc: string; remarks: string | null;
}
export interface SupplierQuotation {
  document: SupplierQuotationListItem; rowVersion: string; editVersion: number;
  deliveryLeadDays: number | null; paymentTerms: string | null; notes: string | null; freightAmount: number;
  otherCharges: number; grossAmount: number; discountAmount: number; netAmount: number; vatAmount: number;
  preparedAtUtc: string; preparedByName: string; receivedByUserId: string | null; receivedByName: string | null;
  receivedAtUtc: string | null; lines: SupplierQuotationLine[]; history: SupplierQuotationHistory[];
}
export interface SupplierQuotationRfq {
  id: number; branchId: number; branchName: string; rfqNumber: string; requisitionNumber: string;
  purpose: string; businessDate: string; quotationDeadline: string; lineCount: number;
}
export interface SupplierQuotationRfqLine {
  id: number; productName: string; sku: string; requestedUnit: string; baseUnit: string;
  requestedQuantity: number; conversionFactor: number;
}
export interface SupplierQuotationSupplier {
  id: number; code: string; name: string; eligible: boolean; draftId: number | null; receivedId: number | null;
}
export interface SupplierQuotationLookup {
  businessDate: string; items: SupplierQuotationRfq[]; selectedRfq: SupplierQuotationRfq | null;
  lines: SupplierQuotationRfqLine[]; suppliers: SupplierQuotationSupplier[];
  pageNumber: number; pageSize: number; totalCount: number; totalPages: number;
}
export interface SupplierQuotationBranch { id: number; code: string; name: string; }
export interface SupplierQuotationQuery {
  search: string; status: SupplierQuotationStatus | null; dateFrom: string; dateTo: string;
  pageNumber: number; pageSize: number;
}
export interface SupplierQuotationOffer {
  requestForQuotationLineId: number; offeredQuantity: number; unitPrice: number; discountPercent: number;
  vatPercent: number; taxMode: SupplierQuotationTaxMode; notes: string | null;
}
export interface SupplierQuotationDraft {
  quotationDate: string; validUntil: string; externalReference: string; deliveryLeadDays: number | null;
  paymentTerms: string | null; notes: string | null; freightAmount: number; otherCharges: number;
  offers: SupplierQuotationOffer[];
}
export interface CreateSupplierQuotationRequest {
  creationKey: string; requestForQuotationId: number; supplierId: number; draft: SupplierQuotationDraft;
}
export interface UpdateSupplierQuotationRequest { rowVersion: string; draft: SupplierQuotationDraft; }
export interface ReviseSupplierQuotationRequest extends UpdateSupplierQuotationRequest { creationKey: string; }
export interface ChangeSupplierQuotationStatusRequest {
  rowVersion: string; action: SupplierQuotationAction; receivedOn: string | null; remarks: string | null;
}