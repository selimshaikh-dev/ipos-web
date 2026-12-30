import { HttpClient, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { environment } from '../../../../../../environments/environment';
import {
  SupplierPerformanceData,
  SupplierPerformanceQuery
} from '../models/supplier-performance.model';

@Injectable({ providedIn: 'root' })
export class SupplierPerformanceService {
  private readonly http = inject(HttpClient);
  private readonly apiUrl = `${environment.apiBaseUrl}/companies`;

  getPerformance(companyId: number, query: SupplierPerformanceQuery):
    Observable<SupplierPerformanceData> {
    let params = new HttpParams()
      .set('pageNumber', query.pageNumber)
      .set('pageSize', query.pageSize)
      .set('supplierStatus', query.supplierStatus)
      .set('sortBy', query.sortBy)
      .set('sortDirection', query.sortDirection);
    if (query.dateFrom) params = params.set('dateFrom', query.dateFrom);
    if (query.dateTo) params = params.set('dateTo', query.dateTo);
    if (query.currencyCode) params = params.set('currencyCode', query.currencyCode);
    if (query.search.trim()) params = params.set('search', query.search.trim());

    return this.http.get<SupplierPerformanceData>(
      `${this.apiUrl}/${companyId}/supplier-performance`, { params });
  }
}