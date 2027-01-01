import { HttpClient, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { environment } from '../../../../../environments/environment';
import { ProcurementBranch, ProcurementQuery, QuotationComparisonPage, QuotationComparison,
  QuotationAllocationPreviewRequest, QuotationAllocationPreview } from '../models/quotation-comparison.model';

@Injectable({ providedIn: 'root' })
export class QuotationComparisonService {
  private readonly http = inject(HttpClient);
  private readonly api = `${environment.apiBaseUrl}/companies`;
  private branchUrl(company: number, branch: number) {
    return `${this.api}/${company}/branches/${branch}/quotation-comparisons`;
  }
  private scope(companyScope: boolean) { return new HttpParams().set('companyScope', companyScope); }
  getBranches(company: number, module: 'quotation-comparisons' | 'quotation-awards') {
    return this.http.get<ProcurementBranch[]>(`${this.api}/${company}/procurement/branches`, { params: new HttpParams().set('module', module) });
  }
  getComparisons(company: number, branch: number, q: ProcurementQuery, companyScope: boolean) {
    let params = new HttpParams().set('pageNumber', q.pageNumber).set('pageSize', q.pageSize);
    if (q.search.trim()) params = params.set('search', q.search.trim());
    if (companyScope && branch > 0) params = params.set('branchId', branch);
    const url = companyScope ? `${this.api}/${company}/quotation-comparisons` : this.branchUrl(company, branch);
    return this.http.get<QuotationComparisonPage>(url, { params });
  }
  getByRfq(company: number, branch: number, rfq: number, companyScope: boolean) {
    return this.http.get<QuotationComparison>(`${this.branchUrl(company, branch)}/${rfq}`, { params: this.scope(companyScope) });
  }
  preview(company: number, branch: number, rfq: number, request: QuotationAllocationPreviewRequest, companyScope: boolean) {
    return this.http.post<QuotationAllocationPreview>(`${this.branchUrl(company, branch)}/${rfq}/allocation-preview`, request, { params: this.scope(companyScope) });
  }
}