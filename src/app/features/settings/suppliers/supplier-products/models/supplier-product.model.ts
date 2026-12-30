import { SupplierApprovalStatus } from '../../supplier-directory/models/supplier.model';

/**
 * Company-scoped supplier product mapping.
 *
 * Purchase prices are returned separately by authorized
 * pricing operations and are not part of this contract.
 */
export interface SupplierProduct {
  id: number;
  companyId: number;

  supplierId: number;
  supplierCode: string;
  supplierName: string;
  supplierApprovalStatus: SupplierApprovalStatus;
  isSupplierActive: boolean;

  productVariantId: number;
  productId: number;
  productCode: string;
  productName: string;
  sku: string;
  variantDescription: string | null;
  primaryBarcode: string | null;

  categoryId: number;
  categoryName: string;
  brandId: number | null;
  brandName: string | null;

  supplierProductCode: string | null;
  supplierProductName: string | null;

  baseUnitOfMeasureId: number;
  baseUnitOfMeasureName: string;
  baseUnitOfMeasureSymbol: string;

  purchaseUnitOfMeasureId: number;
  purchaseUnitOfMeasureName: string;
  purchaseUnitOfMeasureSymbol: string;

  conversionFactor: number;
  minimumOrderQuantity: number;
  leadTimeDays: number | null;

  notes: string | null;

  isPreferred: boolean;
  isActive: boolean;
  isProductActive: boolean;
  isVariantActive: boolean;
  isBaseUnitActive: boolean;
  isPurchaseUnitActive: boolean;
  isBaseUnitCurrent: boolean;
  isBundle: boolean;

  createdAtUtc: string;
  updatedAtUtc: string | null;
  createdByUserId: string | null;
  updatedByUserId: string | null;

  /**
   * ASP.NET byte[] RowVersion is serialized
   * as a base64 JSON string.
   */
  rowVersion: string;

  isSupplierApproved: boolean;
  isEligibleForPurchasing: boolean;
}

export interface SupplierProductPagedResult {
  items: SupplierProduct[];
  pageNumber: number;
  pageSize: number;
  totalCount: number;
  totalPages: number;
}

/**
 * Supplier Product Directory search and filtering.
 *
 * Search supports supplier and product names, codes,
 * variant SKUs, barcodes and variant attribute values.
 */
export interface SupplierProductListQuery {
  search?: string;

  supplierId?: number;
  productVariantId?: number;
  categoryId?: number;
  brandId?: number;

  includeInactive?: boolean;
  isActive?: boolean;
  isPreferred?: boolean;
  isEligibleForPurchasing?: boolean;

  sortBy?: 'name' | 'code' | 'sku' | 'supplier' | 'id';
  sortDirection?: 'asc' | 'desc';

  pageNumber?: number;
  pageSize?: number;
}

/**
 * Creates a supplier product mapping for a purchase pack.
 *
 * ConversionFactor represents the number of base units
 * contained in one purchase unit.
 */
export interface CreateSupplierProductRequest {
  supplierId: number;
  productVariantId: number;
  baseUnitOfMeasureId: number;
  purchaseUnitOfMeasureId: number;
  conversionFactor: number;
  minimumOrderQuantity: number;
  leadTimeDays: number | null;
  supplierProductCode: string | null;
  supplierProductName: string | null;
  notes: string | null;
}

/**
 * Updates purchasing terms without changing the original
 * supplier, product variant or purchase pack identity.
 */
export interface UpdateSupplierProductRequest {
  supplierProductCode: string | null;
  supplierProductName: string | null;
  minimumOrderQuantity: number;
  leadTimeDays: number | null;
  notes: string | null;
  rowVersion: string;
}

export interface ChangeSupplierProductStatusRequest {
  rowVersion: string;
}

/**
 * Setting a preferred supplier product requires the
 * previously observed preferred mapping ID.
 *
 * null indicates that no preferred mapping was observed.
 */
export interface ChangePreferredSupplierProductRequest {
  rowVersion: string;
  expectedPreferredSupplierProductId: number | null;
}

/**
 * Recorded, effective-dated purchase price.
 *
 * Purchase prices are expressed per purchase unit.
 * A null purchase price represents a withdrawn price tier.
 *
 * User names reflect current Identity display names,
 * not historical snapshots.
 */
export interface SupplierProductPrice {
  id: number;
  companyId: number;
  supplierProductId: number;

