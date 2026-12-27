import { HttpClient, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';

import { environment } from '../../../../../../environments/environment';

import {
  ChangeSupplierApprovalStatusRequest,
  SupplierApproval,
  SupplierApprovalHistoryListQuery,
  SupplierApprovalHistoryPagedResult,
  SupplierApprovalListQuery,
  SupplierApprovalPagedResult
} from '../models/supplier-approval.model';

@Injectable({
  providedIn: 'root'
})
export class SupplierApprovalService {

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
  // Get Supplier Approvals
  //
  // GET /api/companies/{companyId}/supplier-approvals
  //
  // Required permission:
  // - supplier.approval.view
  //
  // Authorization is enforced by the backend.
  // =========================================================

  getSupplierApprovals(
    companyId: number,
    query: SupplierApprovalListQuery = {}
  ): Observable<SupplierApprovalPagedResult> {

    let params = new HttpParams();

    if (query.approvalStatus !== undefined) {
      params = params.set(
        'approvalStatus',
        String(query.approvalStatus)
      );
    }

    if (query.code !== undefined && query.code.trim() !== '') {
      params = params.set('code', query.code.trim());
    }

    if (query.name !== undefined && query.name.trim() !== '') {
      params = params.set('name', query.name.trim());
    }

    if (query.supplierGroupId !== undefined) {
      params = params.set(
        'supplierGroupId',
        String(query.supplierGroupId)
      );
    }

    if (query.phone !== undefined && query.phone.trim() !== '') {
      params = params.set('phone', query.phone.trim());
    }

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

    return this.http.get<SupplierApprovalPagedResult>(
      `${this.apiUrl}/${companyId}/supplier-approvals`,
      { params }
    );
  }

  // =========================================================
  // Get Supplier Approval By ID
  //
  // GET /api/companies/{companyId}/supplier-approvals/{supplierId}
  //
  // Required permission:
  // - supplier.approval.view
  // =========================================================

  getSupplierApprovalById(
    companyId: number,
    supplierId: number
  ): Observable<SupplierApproval> {

    return this.http.get<SupplierApproval>(
      `${this.apiUrl}/${companyId}/supplier-approvals/${supplierId}`
    );
  }

  // =========================================================
  // Get Supplier Approval History
  //
  // GET /api/companies/{companyId}/supplier-approvals/{supplierId}/history
  //
  // Required permission:
  // - supplier.approval.view
  //
  // Uses server-side pagination.
  // =========================================================

  getSupplierApprovalHistory(
    companyId: number,
    supplierId: number,
    query: SupplierApprovalHistoryListQuery = {}
  ): Observable<SupplierApprovalHistoryPagedResult> {

    let params = new HttpParams();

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

    return this.http.get<SupplierApprovalHistoryPagedResult>(
      `${this.apiUrl}/${companyId}/supplier-approvals/${supplierId}/history`,
      { params }
    );
  }

  // =========================================================
  // Submit Supplier for Approval
  //
  // Required permissions:
  // - supplier.approval.view
  // - supplier.approval.submit
  //
  // Supports submission and resubmission.
  // =========================================================

  submitSupplier(
    companyId: number,
    supplierId: number,
    request: ChangeSupplierApprovalStatusRequest
  ): Observable<SupplierApproval> {

    return this.http.put<SupplierApproval>(
      `${this.apiUrl}/${companyId}/supplier-approvals/${supplierId}/submit`,
      request
    );
  }

  // =========================================================
  // Approve Supplier
  //
  // Required permissions:
  // - supplier.approval.view
  // - supplier.approval.approve
  //
  // Maker-checker policy is enforced by the backend.
  // =========================================================

  approveSupplier(
    companyId: number,
    supplierId: number,
    request: ChangeSupplierApprovalStatusRequest
  ): Observable<SupplierApproval> {

    return this.http.put<SupplierApproval>(
      `${this.apiUrl}/${companyId}/supplier-approvals/${supplierId}/approve`,
      request
    );
  }

  // =========================================================
  // Reject Supplier
  //
  // Required permissions:
  // - supplier.approval.view
  // - supplier.approval.reject
  //
  // Rejection remarks are required.
  // =========================================================

  rejectSupplier(
    companyId: number,
    supplierId: number,
    request: ChangeSupplierApprovalStatusRequest
  ): Observable<SupplierApproval> {

    return this.http.put<SupplierApproval>(
      `${this.apiUrl}/${companyId}/supplier-approvals/${supplierId}/reject`,
      request
    );
  }

  // =========================================================
  // Reopen Supplier Approval
  //
  // Required permissions:
  // - supplier.approval.view
  // - supplier.approval.reopen
  //
  // Reopen remarks are required.
  // =========================================================

  reopenSupplierApproval(
    companyId: number,
    supplierId: number,
    request: ChangeSupplierApprovalStatusRequest
  ): Observable<SupplierApproval> {

    return this.http.put<SupplierApproval>(
      `${this.apiUrl}/${companyId}/supplier-approvals/${supplierId}/reopen`,
      request
    );
  }

}