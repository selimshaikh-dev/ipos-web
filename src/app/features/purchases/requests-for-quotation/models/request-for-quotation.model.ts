export enum RequestForQuotationStatus {
  Draft = 1,
  Issued = 2,
  Closed = 3,
  Cancelled = 4
}

export enum RequestForQuotationAction {
  Issue = 1,
  ExtendDeadline = 2,
  Close = 3,
  Cancel = 4
}

export enum RequestForQuotationLookupKind {
  Requisitions = 1,
  Suppliers = 2
}

export interface RequestForQuotationListItem {
  id: number;
  companyId: number;
  branchId: number;
  branchName?: string | null;
  warehouseId: number;
  warehouseName: string;
  purchaseRequisitionId: number;
  requisitionNumber: string;
  purpose: string;
  rfqNumber: string;
  businessDate: string;
  quotationDeadline: string;
  requiredDate: string;
  status: RequestForQuotationStatus;
  lineCount: number;
  supplierCount: number;
  preparedByUserId: string;
  preparedByName: string | null;
  preparedAtUtc: string;
  revision: number;
}

export interface RequestForQuotationLine {
  purchaseRequisitionLineId: number;
  productVariantId: number;
  productName: string;
  sku: string;
  baseUnitOfMeasureId: number;
  baseUnitName: string;
  requestedUnitOfMeasureId: number;
  requestedUnitName: string;
  conversionFactor: number;
  requestedQuantity: number;
  baseQuantity: number;
  notes: string | null;
}

export interface RequestForQuotationSupplier {
  supplierId: number;
  code: string;
  name: string;
  isEligible: boolean;
}

export interface RequestForQuotationHistory {
  revision: number;
  previousStatus: RequestForQuotationStatus | null;
  status: RequestForQuotationStatus;
  performedByUserId: string;
  performedByName: string | null;
  performedAtUtc: string;
  remarks: string | null;
  previousQuotationDeadline: string | null;
  newQuotationDeadline: string | null;
}

export interface RequestForQuotation {
  document: RequestForQuotationListItem;
  branchName: string;
  sourceRequisitionRevision: number;
  notes: string | null;
  issuedByUserId: string | null;
  issuedByName: string | null;
  issuedAtUtc: string | null;
  rowVersion: string;
  lines: RequestForQuotationLine[];
  suppliers: RequestForQuotationSupplier[];
  history: RequestForQuotationHistory[];
}

export interface RequestForQuotationListData {
  items: RequestForQuotationListItem[];
  pageNumber: number;
  pageSize: number;
  totalCount: number;
  totalPages: number;
}

export interface RequestForQuotationSource {
  id: number;
  requisitionNumber: string;
  purpose: string;
  warehouseId: number;
  warehouseName: string;
  businessDate: string;
  requiredDate: string;
  lineCount: number;
}

export interface RequestForQuotationSourceDetail {
  requisition: RequestForQuotationSource;
  lines: RequestForQuotationLine[];
}

export interface RequestForQuotationLookups {
  businessDate: string;
  requisitions: RequestForQuotationSource[];
  suppliers: RequestForQuotationSupplier[];
  selectedRequisition: RequestForQuotationSourceDetail | null;
  pageNumber: number;
  pageSize: number;
  totalCount: number;
  totalPages: number;
}

export interface RequestForQuotationQuery {
  search: string;
  status: RequestForQuotationStatus | null;
  dateFrom: string;
  dateTo: string;
  pageNumber: number;
  pageSize: number;
}

export interface CreateRequestForQuotationRequest {
  creationKey: string;
  purchaseRequisitionId: number;
  quotationDeadline: string;
  notes: string | null;
  supplierIds: number[];
}

export interface UpdateRequestForQuotationRequest {
  rowVersion: string;
  quotationDeadline: string;
  notes: string | null;
  supplierIds: number[];
}

export interface ChangeRequestForQuotationStatusRequest {
  rowVersion: string;
  action: RequestForQuotationAction;
  remarks: string | null;
  newQuotationDeadline: string | null;
}

export interface RequestForQuotationBranch {
  id: number;
  code: string;
  name: string;
}