  purchasePrice: number | null;
  minimumQuantity: number;
  conversionFactor: number;
  currencyCode: string;

  /**
   * DateOnly is serialized as a YYYY-MM-DD string.
   */
  effectiveFrom: string;

  reason: string | null;

  createdAtUtc: string;
  createdByUserId: string | null;
  createdByName: string | null;

  isWithdrawn: boolean;
  pricePerBaseUnit: number | null;
}

export interface SupplierProductPricePagedResult {
  items: SupplierProductPrice[];
  supplierProductId: number;
  currencyCode: string;

  /**
   * Current business date in the company's time zone.
   */
  businessDate: string;

  scheduled: boolean;
  supplierProductRowVersion: string;

  pageNumber: number;
  pageSize: number;
  totalCount: number;
  totalPages: number;
}

export interface SupplierProductPriceListQuery {
  scheduled?: boolean;
  pageNumber?: number;
  pageSize?: number;
}

export interface SupplierProductPriceHistoryPagedResult {
  items: SupplierProductPrice[];
  supplierProductId: number;

  pageNumber: number;
  pageSize: number;
  totalCount: number;
  totalPages: number;
}

export interface SupplierProductPriceHistoryListQuery {
  effectiveFrom?: string;
  effectiveTo?: string;
  minimumQuantity?: number;
  currencyCode?: string;

  pageNumber?: number;
  pageSize?: number;
}

/**
 * Records a new price for a quantity tier.
 *
 * To withdraw a tier, set withdraw to true and
 * purchasePrice to null, with a mandatory reason.
 *
 * Use the current company currency, business date and
 * supplier product RowVersion returned by the API.
 */
export interface UpdateSupplierProductPriceRequest {
  purchasePrice: number | null;
  minimumQuantity: number;
  currencyCode: string;
  effectiveFrom: string;
  rowVersion: string;
  withdraw?: boolean;
  reason?: string | null;
}

export interface UpdateSupplierProductPriceResult {
  price: SupplierProductPrice;
  supplierProductRowVersion: string;
  hasChanges: boolean;
}

/**
 * Calculated quotation for a requested base-unit quantity.
 *
 * Estimated totals exclude taxes, freight and other
 * purchasing charges not represented in supplier prices.
 */
export interface SupplierProductPriceComparison {
  supplierProductId: number;
  companyId: number;

  supplierId: number;
  supplierCode: string;
  supplierName: string;

  productVariantId: number;
  productId: number;
  productCode: string;
  productName: string;
  sku: string;

  baseUnitOfMeasureId: number;
  baseUnitOfMeasureName: string;
  baseUnitOfMeasureSymbol: string;

  purchaseUnitOfMeasureId: number;
  purchaseUnitOfMeasureName: string;
  purchaseUnitOfMeasureSymbol: string;

  conversionFactor: number;

  requestedBaseQuantity: number;
  purchaseQuantity: number;
  suppliedBaseQuantity: number;

  minimumOrderQuantity: number;
  minimumPriceQuantity: number;

  supplierProductPriceId: number;
  purchasePrice: number;
  currencyCode: string;
  effectiveFrom: string;

  leadTimeDays: number | null;
  isPreferred: boolean;

  pricePerBaseUnit: number;
  estimatedTotal: number;
  excessBaseQuantity: number;
}

export interface SupplierProductPriceComparisonPagedResult {
  items: SupplierProductPriceComparison[];
  productVariantId: number;
  requestedBaseQuantity: number;

  baseUnitOfMeasureId: number;
  baseUnitOfMeasureName: string;
  baseUnitOfMeasureSymbol: string;

  currencyCode: string;
  businessDate: string;
  roundToWholePurchaseUnits: boolean;

  eligibleMappingCount: number;
  unquotedMappingCount: number;
  quantityOutOfRangeCount: number;

  pageNumber: number;
  pageSize: number;
  totalCount: number;
  totalPages: number;
}

export interface SupplierProductPriceComparisonListQuery {
  productVariantId: number;
  requestedBaseQuantity: number;

  roundToWholePurchaseUnits?: boolean;
  supplierId?: number;

  sortBy?: 'total' | 'unitprice' | 'leadtime' | 'supplier' | 'quantity' | 'preferred';
  sortDirection?: 'asc' | 'desc';

  pageNumber?: number;
  pageSize?: number;
}