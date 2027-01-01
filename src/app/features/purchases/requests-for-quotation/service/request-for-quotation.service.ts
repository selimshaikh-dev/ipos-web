import { HttpClient, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { environment } from '../../../../../environments/environment';
import {
  RequestForQuotationBranch,
  ChangeRequestForQuotationStatusRequest,
  CreateRequestForQuotationRequest,
  RequestForQuotation,
  RequestForQuotationListData,
  RequestForQuotationLookupKind,
  RequestForQuotationLookups,
  RequestForQuotationQuery,
  UpdateRequestForQuotationRequest
} from '../models/request-for-quotation.model';

@Injectable({ providedIn: 'root' })
export class RequestForQuotationService {
  private readonly http = inject(HttpClient);
  private readonly apiUrl = `${environment.apiBaseUrl}/companies`;

  private requestsUrl(companyId: number, branchId: number): string {
    return `${this.apiUrl}/${companyId}/branches/${branchId}/requests-for-quotation`;
  }

  getBranches(companyId: number): Observable<RequestForQuotationBranch[]> {
    const params = new HttpParams().set('module', 'requests-for-quotation');
    return this.http.get<RequestForQuotationBranch[]>(`${this.apiUrl}/${companyId}/procurement/branches`, { params });
  }

  private scopeParams(companyScope: boolean, params = new HttpParams()): HttpParams {
    return companyScope ? params.set('companyScope', true) : params;
  }

  getRequests(companyId: number, branchId: number, query: RequestForQuotationQuery, companyScope = false):
    Observable<RequestForQuotationListData> {
    let params = new HttpParams().set('pageNumber', query.pageNumber).set('pageSize', query.pageSize);
    if (query.search.trim()) params = params.set('search', query.search.trim());
    if (query.status !== null) params = params.set('status', query.status);
    if (query.dateFrom) params = params.set('dateFrom', query.dateFrom);
    if (query.dateTo) params = params.set('dateTo', query.dateTo);
    if (companyScope) {
      if (branchId > 0) params = params.set('branchId', branchId);
      return this.http.get<RequestForQuotationListData>(`${this.apiUrl}/${companyId}/requests-for-quotation`, { params });
    }
    return this.http.get<RequestForQuotationListData>(this.requestsUrl(companyId, branchId), { params });
  }

  getById(companyId: number, branchId: number, id: number, companyScope = false): Observable<RequestForQuotation> {
    return this.http.get<RequestForQuotation>(`${this.requestsUrl(companyId, branchId)}/${id}`, { params: this.scopeParams(companyScope) });
  }

  getLookups(companyId: number, branchId: number, kind: RequestForQuotationLookupKind,
    search = '', pageNumber = 1, purchaseRequisitionId?: number, companyScope = false): Observable<RequestForQuotationLookups> {
    let params = new HttpParams().set('kind', kind).set('pageNumber', pageNumber).set('pageSize', 20);
    if (search.trim()) params = params.set('search', search.trim());
    if (purchaseRequisitionId !== undefined) params = params.set('purchaseRequisitionId', purchaseRequisitionId);
    return this.http.get<RequestForQuotationLookups>(`${this.requestsUrl(companyId, branchId)}/lookups`, { params: this.scopeParams(companyScope, params) });
  }

  create(companyId: number, branchId: number, request: CreateRequestForQuotationRequest, companyScope = false): Observable<RequestForQuotation> {
    return this.http.post<RequestForQuotation>(this.requestsUrl(companyId, branchId), request, { params: this.scopeParams(companyScope) });
  }

  update(companyId: number, branchId: number, id: number, request: UpdateRequestForQuotationRequest, companyScope = false): Observable<RequestForQuotation> {
    return this.http.put<RequestForQuotation>(`${this.requestsUrl(companyId, branchId)}/${id}`, request, { params: this.scopeParams(companyScope) });
  }

  changeStatus(companyId: number, branchId: number, id: number, request: ChangeRequestForQuotationStatusRequest, companyScope = false): Observable<RequestForQuotation> {
    return this.http.post<RequestForQuotation>(`${this.requestsUrl(companyId, branchId)}/${id}/status`, request, { params: this.scopeParams(companyScope) });
  }
}