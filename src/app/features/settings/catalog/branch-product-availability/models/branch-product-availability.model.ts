/**
 * Company-scoped branch product availability contracts.
 *
 * Availability is maintained at the sellable product
 * variant level, independently of pricing and inventory.
 */

export interface BranchProductAvailability {
  companyId: number;
  branchId: number;

  productVariantId: number;
  productId: number;

  productCode: string;
  productName: string;
  sku: string;
  variantDescription: string | null;

  categoryId: number;
  categoryName: string;

  brandId: number | null;
  brandName: string | null;

  unitOfMeasureId: number;
  unitOfMeasureName: string;
  unitOfMeasureSymbol: string;

  isProductActive: boolean;
  isVariantActive: boolean;
  isBundle: boolean;

  isBranchAvailable: boolean;
  isActive: boolean;
  isAvailable: boolean;
  hasOverride: boolean;

  /**
   * ASP.NET byte[] RowVersion is serialized
   * as a base64 JSON string.
   *
   * Null indicates that the default branch availability
   * policy applies without an explicit override.
   */
  rowVersion: string | null;
}

export interface BranchProductAvailabilityPagedResult {
  items: BranchProductAvailability[];

  pageNumber: number;
  pageSize: number;
  totalCount: number;
  totalPages: number;

  branchId: number;
  branchName: string;

  canUpdate: boolean;
}

/**
 * Branch product directory search and filtering.
 *
 * Product name is the preferred search parameter.
 * Product code, SKU and barcode are optional.
 */

export interface BranchProductAvailabilityListQuery {
  search?: string;

  isBranchAvailable?: boolean;

  /**
   * True: active products and variants.
   * False: inactive products or variants.
   * Null: all products and variants.
   *
   * Omitting the value uses the backend's active-only default.
   */
  isActive?: boolean | null;

  categoryId?: number;
  brandId?: number;
  unitOfMeasureId?: number;

  sortBy?: 'name' | 'code' | 'sku' | 'category' | 'id';
  sortDirection?: 'asc' | 'desc';

  pageNumber?: number;
  pageSize?: number;
}

/**
 * A selected product variant and its concurrency token.
 */

export interface BranchProductAvailabilityUpdateItem {
  productVariantId: number;
  rowVersion: string | null;
}

/**
 * Updates one or more selected product variants
 * within a single company branch.
 */

export interface UpdateBranchProductAvailabilityRequest {
  isAvailable: boolean;

  items: BranchProductAvailabilityUpdateItem[];
}

export interface UpdateBranchProductAvailabilityResult {
  branchId: number;

  isAvailable: boolean;

  requestedCount: number;
  updatedCount: number;
  unchangedCount: number;
}