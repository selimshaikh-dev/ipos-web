import { HttpClient, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { environment } from '../../../../../environments/environment';
import {
  PurchaseRequisitionBranch,
  ChangePurchaseRequisitionStatusRequest,
  CreatePurchaseRequisitionRequest,
  PurchaseRequisition,
  PurchaseRequisitionListData,
  PurchaseRequisitionLookups,
  PurchaseRequisitionQuery,
  UpdatePurchaseRequisitionRequest
} from '../models/purchase-requisition.model';

@Injectable({ providedIn: 'root' })
export class PurchaseRequisitionService {
  private readonly http = inject(HttpClient);
  private readonly apiUrl = `${environment.apiBaseUrl}/companies`;

  private requisitionsUrl(companyId: number, branchId: number): string {
    return `${this.apiUrl}/${companyId}/branches/${branchId}/purchase-requisitions`;
  }

  getBranches(companyId: number): Observable<PurchaseRequisitionBranch[]> {
    const params = new HttpParams().set('module', 'purchase-requisitions');
    return this.http.get<PurchaseRequisitionBranch[]>(`${this.apiUrl}/${companyId}/procurement/branches`, { params });
  }

  private scopeParams(companyScope: boolean, params = new HttpParams()): HttpParams {
    return companyScope ? params.set('companyScope', true) : params;
  }

  getRequisitions(companyId: number, branchId: number, query: PurchaseRequisitionQuery, companyScope = false):
    Observable<PurchaseRequisitionListData> {
    let params = new HttpParams()
      .set('pageNumber', query.pageNumber).set('pageSize', query.pageSize);
    if (query.search.trim()) params = params.set('search', query.search.trim());
    if (query.status !== null) params = params.set('status', query.status);
    if (query.priority !== null) params = params.set('priority', query.priority);
    if (query.dateFrom) params = params.set('dateFrom', query.dateFrom);
    if (query.dateTo) params = params.set('dateTo', query.dateTo);
    if (companyScope) {
      if (branchId > 0) params = params.set('branchId', branchId);
      return this.http.get<PurchaseRequisitionListData>(`${this.apiUrl}/${companyId}/purchase-requisitions`, { params });
    }
    return this.http.get<PurchaseRequisitionListData>(this.requisitionsUrl(companyId, branchId), { params });
  }

  getById(companyId: number, branchId: number, id: number, companyScope = false): Observable<PurchaseRequisition> {
    return this.http.get<PurchaseRequisition>(`${this.requisitionsUrl(companyId, branchId)}/${id}`, { params: this.scopeParams(companyScope) });
  }

  getLookups(companyId: number, branchId: number, search = '', pageNumber = 1, companyScope = false):
    Observable<PurchaseRequisitionLookups> {
    let params = new HttpParams().set('pageNumber', pageNumber).set('pageSize', 20);
    if (search.trim()) params = params.set('search', search.trim());
    return this.http.get<PurchaseRequisitionLookups>(`${this.requisitionsUrl(companyId, branchId)}/lookups`, { params: this.scopeParams(companyScope, params) });
  }

  create(companyId: number, branchId: number, request: CreatePurchaseRequisitionRequest, companyScope = false):
    Observable<PurchaseRequisition> {
    return this.http.post<PurchaseRequisition>(this.requisitionsUrl(companyId, branchId), request, { params: this.scopeParams(companyScope) });
  }

  update(companyId: number, branchId: number, id: number, request: UpdatePurchaseRequisitionRequest, companyScope = false):
    Observable<PurchaseRequisition> {
    return this.http.put<PurchaseRequisition>(`${this.requisitionsUrl(companyId, branchId)}/${id}`, request, { params: this.scopeParams(companyScope) });
  }

  changeStatus(companyId: number, branchId: number, id: number, request: ChangePurchaseRequisitionStatusRequest, companyScope = false):
    Observable<PurchaseRequisition> {
    return this.http.post<PurchaseRequisition>(`${this.requisitionsUrl(companyId, branchId)}/${id}/status`, request, { params: this.scopeParams(companyScope) });
  }
}