/**
 * Company-scoped Product Import / Export contracts.
 *
 * Names and fields correspond to the ASP.NET API DTOs.
 * API responses can contain
 * enum names or numeric values depending on JSON configuration.
 * Import mode values are kept numeric until their backend names
 * are checked against the current domain enum.
 * RowVersion is an opaque base64 concurrency token.
 */

export type ProductImportBatchStatusName =
  | 'Uploaded'
  | 'Validating'
  | 'ValidationFailed'
  | 'ReadyForConfirmation'
  | 'Queued'
  | 'Processing'
  | 'Completed'
  | 'PartiallyCompleted'
  | 'Failed'
  | 'Cancelled';

export type ProductImportRowStatusName =
  | 'Pending'
  | 'Valid'
  | 'Invalid'
  | 'RequiresReview'
  | 'Processing'
  | 'Succeeded'
  | 'Failed'
  | 'Skipped';

export type ProductImportMode = 1 | 2 | 3;

export type ProductImportBatchStatus =
  | ProductImportBatchStatusName
  | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10;

export type ProductImportRowStatus =
  | ProductImportRowStatusName
  | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

export interface ProductImportBatch {
  id: number;
  companyId: number;
  originalFileName: string;
  importMode: ProductImportMode | string;
  status: ProductImportBatchStatus;
  uploadedAtUtc: string;
  totalRows: number;
  validRows: number;
  invalidRows: number;
  requiresReviewRows: number;
  succeededRows: number;
  failedRows: number;
  skippedRows: number;
  rowVersion: string;
}

export interface ProductImportBatchDetails {
  batch: ProductImportBatch;
  fileSizeInBytes: number;
  templateVersion: number;
  validationCompletedAtUtc: string | null;
  confirmedAtUtc: string | null;
  processingStartedAtUtc: string | null;
  completedAtUtc: string | null;
  cancelledAtUtc: string | null;
}

export interface ProductImportRow {
  id: number;
  rowNumber: number;
  status: ProductImportRowStatus;
  matchedProductId: number | null;
  matchedProductName: string | null;
  matchedProductVariantId: number | null;
  matchedSku: string | null;
  resultProductId: number | null;
  resultProductVariantId: number | null;
  processedAtUtc: string | null;
  rowVersion: string;
  sourceProductName: string | null;
  errorCode: string | null;
  errorMessage: string | null;
}

export interface ProductImportBatchPagedResult {
  items: ProductImportBatch[];
  pageNumber: number;
  pageSize: number;
  totalCount: number;
  totalPages: number;
}

export interface ProductImportRowPagedResult {
  items: ProductImportRow[];
  pageNumber: number;
  pageSize: number;
  totalCount: number;
  totalPages: number;
}

export interface ProductImportBatchListQuery {
  status?: ProductImportBatchStatus;
  pageNumber?: number;
  pageSize?: number;
  search?: string;
}

export interface ProductImportRowListQuery {
  status?: ProductImportRowStatus;
  pageNumber?: number;
  pageSize?: number;
}

export interface UploadProductImportRequest {
  file: File;
  importMode: ProductImportMode;
}

export interface ProductImportVersionRequest {
  rowVersion: string;
}

export interface ConfirmProductImportRequest
  extends ProductImportVersionRequest {
  acceptInvalidRows: boolean;
}

export interface ResolveProductImportRowRequest
  extends ProductImportVersionRequest {
  batchRowVersion: string;
  reason: string;
  exclude: boolean;
  productId: number | null;
  variantId: number | null;
  createNew: boolean;
}

export interface ExportProductsQuery {
  afterVariantId?: number;
  pageSize?: number;
  includeCostPrice?: boolean;
}

export interface ProductExportFile {
  data: Blob;
  fileName: string;
  nextVariantId: number | null;
}