/**
 * Company-scoped Product Pricing Management contracts.
 *
 * Selling and cost prices are maintained at the sellable
 * product variant (SKU) level.
 *
 * These contracts represent company-level base prices,
 * not branch price lists, promotions or transaction prices.
 */

export interface ProductPrice {
  companyId: number;
  productVariantId: number;
  productId: number;
  productCode: string;
  productName: string;
  sku: string;

  categoryId: number;
  categoryName: string;
  brandId: number | null;
  brandName: string | null;

  unitOfMeasureId: number;
  unitOfMeasureName: string;
  unitOfMeasureSymbol: string;

  sellingPrice: number;

  /**
   * May be null because the cost is not configured or
   * because the current user cannot view cost prices.
   *
   * Use canViewCostPrice from the paged response to
   * determine whether cost information may be displayed.
   */
  costPrice: number | null;

  isProductActive: boolean;
  isVariantActive: boolean;
  isActive: boolean;
  isBundle: boolean;

  /**
   * ASP.NET byte[] RowVersion is serialized
   * as a base64 JSON string.
   *
   * Used for optimistic concurrency.
   */
  rowVersion: string;
}

export interface ProductPricePagedResult {
  items: ProductPrice[];
  pageNumber: number;
  pageSize: number;
  totalCount: number;
  totalPages: number;
  canViewCostPrice: boolean;
}

/**
 * Product Pricing Directory search and filtering.
 *
 * The unified search parameter supports:
 * - Product name
 * - Product code
 * - Product variant SKU
 * - Active product barcode
 *
 * Omitting isActive includes active and inactive SKUs.
 */
export interface ProductPriceListQuery {
  search?: string;

  isActive?: boolean;
  categoryId?: number;
  brandId?: number;

  sortBy?: 'name' | 'code' | 'sku' | 'category' | 'sellingprice' | 'id';
  sortDirection?: 'asc' | 'desc';

  pageNumber?: number;
  pageSize?: number;
}

/**
 * Recorded change to a product variant's base prices.
 *
 * Product names, SKU and user display names reflect
 * their current master records, not historical snapshots.
 */
export interface ProductPriceHistory {
  id: number;
  companyId: number;
  productVariantId: number;
  productId: number;
  productCode: string;
  productName: string;
  sku: string;

  previousSellingPrice: number;
  newSellingPrice: number;

  previousCostPrice: number | null;
  newCostPrice: number | null;

  isSellingPriceChanged: boolean;

  /**
   * null indicates that the user cannot view cost changes.
   */
  isCostPriceChanged: boolean | null;

  /**
   * A legacy price change may not have a recorded reason.
   * Reasons involving cost changes may also be withheld
   * by the backend for users without cost access.
   */
  reason: string | null;

  /**
   * UTC timestamps are returned as ISO 8601 strings.
   */
  changedAtUtc: string;

  changedByUserId: string | null;
  changedByName: string | null;
}

export interface ProductPriceHistoryPagedResult {
  items: ProductPriceHistory[];
  pageNumber: number;
  pageSize: number;
  totalCount: number;
  totalPages: number;
  canViewCostPrice: boolean;
}

/**
 * Price history search.
 *
 * Date/time values are ISO 8601 strings with a UTC offset.
 * fromUtc is inclusive and toUtc is exclusive.
 *
 * Omitting productVariantId includes all permitted
 * price history entries within the selected company.
 */
export interface ProductPriceHistoryListQuery {
  productVariantId?: number;
  search?: string;

  fromUtc?: string;
  toUtc?: string;

  pageNumber?: number;
  pageSize?: number;
}

/**
 * Dedicated update of existing company-level base prices.
 *
 * sellingPrice:
 * - null preserves the current selling price.
 * - a number requests a selling price update.
 *
 * updateCostPrice:
 * - false preserves the current cost.
 * - true with a number replaces the cost.
 * - true with null explicitly clears the cost.
 *
 * The reason and current RowVersion are mandatory.
 * Authorization and validation are enforced by the backend.
 */
export interface UpdateProductPriceRequest {
  sellingPrice: number | null;
  updateCostPrice: boolean;
  costPrice: number | null;
  reason: string;
  rowVersion: string;
}

/**
 * The dedicated update returns the updated product variant.
 *
 * isActive represents the variant status, not the combined
 * product and variant status of the pricing directory.
 *
 * The returned RowVersion replaces the previous token.
 */
export interface UpdateProductPriceResult {
  id: number;
  companyId: number;
  productId: number;
  sku: string;
  sellingPrice: number;
  costPrice: number | null;
  isActive: boolean;
  rowVersion: string;
}