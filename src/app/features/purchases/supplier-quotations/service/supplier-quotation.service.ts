import { HttpClient, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { environment } from '../../../../../environments/environment';
import { SupplierQuotation, SupplierQuotationBranch, SupplierQuotationLookup, SupplierQuotationPage,
  SupplierQuotationQuery, CreateSupplierQuotationRequest, UpdateSupplierQuotationRequest,
  ReviseSupplierQuotationRequest, ChangeSupplierQuotationStatusRequest } from '../models/supplier-quotation.model';

@Injectable({ providedIn: 'root' })
export class SupplierQuotationService {
  private readonly http = inject(HttpClient);
  private readonly api = `${environment.apiBaseUrl}/companies`;
  private branchUrl(company: number, branch: number): string {
    return `${this.api}/${company}/branches/${branch}/supplier-quotations`;
  }
  private collectionUrl(company: number, branch: number, companyScope: boolean): string {
    return companyScope ? `${this.api}/${company}/supplier-quotations` : this.branchUrl(company, branch);
  }
  private scope(companyScope: boolean): HttpParams {
    return companyScope ? new HttpParams().set('companyScope', true) : new HttpParams();
  }
  getBranches(company: number) {
    return this.http.get<SupplierQuotationBranch[]>(`${this.api}/${company}/procurement/branches`,
      { params: new HttpParams().set('module', 'supplier-quotations') });
  }
  getQuotations(company: number, branch: number, q: SupplierQuotationQuery, companyScope: boolean) {
    let params = new HttpParams().set('pageNumber', q.pageNumber).set('pageSize', q.pageSize);
    if (companyScope && branch > 0) params = params.set('branchId', branch);
    if (q.search.trim()) params = params.set('search', q.search.trim());
    if (q.status !== null) params = params.set('status', q.status);
    if (q.dateFrom) params = params.set('dateFrom', q.dateFrom);
    if (q.dateTo) params = params.set('dateTo', q.dateTo);
    return this.http.get<SupplierQuotationPage>(this.collectionUrl(company, branch, companyScope), { params });
  }
  getLookups(company: number, branch: number, companyScope: boolean, search = '', pageNumber = 1, rfqId?: number) {
    let params = new HttpParams().set('pageNumber', pageNumber).set('pageSize', 20);
    if (companyScope && branch > 0) params = params.set('branchId', branch);
    if (search.trim()) params = params.set('search', search.trim());
    if (rfqId !== undefined) params = params.set('rfqId', rfqId);
    return this.http.get<SupplierQuotationLookup>(`${this.collectionUrl(company, branch, companyScope)}/lookups`, { params });
  }
  getById(company: number, branch: number, id: number, companyScope: boolean) {
    return this.http.get<SupplierQuotation>(`${this.branchUrl(company, branch)}/${id}`, { params: this.scope(companyScope) });
  }
  create(company: number, branch: number, request: CreateSupplierQuotationRequest, companyScope: boolean) {
    return this.http.post<SupplierQuotation>(this.branchUrl(company, branch), request, { params: this.scope(companyScope) });
  }
  update(company: number, branch: number, id: number, request: UpdateSupplierQuotationRequest, companyScope: boolean) {
    return this.http.put<SupplierQuotation>(`${this.branchUrl(company, branch)}/${id}`, request, { params: this.scope(companyScope) });
  }
  revise(company: number, branch: number, id: number, request: ReviseSupplierQuotationRequest, companyScope: boolean) {
    return this.http.post<SupplierQuotation>(`${this.branchUrl(company, branch)}/${id}/revisions`, request, { params: this.scope(companyScope) });
  }
  changeStatus(company: number, branch: number, id: number, request: ChangeSupplierQuotationStatusRequest, companyScope: boolean) {
    return this.http.post<SupplierQuotation>(`${this.branchUrl(company, branch)}/${id}/status`, request, { params: this.scope(companyScope) });
  }
}