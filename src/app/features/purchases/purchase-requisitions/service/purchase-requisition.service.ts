import { HttpClient, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { environment } from '../../../../../environments/environment';
import {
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

  getRequisitions(companyId: number, branchId: number, query: PurchaseRequisitionQuery):
    Observable<PurchaseRequisitionListData> {
    let params = new HttpParams()
      .set('pageNumber', query.pageNumber).set('pageSize', query.pageSize);
    if (query.search.trim()) params = params.set('search', query.search.trim());
    if (query.status !== null) params = params.set('status', query.status);
    if (query.priority !== null) params = params.set('priority', query.priority);
    if (query.dateFrom) params = params.set('dateFrom', query.dateFrom);
    if (query.dateTo) params = params.set('dateTo', query.dateTo);
    return this.http.get<PurchaseRequisitionListData>(this.requisitionsUrl(companyId, branchId), { params });
  }

  getById(companyId: number, branchId: number, id: number): Observable<PurchaseRequisition> {
    return this.http.get<PurchaseRequisition>(`${this.requisitionsUrl(companyId, branchId)}/${id}`);
  }

  getLookups(companyId: number, branchId: number, search = '', pageNumber = 1):
    Observable<PurchaseRequisitionLookups> {
    let params = new HttpParams().set('pageNumber', pageNumber).set('pageSize', 20);
    if (search.trim()) params = params.set('search', search.trim());
    return this.http.get<PurchaseRequisitionLookups>(`${this.requisitionsUrl(companyId, branchId)}/lookups`, { params });
  }

  create(companyId: number, branchId: number, request: CreatePurchaseRequisitionRequest):
    Observable<PurchaseRequisition> {
    return this.http.post<PurchaseRequisition>(this.requisitionsUrl(companyId, branchId), request);
  }

  update(companyId: number, branchId: number, id: number, request: UpdatePurchaseRequisitionRequest):
    Observable<PurchaseRequisition> {
    return this.http.put<PurchaseRequisition>(`${this.requisitionsUrl(companyId, branchId)}/${id}`, request);
  }

  changeStatus(companyId: number, branchId: number, id: number, request: ChangePurchaseRequisitionStatusRequest):
    Observable<PurchaseRequisition> {
    return this.http.post<PurchaseRequisition>(`${this.requisitionsUrl(companyId, branchId)}/${id}/status`, request);
  }
}