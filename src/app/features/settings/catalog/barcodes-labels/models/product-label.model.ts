
/**
 * iPOS Enterprise Product-first Barcode Label Contracts.
 *
 * Supports active products with or without active SKUs
 * and registered barcodes.
 *
 * Product information, selling prices and barcode geometry
 * are resolved by the backend.
 *
 * Backend authorization remains authoritative.
 */

// =========================================================
// Barcode Format
// =========================================================

export enum ProductLabelBarcodeFormat {
  Auto = 0,
  Ean13 = 1,
  Code128 = 2
}

// =========================================================
// Label Operation
// =========================================================

export enum ProductLabelOperation {
  Preview = 0,
  Print = 1,
  ExportPdf = 2
}

// =========================================================
// Product Barcode Readiness
//
// Must match the backend ProductLabelReadinessStatus enum.
// =========================================================

export enum ProductLabelReadinessStatus {
  All = 0,
  Ready = 1,
  NoBarcode = 2,
  InactiveBarcode = 3,
  NoActiveSku = 4
}

// =========================================================
// Enterprise Product-first Barcode Directory
//
// Nullable identifiers represent products that do not
// currently have an active SKU or printable barcode.
//
// canPrepareLabel indicates data readiness only.
// It does not grant user permissions.
// =========================================================

export interface ProductLabel {
  productId: number;

  productVariantId: number | null;
  barcodeId: number | null;

  productName: string;
  productCode: string;

  categoryId: number;
  categoryName: string;

  brandId: number | null;
  brandName: string | null;

  sku: string | null;
  barcode: string | null;

  isPrimary: boolean;
  sellingPrice: number | null;

  readinessStatus: ProductLabelReadinessStatus;

  canPrepareLabel: boolean;
}

// =========================================================
// Printable Product Label
//
// Used after validating that an active SKU and barcode
// are available for label preparation.
// =========================================================

export interface PrintableProductLabel extends ProductLabel {
  productVariantId: number;
  barcodeId: number;

  sku: string;
  barcode: string;

  sellingPrice: number;

  readinessStatus: ProductLabelReadinessStatus.Ready;

  canPrepareLabel: true;
}

// =========================================================
// Server-side Pagination
//
// totalCount represents matching directory rows.
// A product may contain multiple SKUs and barcodes.
// =========================================================

export interface ProductLabelPagedResult {
  items: ProductLabel[];

  pageNumber: number;
  pageSize: number;

  totalCount: number;
  totalPages: number;
}

// =========================================================
// Enterprise Unified Search and Filters
//
// Search supports:
// - Product name
// - Product code
// - Active SKU
// - Registered barcode
//
// Search identifiers are never mandatory.
// =========================================================

export interface ProductLabelListQuery {
  search?: string;

  categoryId?: number;
  brandId?: number;

  readinessStatus?: ProductLabelReadinessStatus;

  pageNumber?: number;
  pageSize?: number;
}

// =========================================================
// Barcode Readiness Filter Options
// =========================================================

export interface ProductLabelReadinessOption {
  readonly value: ProductLabelReadinessStatus;
  readonly label: string;
}

export const PRODUCT_LABEL_READINESS_OPTIONS:
  readonly ProductLabelReadinessOption[] = Object.freeze([
    {
      value: ProductLabelReadinessStatus.All,
      label: 'All Products'
    },
    {
      value: ProductLabelReadinessStatus.Ready,
      label: 'Barcode Ready'
    },
    {
      value: ProductLabelReadinessStatus.NoBarcode,
      label: 'No Barcode'
    },
    {
      value: ProductLabelReadinessStatus.InactiveBarcode,
      label: 'Inactive Barcode'
    },
    {
      value: ProductLabelReadinessStatus.NoActiveSku,
      label: 'No Active SKU'
    }
  ]);

// =========================================================
// Label Layout Configuration
//
// All physical dimensions are expressed in millimeters.
// =========================================================

export type ProductLabelPrinterDpi = 203 | 300 | 600;

export interface ProductLabelLayoutOptions {
  widthMillimeters: number;
  heightMillimeters: number;
  paddingMillimeters: number;

  printerDpi: ProductLabelPrinterDpi;

  barcodeFormat: ProductLabelBarcodeFormat;
}

export interface ProductLabelContentOptions {
  showCompanyName: boolean;
  showProductName: boolean;
  showSku: boolean;
  showSellingPrice: boolean;
  showBarcodeText: boolean;
}

