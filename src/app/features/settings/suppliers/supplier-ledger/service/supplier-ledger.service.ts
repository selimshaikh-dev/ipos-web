import { HttpClient, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { environment } from '../../../../../../environments/environment';
import {
  ReviewSupplierLedgerOpeningBalanceRequest,
  SubmitSupplierLedgerOpeningBalanceRequest,
  SupplierLedgerDetails,
  SupplierLedgerOpeningBalance,
  SupplierLedgerOpeningBalanceStatus,
  SupplierLedgerPagedResult,
  SupplierLedgerQuery,
  SupplierLedgerSupplier
} from '../models/supplier-ledger.model';

@Injectable({ providedIn: 'root' })
export class SupplierLedgerService {
  private readonly http = inject(HttpClient);
  private readonly apiUrl = `${environment.apiBaseUrl}/companies`;

  getSuppliers(companyId: number, search: string, pageNumber: number, pageSize: number):
    Observable<SupplierLedgerPagedResult<SupplierLedgerSupplier>> {
    const params = this.pageParams(pageNumber, pageSize).set('search', search.trim());
    return this.http.get<SupplierLedgerPagedResult<SupplierLedgerSupplier>>(
      `${this.apiUrl}/${companyId}/supplier-ledger/suppliers`, { params });
  }

  getEntries(companyId: number, supplierId: number, query: SupplierLedgerQuery): Observable<SupplierLedgerDetails> {
    let params = this.pageParams(query.pageNumber, query.pageSize);
    if (query.currencyCode) params = params.set('currencyCode', query.currencyCode);
    if (query.dateFrom) params = params.set('dateFrom', query.dateFrom);
    if (query.dateTo) params = params.set('dateTo', query.dateTo);
    return this.http.get<SupplierLedgerDetails>(
      `${this.apiUrl}/${companyId}/supplier-ledger/suppliers/${supplierId}/entries`, { params });
  }

  getOpeningBalances(companyId: number, supplierId: number | null,
    status: SupplierLedgerOpeningBalanceStatus | null, pageNumber: number, pageSize: number):
    Observable<SupplierLedgerPagedResult<SupplierLedgerOpeningBalance>> {
    let params = this.pageParams(pageNumber, pageSize);
    if (supplierId !== null) params = params.set('supplierId', supplierId);
    if (status !== null) params = params.set('status', status);
    return this.http.get<SupplierLedgerPagedResult<SupplierLedgerOpeningBalance>>(
      `${this.apiUrl}/${companyId}/supplier-ledger/opening-balances`, { params });
  }

  submitOpeningBalance(companyId: number, request: SubmitSupplierLedgerOpeningBalanceRequest):
    Observable<SupplierLedgerOpeningBalance> {
    return this.http.post<SupplierLedgerOpeningBalance>(
      `${this.apiUrl}/${companyId}/supplier-ledger/opening-balances`, request);
  }

  reviewOpeningBalance(companyId: number, id: number, request: ReviewSupplierLedgerOpeningBalanceRequest):
    Observable<SupplierLedgerOpeningBalance> {
    return this.http.post<SupplierLedgerOpeningBalance>(
      `${this.apiUrl}/${companyId}/supplier-ledger/opening-balances/${id}/review`, request);
  }

  private pageParams(pageNumber: number, pageSize: number): HttpParams {
    return new HttpParams().set('pageNumber', pageNumber).set('pageSize', pageSize);
  }
}