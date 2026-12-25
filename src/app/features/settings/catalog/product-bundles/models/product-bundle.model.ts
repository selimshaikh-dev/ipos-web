/**
 * Company-scoped Product Bundle Management contracts.
 *
 * A product bundle associates an existing sellable product
 * variant with one or more component product variants.
 *
 * Product, SKU, selling price and unit of measurement
 * information are maintained by the Product Master.
 */

export interface ProductBundle {
  id: number;
  companyId: number;
  productVariantId: number;
  productId: number;
  productCode: string;
  productName: string;
  sku: string;
  sellingPrice: number;
  isActive: boolean;
  componentCount: number;

  /**
   * ASP.NET byte[] RowVersion is serialized
   * as a base64 JSON string.
   *
   * Used for optimistic concurrency.
   */
  rowVersion: string;
}

/**
 * Component product variant information.
 *
 * Quantity is expressed in the component product's
 * assigned unit of measurement.
 *
 * Selling price represents the current catalog price
 * of the underlying component variant.
 */

export interface ProductBundleItem {
  id: number;
  componentProductVariantId: number;
  productId: number;
  productCode: string;
  productName: string;
  sku: string;
  sellingPrice: number;
  unitOfMeasureId: number;
  unitOfMeasureName: string;
  unitOfMeasureSymbol: string;
  quantity: number;
  isProductActive: boolean;
  isProductVariantActive: boolean;
  isUnitOfMeasureActive: boolean;
}

export interface ProductBundleDetails
  extends ProductBundle {
  isProductActive: boolean;
  isProductVariantActive: boolean;
  items: ProductBundleItem[];
}

export interface ProductBundlePagedResult {
  items: ProductBundle[];
  pageNumber: number;
  pageSize: number;
  totalCount: number;
  totalPages: number;
}

/**
 * Product Bundle Directory search and filtering.
 *
 * The unified search parameter supports:
 * - Product name
 * - Product code
 * - Product variant SKU
 * - Active product barcode
 */
export interface ProductBundleListQuery {
  search?: string;

  includeInactive?: boolean;
  isActive?: boolean;

  sortBy?: 'name' | 'code' | 'sku' | 'sellingprice' | 'id';
  sortDirection?: 'asc' | 'desc';

  pageNumber?: number;
  pageSize?: number;
}

/**
 * Product variant selection context.
 *
 * Values must remain aligned with the backend
 * ProductBundleVariantSelectionType enum.
 */
export enum ProductBundleVariantSelectionType {
  Bundle = 1,
  Component = 2
}

/**
 * Eligible product variant for bundle configuration.
 *
 * Eligibility is determined by the backend according
 * to company scope, permissions and business rules.
 */
export interface EligibleProductBundleVariant {
  productVariantId: number;
  productId: number;
  productCode: string;
  productName: string;
  sku: string;
  sellingPrice: number;
  unitOfMeasureId: number;
  unitOfMeasureName: string;
  unitOfMeasureSymbol: string;
  isUnitOfMeasureActive: boolean;
}

export interface EligibleProductBundleVariantPagedResult {
  items: EligibleProductBundleVariant[];
  pageNumber: number;
  pageSize: number;
  totalCount: number;
  totalPages: number;
}

/**
 * Eligible variant lookup.
 *
 * Bundle selection:
 * - Omit both bundleProductVariantId and bundleId.
 *
 * Component selection during creation:
 * - Provide bundleProductVariantId.
 *
 * Component selection during editing:
 * - Provide bundleId.
 *
 * The two context identifiers must not be supplied together.
 */
export interface EligibleProductBundleVariantListQuery {
  selectionType: ProductBundleVariantSelectionType;

  bundleProductVariantId?: number;
  bundleId?: number;

  search?: string;
  pageNumber?: number;
  pageSize?: number;
}

/**
 * Component configuration submitted to the backend.
 *
 * Quantity must be positive and support a maximum
 * of four decimal places.
 */
export interface ProductBundleItemInput {
  componentProductVariantId: number;
  quantity: number;
}

/**
 * Product bundle creation.
 *
 * The selected sellable product variant is associated
 * with the supplied component configuration.
 *
 * New bundles are created in an inactive state.
 */
export interface CreateProductBundleRequest {
  productVariantId: number;
  items: ProductBundleItemInput[];
}

/**
 * Product bundle update.
 *
 * Only inactive bundles can be edited.
 * The associated sellable product variant is immutable.
 *
 * Items represent the complete component configuration.
 */
export interface UpdateProductBundleRequest {
  items: ProductBundleItemInput[];
  rowVersion: string;
}

/**
 * Product bundle activation and deactivation use
 * separate API endpoints with the same request contract.
 */
export interface ChangeProductBundleStatusRequest {
  rowVersion: string;
}

/**
 * Product bundle status operation response.
 *
 * The returned RowVersion must replace the previous
 * concurrency token after a successful status change.
 */
export interface ProductBundleStatusResult {
  id: number;
  companyId: number;
  productVariantId: number;
  isActive: boolean;
  rowVersion: string;
}