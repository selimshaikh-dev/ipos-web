import { ProcurementPage, ProcurementQuery, QuotationAllocationInput, QuotationTaxMode } from '../../quotation-comparisons/models/quotation-comparison.model';

export enum QuotationAwardStatus { PendingApproval = 1, Approved, Rejected, Cancelled }
export type QuotationAwardDecision = QuotationAwardStatus.Approved | QuotationAwardStatus.Rejected | QuotationAwardStatus.Cancelled;
export interface QuotationAwardQuery extends ProcurementQuery { status: QuotationAwardStatus | null; rfqId?: number; }
export interface QuotationAwardListItem {
  id: number; rfqId: number; branchId: number; branchName: string; rfqNumber: string; awardNumber: string;
  versionNumber: number; businessDate: string; status: QuotationAwardStatus; supplierCount: number;
  productLineCount: number; totalAmount: number; submittedByUserId: string; submittedAtUtc: string;
}
export type QuotationAwardPage = ProcurementPage<QuotationAwardListItem>;
export interface QuotationAwardLine {
  id: number; rfqLineId: number; quotationLineId: number; productName: string; sku: string;
  requestedUnit: string; baseUnit: string; quantity: number; baseQuantity: number; unitPrice: number;
  discountPercent: number; vatPercent: number; taxMode: QuotationTaxMode; grossAmount: number;
  discountAmount: number; netAmount: number; vatAmount: number; totalAmount: number;
}
export interface QuotationAwardSupplier {
  supplierId: number; supplierCode: string; supplierName: string; quotationId: number; quotationNumber: string;
  quotationVersionNumber: number; externalReference: string; validUntil: string; deliveryLeadDays: number;
  paymentTerms: string; partialOffer: boolean; grossAmount: number; discountAmount: number; netAmount: number;
  vatAmount: number; freightAmount: number; otherCharges: number; totalAmount: number; lines: QuotationAwardLine[];
}
export interface QuotationAwardHistory {
  editVersion: number; previousStatus: QuotationAwardStatus | null; status: QuotationAwardStatus;
  performedByUserId: string; performedByName: string; performedAtUtc: string; remarks: string;
}
export interface QuotationAward {
  document: QuotationAwardListItem; rowVersion: string; rfqRevision: number; justification: string;
  commercialTermsConfirmed: boolean; currencyCode: string; submittedByName: string;
  decidedByUserId: string | null; decidedByName: string | null; decidedAtUtc: string | null; decisionRemarks: string | null;
  grossAmount: number; discountAmount: number; netAmount: number; vatAmount: number; freightAmount: number;
  otherCharges: number; suppliers: QuotationAwardSupplier[]; history: QuotationAwardHistory[];
}
export interface QuotationAwardSubmitRequest {
  creationKey: string; rfqRevision: number; justification: string; commercialTermsConfirmed: boolean;
  allocations: QuotationAllocationInput[];
}
export interface QuotationAwardDecisionRequest { rowVersion: string; decision: QuotationAwardDecision; remarks: string; }