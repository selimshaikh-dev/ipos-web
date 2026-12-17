import {
  PRODUCT_LABEL_LIMITS
} from '../../barcodes-labels/models/product-label.model';

import type {
  PreparedProductLabel,
  PrintableProductLabel,
  ProductLabelContentOptions,
  ProductLabelLayoutOptions,
  ProductLabelOperation
} from '../../barcodes-labels/models/product-label.model';

/**
 * iPOS Enterprise Bulk Product Label Contracts.
 *
 * Existing product label models are reused to maintain
 * consistent barcode geometry, physical label configuration
 * and product information across catalog modules.
 *
 * Backend authorization and business validation remain
 * authoritative.
 */

// =========================================================
// Bulk Product Label Item
//
// Only existing product, variant and barcode identifiers
// together with the requested quantity are submitted.
// =========================================================

export interface BulkProductLabelItem {
  readonly productId: number;
  readonly productVariantId: number;
  readonly barcodeId: number;
  readonly quantity: number;
}

// =========================================================
// Bulk Product Label Preparation Request
//
// Company scope originates from the API route.
// The operation is determined by the requested endpoint.
//
// Product information, barcode values, selling prices and
// rendering geometry are resolved by the backend.
// =========================================================

export interface BulkProductLabelPreparationRequest {
  readonly items: readonly BulkProductLabelItem[];

  readonly layout: ProductLabelLayoutOptions;

  readonly content: ProductLabelContentOptions;
}

// =========================================================
// Frontend Print Queue Selection
//
// This model represents local page state only.
// It must not be used as an authorization source.
//
// Selection is maintained by the unique barcode ID,
// allowing multiple barcodes from the same product.
// =========================================================

export interface BulkProductLabelSelection {
  readonly label: PrintableProductLabel;

  readonly quantity: number;
}

// =========================================================
// Prepared Bulk Product Labels
//
// This contract matches PreparedBulkProductLabelsData
// returned by the application layer.
//
// Total item count represents selected barcode items,
// not necessarily distinct products.
// =========================================================

export interface PreparedBulkProductLabels {
  readonly companyId: number;

  readonly companyName: string;

  readonly operation: ProductLabelOperation;

  readonly layout: ProductLabelLayoutOptions;

  readonly content: ProductLabelContentOptions;

  readonly items: readonly PreparedProductLabel[];

  readonly totalItemCount: number;

  readonly totalLabelCount: number;
}

// =========================================================
// Bulk Label API Error Contract
//
// The failed item number represents its one-based position
// in the submitted batch.
//
// This information may be used to identify an affected
// queue item without exposing internal technical details.
// =========================================================

export interface BulkProductLabelApiError {
  readonly message?: string;

  readonly failedItemNumber?: number | null;
}

// =========================================================
// Bulk Product Label Resource Limits
//
// Values are aligned with ProductLabelPreparationRules
// in the backend.
//
// Frontend limits improve the user experience but do not
// replace server-side validation.
// =========================================================

export const BULK_PRODUCT_LABEL_LIMITS = Object.freeze({
  minimumQuantity: PRODUCT_LABEL_LIMITS.minimumQuantity,

  maximumItemQuantity: PRODUCT_LABEL_LIMITS.maximumQuantity,

  maximumBatchItemCount: 100,

  maximumBatchLabelQuantity: 500
});