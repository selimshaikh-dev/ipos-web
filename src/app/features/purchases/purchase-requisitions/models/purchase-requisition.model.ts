export enum PurchaseRequisitionStatus {
  Draft = 1,
  PendingApproval = 2,
  Approved = 3,
  Rejected = 4,
  Cancelled = 5
}

export enum PurchaseRequisitionPriority {
  Normal = 1,
  High = 2,
  Urgent = 3
}

export enum PurchaseRequisitionAction {
  Submit = 1,
  Approve = 2,
  Reject = 3,
  Reopen = 4,
  Cancel = 5
}

export interface PurchaseRequisitionListItem {
  id: number;
  companyId: number;
  branchId: number;
  branchName?: string | null;
  warehouseId: number;
  warehouseName: string;
  requisitionNumber: string;
  businessDate: string;
  requiredDate: string;
  priority: PurchaseRequisitionPriority;
  status: PurchaseRequisitionStatus;
  purpose: string;
  lineCount: number;
  requestedByUserId: string;
  requestedByName: string | null;
  requestedAtUtc: string;
  revision: number;
}

export interface PurchaseRequisitionLine {
  id: number;
  lineKey: string;
  productVariantId: number;
  productName: string;
  sku: string;
  baseUnitOfMeasureId: number;
  baseUnitName: string;
  requestedUnitOfMeasureId: number;
  requestedUnitName: string;
  supplierProductId: number | null;
  conversionFactor: number;
  requestedQuantity: number;
  baseQuantity: number;
  notes: string | null;
}

export interface PurchaseRequisitionHistory {
  revision: number;
  previousStatus: PurchaseRequisitionStatus | null;
  status: PurchaseRequisitionStatus;
  performedByUserId: string;
  performedByName: string | null;
  performedAtUtc: string;
  remarks: string | null;
}

export interface PurchaseRequisition {
  document: PurchaseRequisitionListItem;
  branchName: string;
  notes: string | null;
  submittedAtUtc: string | null;
  reviewedByUserId: string | null;
  reviewedByName: string | null;
  reviewedAtUtc: string | null;
  reviewRemarks: string | null;
  rowVersion: string;
  lines: PurchaseRequisitionLine[];
  history: PurchaseRequisitionHistory[];
}

export interface PurchaseRequisitionListData {
  items: PurchaseRequisitionListItem[];
  pageNumber: number;
  pageSize: number;
  totalCount: number;
  totalPages: number;
}

export interface PurchaseRequisitionQuery {
  search: string;
  status: PurchaseRequisitionStatus | null;
  priority: PurchaseRequisitionPriority | null;
  dateFrom: string;
  dateTo: string;
  pageNumber: number;
  pageSize: number;
}

export interface PurchaseRequisitionWarehouse {
  id: number;
  code: string;
  name: string;
  isDefault: boolean;
}

export interface PurchaseRequisitionPack {
  supplierProductId: number;
  supplierName: string;
  unitOfMeasureId: number;
  unitOfMeasureName: string;
  conversionFactor: number;
}

export interface PurchaseRequisitionProduct {
  productVariantId: number;
  productName: string;
  sku: string;
  baseUnitOfMeasureId: number;
  baseUnitName: string;
  packs: PurchaseRequisitionPack[];
}

export interface PurchaseRequisitionLookups {
  businessDate: string;
  warehouses: PurchaseRequisitionWarehouse[];
  products: PurchaseRequisitionProduct[];
  pageNumber: number;
  pageSize: number;
  totalCount: number;
  totalPages: number;
}

export interface PurchaseRequisitionLineInput {
  lineKey: string;
  productVariantId: number;
  supplierProductId: number | null;
  requestedQuantity: number;
  notes: string | null;
  expectedConversionFactor: number;
  expectedBaseUnitOfMeasureId: number;
  expectedRequestedUnitOfMeasureId: number;
}

export interface CreatePurchaseRequisitionRequest {
  warehouseId: number;
  creationKey: string;
  businessDate: string;
  requiredDate: string;
  priority: PurchaseRequisitionPriority;
  purpose: string;
  notes: string | null;
  lines: PurchaseRequisitionLineInput[];
}

export interface UpdatePurchaseRequisitionRequest {
  rowVersion: string;
  warehouseId: number;
  requiredDate: string;
  priority: PurchaseRequisitionPriority;
  purpose: string;
  notes: string | null;
  lines: PurchaseRequisitionLineInput[];
}

export interface ChangePurchaseRequisitionStatusRequest {
  rowVersion: string;
  action: PurchaseRequisitionAction;
  remarks: string | null;
}

export interface PurchaseRequisitionBranch {
  id: number;
  code: string;
  name: string;
}