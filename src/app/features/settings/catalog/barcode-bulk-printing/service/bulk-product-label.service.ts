import {
  HttpClient
} from '@angular/common/http';

import {
  inject,
  Injectable
} from '@angular/core';

import {
  Observable
} from 'rxjs';

import {
  environment
} from '../../../../../../environments/environment';

import {
  ProductLabelService
} from '../../barcodes-labels/service/product-label.service';

import type {
  ProductLabelListQuery,
  ProductLabelPagedResult
} from '../../barcodes-labels/models/product-label.model';

import type {
  BulkProductLabelPreparationRequest,
  PreparedBulkProductLabels
} from '../models/bulk-product-label.model';

@Injectable({
  providedIn: 'root'
})
export class BulkProductLabelService {

  // =========================================================
  // Dependencies
  // =========================================================

  private readonly http = inject(HttpClient);

  private readonly productLabelService =
    inject(ProductLabelService);

  // =========================================================
  // API Configuration
  //
  // Existing environment configuration and HTTP interceptor
  // behavior are preserved.
  //
  // Company scope is supplied through the API route.
  // =========================================================

  private readonly apiUrl =
    `${environment.apiBaseUrl}/companies`;

  // =========================================================
  // 01. Enterprise Product-first Barcode Directory
  //
  // Reuses the existing authorized product label directory.
  //
  // Features:
  // - Unified smart search
  // - Product category filtering
  // - Product brand filtering
  // - Barcode readiness filtering
  // - Server-side pagination
  //
  // Required permission:
  // - product.label.view
  //
  // Existing query parameter construction is reused instead
  // of maintaining duplicate directory request logic.
  // =========================================================

  getProductLabels(
    companyId: number,
    query: ProductLabelListQuery = {}
  ): Observable<ProductLabelPagedResult> {

    return this.productLabelService.getProductLabels(
      companyId,
      query
    );
  }

  // =========================================================
  // 02. Preview Bulk Product Labels
  //
  // POST
  // /api/companies/{companyId}/product-labels/bulk/preview
  //
  // Required permission:
  // - product.label.view
  //
  // Validates the complete selected batch and returns current
  // authorized product information and barcode geometry.
  //
  // Preview data does not grant print or export permissions.
  // =========================================================

  previewBulkProductLabels(
    companyId: number,
    request: BulkProductLabelPreparationRequest
  ): Observable<PreparedBulkProductLabels> {

    return this.http.post<PreparedBulkProductLabels>(
      `${this.getBulkApiUrl(companyId)}/preview`,
      request
    );
  }

  // =========================================================
  // 03. Prepare Bulk Product Label Printing
  //
  // POST
  // /api/companies/{companyId}/product-labels/bulk/print
  //
  // Required permissions:
  // - product.label.view
  // - product.label.print
  //
  // Backend independently revalidates:
  // - Company authorization
  // - Product and SKU availability
  // - Barcode ownership and availability
  // - Duplicate barcode selections
  // - Individual and aggregate quantities
  // - Shared label configuration
  //
  // Existing preview results must not be used as a
  // substitute for server-side print authorization.
  // =========================================================

  prepareBulkProductLabelPrint(
    companyId: number,
    request: BulkProductLabelPreparationRequest
  ): Observable<PreparedBulkProductLabels> {

    return this.http.post<PreparedBulkProductLabels>(
      `${this.getBulkApiUrl(companyId)}/print`,
      request
    );
  }

  // =========================================================
  // 04. Prepare Bulk Product Label Export
  //
  // POST
  // /api/companies/{companyId}/product-labels/bulk/export/prepare
  //
  // Required permissions:
  // - product.label.view
  // - product.label.export
  //
  // Validates the requested batch and export configuration
  // without generating the actual PDF document.
  // =========================================================

  prepareBulkProductLabelExport(
    companyId: number,
    request: BulkProductLabelPreparationRequest
  ): Observable<PreparedBulkProductLabels> {

    return this.http.post<PreparedBulkProductLabels>(
      `${this.getBulkApiUrl(companyId)}/export/prepare`,
      request
    );
  }

  // =========================================================
  // 05. Export Bulk Product Label PDF
  //
  // POST
  // /api/companies/{companyId}/product-labels/bulk/export/pdf
  //
  // Required permissions:
  // - product.label.view
  // - product.label.export
  //
  // Generates a single printable PDF document containing
  // all selected barcode items and their requested quantities.
  //
  // Returns application/pdf binary content as a Blob.
  //
  // Download handling, cancellation, error presentation
  // and Global Toast Notifications remain the responsibility
  // of the calling page component.
  // =========================================================

  exportBulkProductLabelPdf(
    companyId: number,
    request: BulkProductLabelPreparationRequest
  ): Observable<Blob> {

    return this.http.post(
      `${this.getBulkApiUrl(companyId)}/export/pdf`,
      request,
      {
        responseType: 'blob'
      }
    );
  }

  // =========================================================
  // 06. Company-scoped Bulk API URL
  //
  // Centralizes endpoint construction for all bulk product
  // label operations.
  // =========================================================

  private getBulkApiUrl(
    companyId: number
  ): string {

    return `${this.apiUrl}/${companyId}/product-labels/bulk`;
  }
}