export enum RfqComparisonStatus { Draft = 1, Issued, Closed, Cancelled }
export enum QuotationResponseState { NoReceivedOffer = 1, Received, Expired, SupplierIneligible }
export enum QuotationTaxMode { Exclusive = 1, Inclusive }

export interface ProcurementBranch { id: number; code: string; name: string; }
export interface ProcurementPage<T> {
  items: T[]; pageNumber: number; pageSize: number; totalCount: number; totalPages: number;
}
export interface ProcurementQuery { search: string; pageNumber: number; pageSize: number; }
export interface QuotationComparisonListItem {
  rfqId: number; branchId: number; branchName: string; rfqNumber: string; requisitionNumber: string;
  purpose: string; quotationDeadline: string; requiredDate: string; rfqStatus: RfqComparisonStatus;
  productCount: number; invitedSupplierCount: number; receivedOfferCount: number; eligibleOfferCount: number;
}
export interface QuotationComparisonPage extends ProcurementPage<QuotationComparisonListItem> { businessDate: string; }
export interface QuotationComparisonRfq {
  id: number; branchId: number; branchName: string; rfqNumber: string; requisitionNumber: string;
  purpose: string; rfqDate: string; quotationDeadline: string; requiredDate: string;
  status: RfqComparisonStatus; revision: number;
}
export interface QuotationComparisonOffer {
  id: number; quotationNumber: string; versionNumber: number; rowVersion: string; externalReference: string;
  quotationDate: string; validUntil: string; receivedOn: string | null; deliveryLeadDays: number | null;
  paymentTerms: string | null; currencyCode: string; grossAmount: number; discountAmount: number;
  netAmount: number; vatAmount: number; freightAmount: number; otherCharges: number; totalAmount: number;
  offeredLineCount: number; coversAllRequestedLines: boolean;
}
export interface QuotationComparisonSupplier {
  supplierId: number; supplierCode: string; supplierName: string; state: QuotationResponseState;
  hasDraft: boolean; offer: QuotationComparisonOffer | null;
}
export interface QuotationComparisonLineOffer {
  quotationId: number; quotationLineId: number; supplierId: number; offeredQuantity: number; unitPrice: number;
  discountPercent: number; vatPercent: number; taxMode: QuotationTaxMode; netAmount: number; vatAmount: number;
  totalAmount: number; effectiveUnitPriceIncludingVat: number; coversRequestedQuantity: boolean;
  isLowestEligibleUnitPrice: boolean;
}
export interface QuotationComparisonProduct {
  rfqLineId: number; productName: string; sku: string; requestedUnit: string; baseUnit: string;
  requestedQuantity: number; conversionFactor: number; eligibleOfferedQuantity: number;
  offers: QuotationComparisonLineOffer[];
}
export interface QuotationComparison {
  businessDate: string; rfq: QuotationComparisonRfq; suppliers: QuotationComparisonSupplier[];
  products: QuotationComparisonProduct[];
}
// ASP.NET Core serializes byte[] as a Base64 string.
export interface QuotationAllocationInput { quotationId: number; quotationLineId: number; rowVersion: string; quantity: number; }
export interface QuotationAllocationPreviewRequest { rfqRevision: number; allocations: QuotationAllocationInput[]; }
export interface QuotationAllocationLine {
  rfqLineId: number; quotationLineId: number; quotationId: number; supplierId: number; quantity: number;
  baseQuantity: number; grossAmount: number; discountAmount: number; netAmount: number; vatAmount: number; totalAmount: number;
}
export interface QuotationAllocationCoverage { rfqLineId: number; requestedQuantity: number; allocatedQuantity: number; remainingQuantity: number; }
export interface QuotationAllocationSupplier {
  supplierId: number; quotationId: number; supplierName: string; netAmount: number; vatAmount: number;
  freightAmount: number; otherCharges: number; totalAmount: number; partialOffer: boolean; hasPendingRevision: boolean;
}
export interface QuotationAllocationPreview {
  rfqId: number; rfqRevision: number; businessDate: string; lines: QuotationAllocationLine[];
  coverage: QuotationAllocationCoverage[]; suppliers: QuotationAllocationSupplier[]; grossAmount: number;
  discountAmount: number; netAmount: number; vatAmount: number; freightAmount: number; otherCharges: number;
  totalAmount: number; fullCoverage: boolean; singleSupplier: boolean; singleEligibleSupplier: boolean;
  requiresCommercialConfirmation: boolean;
}