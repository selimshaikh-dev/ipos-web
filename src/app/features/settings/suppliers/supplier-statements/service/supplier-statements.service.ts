import { HttpClient, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { environment } from '../../../../../../environments/environment';
import {
  SupplierStatementDetails, SupplierStatementFilters,
  SupplierStatementQuery, SupplierStatementSupplierPage
} from '../models/supplier-statements.model';

@Injectable({ providedIn: 'root' })
export class SupplierStatementsService {
  private readonly http = inject(HttpClient);
  private readonly apiUrl = `${environment.apiBaseUrl}/companies`;

  getSuppliers(companyId: number, search: string, pageNumber: number, pageSize: number):
    Observable<SupplierStatementSupplierPage> {
    const params = new HttpParams()
      .set('search', search.trim())
      .set('pageNumber', pageNumber)
      .set('pageSize', pageSize);

    return this.http.get<SupplierStatementSupplierPage>(
      `${this.apiUrl}/${companyId}/supplier-statements/suppliers`, { params });
  }

  getStatement(companyId: number, supplierId: number, query: SupplierStatementQuery):
    Observable<SupplierStatementDetails> {
    const params = this.filterParams(query)
      .set('pageNumber', query.pageNumber)
      .set('pageSize', query.pageSize);

    return this.http.get<SupplierStatementDetails>(
      `${this.apiUrl}/${companyId}/supplier-statements/suppliers/${supplierId}/statement`, { params });
  }

  getExportData(companyId: number, supplierId: number, filters: SupplierStatementFilters):
    Observable<SupplierStatementDetails> {
    return this.http.get<SupplierStatementDetails>(
      `${this.apiUrl}/${companyId}/supplier-statements/suppliers/${supplierId}/export-data`,
      { params: this.filterParams(filters) });
  }

  private filterParams(filters: SupplierStatementFilters): HttpParams {
    let params = new HttpParams();
    if (filters.currencyCode) params = params.set('currencyCode', filters.currencyCode);
    if (filters.dateFrom) params = params.set('dateFrom', filters.dateFrom);
    if (filters.dateTo) params = params.set('dateTo', filters.dateTo);
    return params;
  }
}