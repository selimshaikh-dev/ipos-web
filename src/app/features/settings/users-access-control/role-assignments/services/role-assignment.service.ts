import { HttpClient, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';

import { environment } from '../../../../../../environments/environment';

import {
  AssignRoleRequest,
  AssignRoleResponse,
  RevokeRoleRequest,
  RevokeRoleResponse,
  RoleAssignmentListQuery,
  RoleAssignmentPagedResult
} from '../models/role-assignment.model';

@Injectable({
  providedIn: 'root'
})
export class RoleAssignmentService {

  private readonly http = inject(HttpClient);
  private readonly apiUrl = `${environment.apiBaseUrl}/companies`;

  private assignmentsUrl(companyId: number): string {
    return `${this.apiUrl}/${companyId}/role-assignments`;
  }

  // =========================================================
  // Role Assignment Directory
  // =========================================================

  getRoleAssignments(
    companyId: number,
    query: RoleAssignmentListQuery = {}
  ): Observable<RoleAssignmentPagedResult> {
    let params = new HttpParams();

    if (query.search?.trim()) {
      params = params.set('search', query.search.trim());
    }

    if (query.userId) {
      params = params.set('userId', query.userId);
    }

    if (query.accessRoleId !== undefined) {
      params = params.set('accessRoleId', String(query.accessRoleId));
    }

    if (query.branchId !== undefined) {
      params = params.set('branchId', String(query.branchId));
    }

    if (query.scope) {
      params = params.set('scope', query.scope);
    }

    if (query.isActive !== undefined) {
      params = params.set('isActive', String(query.isActive));
    }

    if (query.pageNumber !== undefined) {
      params = params.set('pageNumber', String(query.pageNumber));
    }

    if (query.pageSize !== undefined) {
      params = params.set('pageSize', String(query.pageSize));
    }

    return this.http.get<RoleAssignmentPagedResult>(
      this.assignmentsUrl(companyId),
      { params }
    );
  }

  // =========================================================
  // Assign / Revoke Role
  // =========================================================

  assignRole(
    companyId: number,
    request: AssignRoleRequest
  ): Observable<AssignRoleResponse> {
    return this.http.post<AssignRoleResponse>(
      this.assignmentsUrl(companyId),
      request
    );
  }

  revokeRole(
    companyId: number,
    assignmentId: number,
    request: RevokeRoleRequest
  ): Observable<RevokeRoleResponse> {
    return this.http.put<RevokeRoleResponse>(
      `${this.assignmentsUrl(companyId)}/${assignmentId}/revoke`,
      request
    );
  }
}