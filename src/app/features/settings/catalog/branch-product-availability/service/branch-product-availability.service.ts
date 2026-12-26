import { HttpClient, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';

import { environment } from '../../../../../../environments/environment';

import {
  BranchProductAvailabilityListQuery,
  BranchProductAvailabilityPagedResult,
  UpdateBranchProductAvailabilityRequest,
  UpdateBranchProductAvailabilityResult
} from '../models/branch-product-availability.model';

@Injectable({
  providedIn: 'root'
})
export class BranchProductAvailabilityService {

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
  // Get Branch Product Availabilities
  //
  // GET /api/companies/{companyId}/branches/{branchId}/
  // product-availability
  //
  // Required permission:
  // - product.branchavailability.view
  //
  // Company and branch authorization are enforced
  // by the backend.
  // =========================================================

  getBranchProductAvailabilities(
    companyId: number,
    branchId: number,
    query: BranchProductAvailabilityListQuery = {}
  ): Observable<BranchProductAvailabilityPagedResult> {

    let params = new HttpParams();

    // ---------------------------------------------------------
    // Unified Product Search
    // ---------------------------------------------------------

    const search = query.search?.trim();

    if (search) {
      params = params.set('search', search);
    }

    // ---------------------------------------------------------
    // Availability and Product Status Filters
    // ---------------------------------------------------------

    if (query.isBranchAvailable !== undefined) {
      params = params.set(
        'isBranchAvailable',
        String(query.isBranchAvailable)
      );
    }

    if (query.isActive !== undefined) {
      params = params.set(
        'isActive',
        query.isActive === null
          ? ''
          : String(query.isActive)
      );
    }

    // ---------------------------------------------------------
    // Category, Brand and Unit Filters
    // ---------------------------------------------------------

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

    if (query.unitOfMeasureId !== undefined) {
      params = params.set(
        'unitOfMeasureId',
        String(query.unitOfMeasureId)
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

    return this.http.get<BranchProductAvailabilityPagedResult>(
      this.branchUrl(companyId, branchId),
      { params }
    );
  }

  // =========================================================
  // Update Branch Product Availability
  //
  // PATCH /api/companies/{companyId}/branches/{branchId}/
  // product-availability
  //
  // Supports individual and selected-products bulk updates.
  //
  // Required permissions:
  // - product.branchavailability.view
  // - product.branchavailability.update
  //
  // Optimistic concurrency is enforced by the backend.
  // =========================================================

  updateBranchProductAvailability(
    companyId: number,
    branchId: number,
    request: UpdateBranchProductAvailabilityRequest
  ): Observable<UpdateBranchProductAvailabilityResult> {

    return this.http.patch<UpdateBranchProductAvailabilityResult>(
      this.branchUrl(companyId, branchId),
      request
    );
  }

  // =========================================================
  // API URL
  // =========================================================

  private branchUrl(
    companyId: number,
    branchId: number
  ): string {

    return `${this.apiUrl}/${companyId}/branches/${branchId}/product-availability`;
  }
}