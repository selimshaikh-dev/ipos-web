import { HttpClient, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';

import { environment } from '../../../../../../environments/environment';

import {
  ProductPriceHistoryListQuery,
  ProductPriceHistoryPagedResult,
  ProductPriceListQuery,
  ProductPricePagedResult,
  UpdateProductPriceRequest,
  UpdateProductPriceResult
} from '../models/product-price.model';

@Injectable({
  providedIn: 'root'
})
export class ProductPriceService {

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
  // Get Product Prices
  //
  // GET /api/companies/{companyId}/product-pricing
  //
  // Features:
  // - Company-scoped product pricing directory
  // - Unified product, SKU and barcode search
  // - Status, category and brand filters
  // - Server-side sorting and pagination
  //
  // Required permission:
  // - product.pricing.view
  //
  // Cost visibility is determined by the backend.
  // =========================================================

  getProductPrices(
    companyId: number,
    query: ProductPriceListQuery = {}
  ): Observable<ProductPricePagedResult> {

    let params = new HttpParams();

    // ---------------------------------------------------------
    // Unified Product Search
    // ---------------------------------------------------------

    const search = query.search?.trim();

    if (search) {
      params = params.set('search', search);
    }

    // ---------------------------------------------------------
    // Product Filters
    // ---------------------------------------------------------

    if (query.isActive !== undefined) {
      params = params.set(
        'isActive',
        String(query.isActive)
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

    // ---------------------------------------------------------
    // Sorting
    // ---------------------------------------------------------

    if (query.sortBy !== undefined) {
      params = params.set(
        'sortBy',
        query.sortBy
      );
    }

    if (query.sortDirection !== undefined) {
      params = params.set(
        'sortDirection',
        query.sortDirection
      );
    }

    // ---------------------------------------------------------
    // Pagination
    // ---------------------------------------------------------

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

    return this.http.get<ProductPricePagedResult>(
      `${this.apiUrl}/${companyId}/product-pricing`,
      { params }
    );
  }

  // =========================================================
  // Get Product Price History
  //
  // GET /api/companies/{companyId}/product-pricing/history
  //
  // Features:
  // - Company-scoped audit trail
  // - Optional product variant filter
  // - Unified product, SKU and barcode search
  // - UTC date range filtering
  // - Server-side pagination, newest changes first
  //
  // Required permissions:
  // - product.pricing.view
  // - product.pricing.history.view
  //
  // Cost changes and confidential information are
  // filtered by the backend according to permissions.
  // =========================================================

  getProductPriceHistory(
    companyId: number,
    query: ProductPriceHistoryListQuery = {}
  ): Observable<ProductPriceHistoryPagedResult> {

    let params = new HttpParams();

    // ---------------------------------------------------------
    // Product and Search Filters
    // ---------------------------------------------------------

    if (query.productVariantId !== undefined) {
      params = params.set(
        'productVariantId',
        String(query.productVariantId)
      );
    }

    const search = query.search?.trim();

    if (search) {
      params = params.set('search', search);
    }

    // ---------------------------------------------------------
    // Date Range
    // ---------------------------------------------------------

    const fromUtc = query.fromUtc?.trim();

    if (fromUtc) {
      params = params.set('fromUtc', fromUtc);
    }

    const toUtc = query.toUtc?.trim();

    if (toUtc) {
      params = params.set('toUtc', toUtc);
    }

    // ---------------------------------------------------------
    // Pagination
    // ---------------------------------------------------------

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

    return this.http.get<ProductPriceHistoryPagedResult>(
      `${this.apiUrl}/${companyId}/product-pricing/history`,
      { params }
    );
  }

  // =========================================================
  // Update Product Price
  //
  // PUT /api/companies/{companyId}/product-pricing/{variantId}
  //
  // Required permissions:
  // - product.pricing.view
  // - product.pricing.update for selling price changes
  // - product.pricing.cost.view and product.pricing.cost.update
  //   for explicit cost price changes
  //
  // Uses the current RowVersion for optimistic concurrency.
  // The backend records actual price changes atomically.
  //
  // This operation never changes the SKU identity.
  // =========================================================

  updateProductPrice(
    companyId: number,
    variantId: number,
    request: UpdateProductPriceRequest
  ): Observable<UpdateProductPriceResult> {

    return this.http.put<UpdateProductPriceResult>(
      `${this.apiUrl}/${companyId}/product-pricing/${variantId}`,
      request
    );
  }
}