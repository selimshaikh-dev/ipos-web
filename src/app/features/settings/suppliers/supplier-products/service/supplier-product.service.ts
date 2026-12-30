import { HttpClient, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';

import { environment } from '../../../../../../environments/environment';

import {
  ChangePreferredSupplierProductRequest,
  ChangeSupplierProductStatusRequest,
  CreateSupplierProductRequest,
  SupplierProduct,
  SupplierProductListQuery,
  SupplierProductPagedResult,
  SupplierProductPriceComparisonListQuery,
  SupplierProductPriceComparisonPagedResult,
  SupplierProductPriceHistoryListQuery,
  SupplierProductPriceHistoryPagedResult,
  SupplierProductPriceListQuery,
  SupplierProductPricePagedResult,
  UpdateSupplierProductPriceRequest,
  UpdateSupplierProductPriceResult,
  UpdateSupplierProductRequest
} from '../models/supplier-product.model';

@Injectable({
  providedIn: 'root'
})
export class SupplierProductService {

  // =========================================================
  // Dependencies
  // =========================================================

  private readonly http = inject(HttpClient);

  // =========================================================
  // API Configuration
  // =========================================================

  private readonly apiUrl =
    `${environment.apiBaseUrl}/companies`;

  // =========================================================
  // Get Supplier Products
  //
  // GET /api/companies/{companyId}/supplier-products
  //
  // Required permission:
  // - supplier.product.view
  //
  // Purchase prices are exposed separately.
  // Authorization is enforced by the backend.
  // =========================================================

  getSupplierProducts(
    companyId: number,
    query: SupplierProductListQuery = {}
  ): Observable<SupplierProductPagedResult> {

    let params = new HttpParams();

    if (query.search !== undefined && query.search.trim() !== '') {
      params = params.set('search', query.search.trim());
    }

    if (query.supplierId !== undefined) {
      params = params.set(
        'supplierId',
        String(query.supplierId)
      );
    }

    if (query.productVariantId !== undefined) {
      params = params.set(
        'productVariantId',
        String(query.productVariantId)
      );
    }

    if (query.categoryId !== undefined) {
      params = params.set(
        'categoryId',
        String(query.categoryId)
      );
    }

    if (query.brandId !== undefined) {
      params = params.set(
        'brandId',
        String(query.brandId)
      );
    }

    if (query.includeInactive !== undefined) {
      params = params.set(
        'includeInactive',
        String(query.includeInactive)
      );
    }

    if (query.isActive !== undefined) {
      params = params.set('isActive', String(query.isActive));
    }

    if (query.isPreferred !== undefined) {
      params = params.set('isPreferred', String(query.isPreferred));
    }

    if (query.isEligibleForPurchasing !== undefined) {
      params = params.set(
        'isEligibleForPurchasing',
        String(query.isEligibleForPurchasing)
      );
    }

    if (query.sortBy !== undefined) {
      params = params.set('sortBy', query.sortBy);
    }

    if (query.sortDirection !== undefined) {
      params = params.set(
        'sortDirection',
        query.sortDirection
      );
    }

    if (query.pageNumber !== undefined) {
      params = params.set(
        'pageNumber',
        String(query.pageNumber)
      );
    }

    if (query.pageSize !== undefined) {
      params = params.set(
        'pageSize',
        String(query.pageSize)
      );
    }

    return this.http.get<SupplierProductPagedResult>(
      `${this.apiUrl}/${companyId}/supplier-products`,
      { params }
    );
  }

  // =========================================================
  // Get Supplier Product By ID
  //
  // Required permission:
  // - supplier.product.view
  // =========================================================

  getSupplierProductById(
    companyId: number,
    supplierProductId: number
  ): Observable<SupplierProduct> {

    return this.http.get<SupplierProduct>(
      `${this.apiUrl}/${companyId}/supplier-products/${supplierProductId}`
    );
  }

  // =========================================================
  // Create Supplier Product
  //
  // Required permissions:
  // - supplier.product.create
  // =========================================================

  createSupplierProduct(
    companyId: number,
    request: CreateSupplierProductRequest
  ): Observable<SupplierProduct> {

    return this.http.post<SupplierProduct>(
      `${this.apiUrl}/${companyId}/supplier-products`,
      request
    );
  }

  // =========================================================
  // Update Supplier Product
  //
  // Required permissions:
  // - supplier.product.update
  //
  // Uses RowVersion for optimistic concurrency.
  // =========================================================

  updateSupplierProduct(
    companyId: number,
    supplierProductId: number,
    request: UpdateSupplierProductRequest
  ): Observable<SupplierProduct> {

    return this.http.put<SupplierProduct>(
      `${this.apiUrl}/${companyId}/supplier-products/${supplierProductId}`,
      request
    );
  }

  // =========================================================
  // Activate Supplier Product
  //
  // Required permissions:
  // - supplier.product.activate
  // =========================================================

  activateSupplierProduct(
    companyId: number,
    supplierProductId: number,
    request: ChangeSupplierProductStatusRequest
  ): Observable<SupplierProduct> {

    return this.http.put<SupplierProduct>(
      `${this.apiUrl}/${companyId}/supplier-products/${supplierProductId}/activate`,
      request
    );
  }

  // =========================================================
  // Deactivate Supplier Product
  //
  // Required permissions:
  // - supplier.product.deactivate
  // =========================================================

  deactivateSupplierProduct(
    companyId: number,
    supplierProductId: number,
    request: ChangeSupplierProductStatusRequest
  ): Observable<SupplierProduct> {

    return this.http.put<SupplierProduct>(
      `${this.apiUrl}/${companyId}/supplier-products/${supplierProductId}/deactivate`,
      request
    );
  }

  // =========================================================
  // Set Preferred Supplier Product
  //
  // Required permissions:
  // - supplier.product.preferred.update
  //
  // Supply the previously observed preferred mapping ID.
  // =========================================================

  setPreferredSupplierProduct(
    companyId: number,
    supplierProductId: number,
    request: ChangePreferredSupplierProductRequest
  ): Observable<SupplierProduct> {

    return this.http.put<SupplierProduct>(
      `${this.apiUrl}/${companyId}/supplier-products/${supplierProductId}/preferred`,
      request
    );
  }

  // =========================================================
  // Clear Preferred Supplier Product
  //
  // Required permissions:
  // - supplier.product.preferred.update
  // =========================================================

  clearPreferredSupplierProduct(
    companyId: number,
    supplierProductId: number,
    request: ChangePreferredSupplierProductRequest
  ): Observable<SupplierProduct> {

    return this.http.put<SupplierProduct>(
      `${this.apiUrl}/${companyId}/supplier-products/${supplierProductId}/clear-preferred`,
      request
    );
  }

  // =========================================================
  // Get Supplier Product Prices
  //
  // Required permissions:
  // - supplier.product.view
  // - supplier.product.price.view
  //
  // scheduled selects current or future price records.
  // =========================================================

  getSupplierProductPrices(
    companyId: number,
    supplierProductId: number,
    query: SupplierProductPriceListQuery = {}
  ): Observable<SupplierProductPricePagedResult> {

    let params = new HttpParams();

    if (query.scheduled !== undefined) {
      params = params.set('scheduled', String(query.scheduled));
    }

    if (query.pageNumber !== undefined) {
      params = params.set(
        'pageNumber',
        String(query.pageNumber)
      );
    }

    if (query.pageSize !== undefined) {
      params = params.set(
        'pageSize',
        String(query.pageSize)
      );
    }

    return this.http.get<SupplierProductPricePagedResult>(
      `${this.apiUrl}/${companyId}/supplier-products/${supplierProductId}/prices`,
      { params }
    );
  }

  // =========================================================
  // Get Supplier Product Price History
  //
  // Required permissions:
  // - supplier.product.view
  // - supplier.product.price.view
  // - supplier.product.price.history.view
  // =========================================================

  getSupplierProductPriceHistory(
    companyId: number,
    supplierProductId: number,
    query: SupplierProductPriceHistoryListQuery = {}
  ): Observable<SupplierProductPriceHistoryPagedResult> {

    let params = new HttpParams();

    if (
      query.effectiveFrom !== undefined &&
      query.effectiveFrom.trim() !== ''
    ) {
      params = params.set(
        'effectiveFrom',
        query.effectiveFrom.trim()
      );
    }

    if (
      query.effectiveTo !== undefined &&
      query.effectiveTo.trim() !== ''
    ) {
      params = params.set(
        'effectiveTo',
        query.effectiveTo.trim()
      );
    }

    if (query.minimumQuantity !== undefined) {
      params = params.set(
        'minimumQuantity',
        String(query.minimumQuantity)
      );
    }

    if (
      query.currencyCode !== undefined &&
      query.currencyCode.trim() !== ''
    ) {
      params = params.set(
        'currencyCode',
        query.currencyCode.trim()
      );
    }

    if (query.pageNumber !== undefined) {
      params = params.set(
        'pageNumber',
        String(query.pageNumber)
      );
    }

    if (query.pageSize !== undefined) {
      params = params.set(
        'pageSize',
        String(query.pageSize)
      );
    }

    return this.http.get<SupplierProductPriceHistoryPagedResult>(
      `${this.apiUrl}/${companyId}/supplier-products/${supplierProductId}/prices/history`,
      { params }
    );
  }

  // =========================================================
  // Update Supplier Product Price
  //
  // Required permissions:
  // - supplier.product.view
  // - supplier.product.price.view
  // - supplier.product.price.update
  //
  // A price update or withdrawal records a new price entry.
  // The returned supplier product RowVersion must replace
  // the previous token in the calling page.
  // =========================================================

  updateSupplierProductPrice(
    companyId: number,
    supplierProductId: number,
    request: UpdateSupplierProductPriceRequest
  ): Observable<UpdateSupplierProductPriceResult> {

    return this.http.put<UpdateSupplierProductPriceResult>(
      `${this.apiUrl}/${companyId}/supplier-products/${supplierProductId}/prices`,
      request
    );
  }

  // =========================================================
  // Compare Supplier Product Prices
  //
  // Required permissions:
  // - supplier.product.view
  // - supplier.product.price.view
  //
  // Quantities and quotation totals are calculated by
  // the backend before sorting and pagination.
  // =========================================================

  compareSupplierProductPrices(
    companyId: number,
    query: SupplierProductPriceComparisonListQuery
  ): Observable<SupplierProductPriceComparisonPagedResult> {

    let params = new HttpParams()
      .set('productVariantId', String(query.productVariantId))
      .set('requestedBaseQuantity', String(query.requestedBaseQuantity));

    if (query.roundToWholePurchaseUnits !== undefined) {
      params = params.set(
        'roundToWholePurchaseUnits',
        String(query.roundToWholePurchaseUnits)
      );
    }

    if (query.supplierId !== undefined) {
      params = params.set(
        'supplierId',
        String(query.supplierId)
      );
    }

    if (query.sortBy !== undefined) {
      params = params.set('sortBy', query.sortBy);
    }

    if (query.sortDirection !== undefined) {
      params = params.set(
        'sortDirection',
        query.sortDirection
      );
    }

    if (query.pageNumber !== undefined) {
      params = params.set(
        'pageNumber',
        String(query.pageNumber)
      );
    }

    if (query.pageSize !== undefined) {
      params = params.set(
        'pageSize',
        String(query.pageSize)
      );
    }

    return this.http.get<SupplierProductPriceComparisonPagedResult>(
      `${this.apiUrl}/${companyId}/supplier-products/compare`,
      { params }
    );
  }

}