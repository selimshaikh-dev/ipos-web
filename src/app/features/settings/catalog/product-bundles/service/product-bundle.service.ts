import { HttpClient, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';

import { environment } from '../../../../../../environments/environment';

import {
  ChangeProductBundleStatusRequest,
  CreateProductBundleRequest,
  EligibleProductBundleVariantListQuery,
  EligibleProductBundleVariantPagedResult,
  ProductBundle,
  ProductBundleDetails,
  ProductBundleListQuery,
  ProductBundlePagedResult,
  ProductBundleStatusResult,
  UpdateProductBundleRequest
} from '../models/product-bundle.model';

@Injectable({
  providedIn: 'root'
})
export class ProductBundleService {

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
  // Get Product Bundles
  //
  // GET /api/companies/{companyId}/product-bundles
  //
  // Features:
  // - Company-scoped product bundle directory
  // - Unified search by:
  //   * Product name
  //   * Product code
  //   * Product variant SKU
  //   * Active product barcode
  // - Active / inactive filtering
  // - Server-side sorting and pagination
  //
  // Required permission:
  // - product.bundle.view
  //
  // Authorization is enforced by the backend.
  // =========================================================

  getProductBundles(
    companyId: number,
    query: ProductBundleListQuery = {}
  ): Observable<ProductBundlePagedResult> {

    let params = new HttpParams();

    // ---------------------------------------------------------
    // Unified Product Bundle Search
    // ---------------------------------------------------------

    const search = query.search?.trim();

    if (search) {
      params = params.set('search', search);
    }

    // ---------------------------------------------------------
    // Status Filters
    // ---------------------------------------------------------

    if (query.isActive !== undefined) {
      params = params.set(
        'isActive',
        String(query.isActive)
      );
    }

    if (query.includeInactive !== undefined) {
      params = params.set(
        'includeInactive',
        String(query.includeInactive)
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

    return this.http.get<ProductBundlePagedResult>(
      `${this.apiUrl}/${companyId}/product-bundles`,
      { params }
    );
  }

  // =========================================================
  // Get Product Bundle By ID
  //
  // GET /api/companies/{companyId}/product-bundles/{bundleId}
  //
  // Required permission:
  // - product.bundle.view
  //
  // Retrieves:
  // - Associated sellable product variant
  // - Complete component configuration
  // - Product and component status information
  // - Current RowVersion for optimistic concurrency
  // =========================================================

  getProductBundleById(
    companyId: number,
    bundleId: number
  ): Observable<ProductBundleDetails> {

    return this.http.get<ProductBundleDetails>(
      `${this.apiUrl}/${companyId}/product-bundles/${bundleId}`
    );
  }

  // =========================================================
  // Get Eligible Product Bundle Variants
  //
  // GET /api/companies/{companyId}/product-bundles/eligible-variants
  //
  // Features:
  // - Company-scoped product variant lookup
  // - Bundle and component selection contexts
  // - Backend-controlled variant eligibility
  // - Unified search by product name, code, SKU and barcode
  // - Server-side pagination
  //
  // Required permission:
  // - product.bundle.create for bundle creation
  // - product.bundle.update for existing bundle editing
  //
  // Eligibility and authorization are enforced
  // by the backend.
  // =========================================================

  getEligibleVariants(
    companyId: number,
    query: EligibleProductBundleVariantListQuery
  ): Observable<EligibleProductBundleVariantPagedResult> {

    let params = new HttpParams();

    // ---------------------------------------------------------
    // Variant Selection Type
    // ---------------------------------------------------------

    params = params.set(
      'selectionType',
      String(query.selectionType)
    );

    // ---------------------------------------------------------
    // Bundle Selection Context
    //
    // Component selection during creation uses
    // bundleProductVariantId.
    //
    // Component selection during editing uses bundleId.
    //
    // The backend validates the supplied context.
    // ---------------------------------------------------------

    if (query.bundleProductVariantId !== undefined) {
      params = params.set(
        'bundleProductVariantId',
        String(query.bundleProductVariantId)
      );
    }

    if (query.bundleId !== undefined) {
      params = params.set(
        'bundleId',
        String(query.bundleId)
      );
    }

    // ---------------------------------------------------------
    // Unified Variant Search
    // ---------------------------------------------------------

    const search = query.search?.trim();

    if (search) {
      params = params.set('search', search);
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

    return this.http.get<EligibleProductBundleVariantPagedResult>(
      `${this.apiUrl}/${companyId}/product-bundles/eligible-variants`,
      { params }
    );
  }

  // =========================================================
  // Create Product Bundle
  //
  // POST /api/companies/{companyId}/product-bundles
  //
  // Required permission:
  // - product.bundle.create
  //
  // Associates an existing sellable product variant
  // with the supplied component configuration.
  //
  // New bundles are created in an inactive state.
  // =========================================================

  createProductBundle(
    companyId: number,
    request: CreateProductBundleRequest
  ): Observable<ProductBundle> {

    return this.http.post<ProductBundle>(
      `${this.apiUrl}/${companyId}/product-bundles`,
      request
    );
  }

  // =========================================================
  // Update Product Bundle
  //
  // PUT /api/companies/{companyId}/product-bundles/{bundleId}
  //
  // Required permission:
  // - product.bundle.update
  //
  // Uses RowVersion for optimistic concurrency.
  //
  // Only inactive bundles can be edited.
  // The associated sellable product variant is immutable.
  //
  // The supplied items represent the complete
  // component configuration.
  // =========================================================

  updateProductBundle(
    companyId: number,
    bundleId: number,
    request: UpdateProductBundleRequest
  ): Observable<ProductBundle> {

    return this.http.put<ProductBundle>(
      `${this.apiUrl}/${companyId}/product-bundles/${bundleId}`,
      request
    );
  }

  // =========================================================
  // Activate Product Bundle
  //
  // PATCH /api/companies/{companyId}/product-bundles/{bundleId}/activate
  //
  // Required permission:
  // - product.bundle.activate
  //
  // Uses RowVersion for optimistic concurrency.
  //
  // The backend validates the associated product,
  // product variant and complete component configuration
  // before activating the bundle.
  // =========================================================

  activateProductBundle(
    companyId: number,
    bundleId: number,
    request: ChangeProductBundleStatusRequest
  ): Observable<ProductBundleStatusResult> {

    return this.http.patch<ProductBundleStatusResult>(
      `${this.apiUrl}/${companyId}/product-bundles/${bundleId}/activate`,
      request
    );
  }

  // =========================================================
  // Deactivate Product Bundle
  //
  // PATCH /api/companies/{companyId}/product-bundles/{bundleId}/deactivate
  //
  // Required permission:
  // - product.bundle.deactivate
  //
  // Uses RowVersion for optimistic concurrency.
  //
  // Deactivation preserves the existing component
  // configuration and allows subsequent editing.
  //
  // Does not deactivate associated products or variants.
  // =========================================================

  deactivateProductBundle(
    companyId: number,
    bundleId: number,
    request: ChangeProductBundleStatusRequest
  ): Observable<ProductBundleStatusResult> {

    return this.http.patch<ProductBundleStatusResult>(
      `${this.apiUrl}/${companyId}/product-bundles/${bundleId}/deactivate`,
      request
    );
  }
}