// =========================================================
// Label Preparation Request
//
// Only actual product, SKU and barcode identifiers
// may be used for preview, printing or PDF export.
//
// Company scope originates from the API route.
// Operation originates from the selected API endpoint.
//
// Product names, selling prices and barcode geometry
// are not accepted as trusted client-side information.
// =========================================================

export interface ProductLabelPreparationRequest {
  productId: number;
  productVariantId: number;
  barcodeId: number;

  quantity: number;

  layout: ProductLabelLayoutOptions;
  content: ProductLabelContentOptions;
}

// =========================================================
// Barcode Rendering Geometry
//
// Coordinates and widths are expressed in printer dots.
// Horizontal quiet zones must remain preserved.
// =========================================================

export interface ProductLabelBarcodeBar {
  x: number;
  width: number;
}

export interface ProductLabelBarcodeRendering {
  barcode: string;

  format: ProductLabelBarcodeFormat;

  printerDpi: number;

  widthDots: number;
  moduleWidthDots: number;

  leftQuietZoneDots: number;
  rightQuietZoneDots: number;

  widthMillimeters: number;

  bars: ProductLabelBarcodeBar[];
}

// =========================================================
// Prepared Product Label
//
// Unlike the product directory, prepared labels always
// require valid product, SKU and barcode identifiers.
// =========================================================

export interface PreparedProductLabel {
  companyId: number;

  productId: number;
  productVariantId: number;
  barcodeId: number;

  companyName: string;
  productName: string;

  sku: string;
  barcode: string;

  isPrimary: boolean;
  sellingPrice: number;

  operation: ProductLabelOperation;

  quantity: number;

  layout: ProductLabelLayoutOptions;

  content: ProductLabelContentOptions;

  barcodeRendering: ProductLabelBarcodeRendering;
}

// =========================================================
// Printable Label Type Guard
//
// Prevents incomplete directory records from being used
// in label preparation requests.
//
// This validation is not an authorization boundary.
// =========================================================

export function isPrintableProductLabel(
  label: ProductLabel | null | undefined
): label is PrintableProductLabel {

  if (!label) {
    return false;
  }

  return (
    label.canPrepareLabel === true &&

    label.readinessStatus ===
      ProductLabelReadinessStatus.Ready &&

    Number.isSafeInteger(label.productId) &&
    label.productId > 0 &&

    label.productVariantId !== null &&
    Number.isSafeInteger(label.productVariantId) &&
    label.productVariantId > 0 &&

    label.barcodeId !== null &&
    Number.isSafeInteger(label.barcodeId) &&
    label.barcodeId > 0 &&

    typeof label.sku === 'string' &&
    label.sku.trim().length > 0 &&

    typeof label.barcode === 'string' &&
    label.barcode.trim().length > 0 &&

    typeof label.sellingPrice === 'number' &&
    Number.isFinite(label.sellingPrice)
  );
}

// =========================================================
// Default Label Configuration
// =========================================================

export const DEFAULT_PRODUCT_LABEL_LAYOUT:
  Readonly<ProductLabelLayoutOptions> = Object.freeze({
    widthMillimeters: 50,
    heightMillimeters: 30,
    paddingMillimeters: 2,
    printerDpi: 203,
    barcodeFormat: ProductLabelBarcodeFormat.Auto
  });

export const DEFAULT_PRODUCT_LABEL_CONTENT:
  Readonly<ProductLabelContentOptions> = Object.freeze({
    showCompanyName: true,
    showProductName: true,
    showSku: false,
    showSellingPrice: true,
    showBarcodeText: true
  });

// =========================================================
// Label Configuration Limits
//
// Aligned with backend validation rules.
// Server-side validation remains authoritative.
// =========================================================

export const PRODUCT_LABEL_LIMITS = Object.freeze({
  minimumQuantity: 1,
  maximumQuantity: 500,

  minimumWidthMillimeters: 30,
  maximumWidthMillimeters: 210,

  minimumHeightMillimeters: 20,
  maximumHeightMillimeters: 150,

  minimumPaddingMillimeters: 1,
  maximumPaddingMillimeters: 10,

  minimumBarcodeWidthMillimeters: 20,
  minimumBarcodeHeightMillimeters: 10,

  maximumSearchLength: 200,
  maximumPageSize: 100
});