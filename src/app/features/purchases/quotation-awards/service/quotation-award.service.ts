import { HttpClient, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { environment } from '../../../../../environments/environment';
import { QuotationAward, QuotationAwardPage, QuotationAwardQuery, QuotationAwardSubmitRequest,
  QuotationAwardDecisionRequest } from '../models/quotation-award.model';

@Injectable({ providedIn: 'root' })
export class QuotationAwardService {
  private readonly http = inject(HttpClient);
  private readonly api = `${environment.apiBaseUrl}/companies`;
  private branchUrl(company: number, branch: number) {
    return `${this.api}/${company}/branches/${branch}/quotation-awards`;
  }
  private scope(companyScope: boolean) { return new HttpParams().set('companyScope', companyScope); }
  getAwards(company: number, branch: number, q: QuotationAwardQuery, companyScope: boolean) {
    let params = new HttpParams().set('pageNumber', q.pageNumber).set('pageSize', q.pageSize);
    if (q.search.trim()) params = params.set('search', q.search.trim());
    if (q.status !== null) params = params.set('status', q.status);
    if (q.rfqId !== undefined) params = params.set('rfqId', q.rfqId);
    if (companyScope && branch > 0) params = params.set('branchId', branch);
    const url = companyScope ? `${this.api}/${company}/quotation-awards` : this.branchUrl(company, branch);
    return this.http.get<QuotationAwardPage>(url, { params });
  }
  getById(company: number, branch: number, id: number, companyScope: boolean) {
    return this.http.get<QuotationAward>(`${this.branchUrl(company, branch)}/${id}`, { params: this.scope(companyScope) });
  }
  submit(company: number, branch: number, rfq: number, request: QuotationAwardSubmitRequest, companyScope: boolean) {
    return this.http.post<QuotationAward>(`${this.branchUrl(company, branch)}/rfqs/${rfq}`, request, { params: this.scope(companyScope) });
  }
  decide(company: number, branch: number, id: number, request: QuotationAwardDecisionRequest, companyScope: boolean) {
    return this.http.post<QuotationAward>(`${this.branchUrl(company, branch)}/${id}/decision`, request, { params: this.scope(companyScope) });
  }
}