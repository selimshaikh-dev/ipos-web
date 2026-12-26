import { HttpClient, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { map, Observable } from 'rxjs';

import { environment } from '../../../../../../environments/environment';

import {
  ConfirmProductImportRequest,
  ExportProductsQuery,
  ProductExportFile,
  ProductImportBatch,
  ProductImportBatchDetails,
  ProductImportBatchListQuery,
  ProductImportBatchPagedResult,
  ProductImportRowListQuery,
  ProductImportRowPagedResult,
  ProductImportVersionRequest,
  ResolveProductImportRowRequest,
  UploadProductImportRequest
} from '../models/product-import-export.model';

@Injectable({
  providedIn: 'root'
})
export class ProductImportExportService {

  // =========================================================
  // Dependencies and API Configuration
  // =========================================================

  private readonly http = inject(HttpClient);

  private readonly apiUrl =
    `${environment.apiBaseUrl}/companies`;

  // =========================================================
  // Import History
  // =========================================================

  getProductImportBatches(
    companyId: number,
    query: ProductImportBatchListQuery = {}
  ): Observable<ProductImportBatchPagedResult> {

    let params = new HttpParams();

    const search = query.search?.trim();

    if (search) {
      params = params.set('search', search);
    }

    if (query.status !== undefined) {
      params = params.set('status', String(query.status));
    }

    if (query.pageNumber !== undefined) {
      params = params.set('pageNumber', String(query.pageNumber));
    }

    if (query.pageSize !== undefined) {
      params = params.set('pageSize', String(query.pageSize));
    }

    return this.http.get<ProductImportBatchPagedResult>(
      `${this.companyUrl(companyId)}/batches`,
      { params }
    );
  }

  // =========================================================
  // Batch Details
  // =========================================================

  getProductImportBatchById(
    companyId: number,
    batchId: number
  ): Observable<ProductImportBatchDetails> {

    return this.http.get<ProductImportBatchDetails>(
      this.batchUrl(companyId, batchId)
    );
  }

  // =========================================================
  // Import Row Preview
  // =========================================================

  getProductImportRows(
    companyId: number,
    batchId: number,
    query: ProductImportRowListQuery = {}
  ): Observable<ProductImportRowPagedResult> {

    let params = new HttpParams();

    if (query.status !== undefined) {
      params = params.set('status', String(query.status));
    }

    if (query.pageNumber !== undefined) {
      params = params.set('pageNumber', String(query.pageNumber));
    }

    if (query.pageSize !== undefined) {
      params = params.set('pageSize', String(query.pageSize));
    }

    return this.http.get<ProductImportRowPagedResult>(
      `${this.batchUrl(companyId, batchId)}/rows`,
      { params }
    );
  }

  // =========================================================
  // Download Product Import Template
  // =========================================================

  downloadProductImportTemplate(
    companyId: number
  ): Observable<Blob> {

    return this.http.get(
      `${this.companyUrl(companyId)}/template`,
      { responseType: 'blob' }
    );
  }

  // =========================================================
  // Upload Product Import
  // Content-Type and multipart boundary are managed by the browser.
  // =========================================================

  uploadProductImport(
    companyId: number,
    request: UploadProductImportRequest
  ): Observable<ProductImportBatch> {

    const formData = new FormData();

    formData.append('file', request.file, request.file.name);
    formData.append('importMode', String(request.importMode));

    return this.http.post<ProductImportBatch>(
      `${this.companyUrl(companyId)}/batches`,
      formData
    );
  }

  // =========================================================
  // Validate Product Import
  // =========================================================

  validateProductImport(
    companyId: number,
    batchId: number,
    request: ProductImportVersionRequest
  ): Observable<ProductImportBatch> {

    return this.http.post<ProductImportBatch>(
      `${this.batchUrl(companyId, batchId)}/validate`,
      request
    );
  }

  // =========================================================
  // Resolve Product Import Row
  // =========================================================

  resolveProductImportRow(
    companyId: number,
    batchId: number,
    rowId: number,
    request: ResolveProductImportRowRequest
  ): Observable<ProductImportBatch> {

    return this.http.post<ProductImportBatch>(
      `${this.batchUrl(companyId, batchId)}/rows/${rowId}/resolve`,
      request
    );
  }

  // =========================================================
  // Confirm Product Import
  //
  // The API accepts the batch for background processing.
  // A successful response is not a completed import.
  // =========================================================

  confirmProductImport(
    companyId: number,
    batchId: number,
    request: ConfirmProductImportRequest
  ): Observable<ProductImportBatch> {

    return this.http.post<ProductImportBatch>(
      `${this.batchUrl(companyId, batchId)}/confirm`,
      request
    );
  }

  // =========================================================
  // Cancel Product Import
  // =========================================================

  cancelProductImport(
    companyId: number,
    batchId: number,
    request: ProductImportVersionRequest
  ): Observable<ProductImportBatch> {

    return this.http.post<ProductImportBatch>(
      `${this.batchUrl(companyId, batchId)}/cancel`,
      request
    );
  }

  // =========================================================
  // Export Products
  //
  // One bounded Excel page per request. The continuation
  // cursor comes from the API response header.
  // =========================================================

  exportProducts(
    companyId: number,
    query: ExportProductsQuery = {}
  ): Observable<ProductExportFile> {

    const afterVariantId = query.afterVariantId ?? 0;
    const pageSize = query.pageSize ?? 10000;

    const params = new HttpParams()
      .set('afterVariantId', String(afterVariantId))
      .set('pageSize', String(pageSize))
      .set('includeCostPrice', String(query.includeCostPrice ?? false));

    return this.http.get(
      `${this.companyUrl(companyId)}/products/export`,
      {
        params,
        responseType: 'blob',
        observe: 'response'
      }
    ).pipe(
      map(response => {
        if (!response.body || response.body.size === 0) {
          throw new Error('The export response contains no Excel file.');
        }

        const cursor = response.headers.get('X-Next-Variant-Id');
        let nextVariantId: number | null = null;

        if (cursor !== null) {
          const value = Number(cursor);

          if (!Number.isSafeInteger(value) || value <= afterVariantId) {
            throw new Error('The export continuation reference is invalid.');
          }

          nextVariantId = value;
        }

        return {
          data: response.body,
          fileName: afterVariantId === 0
            ? 'Products.xlsx'
            : `Products-after-${afterVariantId}.xlsx`,
          nextVariantId
        };
      })
    );
  }

  // =========================================================
  // Export Import Errors
  // =========================================================

  exportProductImportErrors(
    companyId: number,
    batchId: number
  ): Observable<Blob> {

    return this.http.get(
      `${this.batchUrl(companyId, batchId)}/errors/export`,
      { responseType: 'blob' }
    );
  }

  // =========================================================
  // Company-scoped URL Helpers
  // =========================================================

  private companyUrl(companyId: number): string {
    return `${this.apiUrl}/${companyId}/product-import-export`;
  }

  private batchUrl(companyId: number, batchId: number): string {
    return `${this.companyUrl(companyId)}/batches/${batchId}`;
  }
}