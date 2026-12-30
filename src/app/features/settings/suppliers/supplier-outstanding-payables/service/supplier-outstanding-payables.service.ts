import { HttpClient, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { environment } from '../../../../../../environments/environment';
import {
  SupplierOutstandingPayablesData,
  SupplierOutstandingPayablesQuery
} from '../models/supplier-outstanding-payables.model';

@Injectable({ providedIn: 'root' })
export class SupplierOutstandingPayablesService {
  private readonly http = inject(HttpClient);
  private readonly apiUrl = `${environment.apiBaseUrl}/companies`;

  getOutstandingPayables(companyId: number, query: SupplierOutstandingPayablesQuery):
    Observable<SupplierOutstandingPayablesData> {
    let params = new HttpParams()
      .set('pageNumber', query.pageNumber)
      .set('pageSize', query.pageSize)
      .set('balanceType', query.balanceType)
      .set('sortBy', query.sortBy)
      .set('sortDirection', query.sortDirection);
    if (query.asOfDate) params = params.set('asOfDate', query.asOfDate);
    if (query.currencyCode) params = params.set('currencyCode', query.currencyCode);
    if (query.search.trim()) params = params.set('search', query.search.trim());

    return this.http.get<SupplierOutstandingPayablesData>(
      `${this.apiUrl}/${companyId}/supplier-outstanding-payables`, { params });
  }
}