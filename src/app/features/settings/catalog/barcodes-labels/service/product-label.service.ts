
import {
  HttpClient,
  HttpParams
} from '@angular/common/http';

import {
  inject,
  Injectable
} from '@angular/core';

import { Observable } from 'rxjs';

import {
  environment
} from '../../../../../../environments/environment';

import {
  PreparedProductLabel,
  ProductLabelListQuery,
  ProductLabelPagedResult,
  ProductLabelPreparationRequest
} from '../models/product-label.model';

@Injectable({
  providedIn: 'root'
})
export class ProductLabelService {

  // =========================================================
  // Dependencies
  // =========================================================

  private readonly http = inject(HttpClient);

  // =========================================================
  // API Configuration
  //
  // Existing environment configuration is preserved.
  // Company scope is supplied through the API route.
  // =========================================================

  private readonly apiUrl =
    `${environment.apiBaseUrl}/companies`;

  // =========================================================
  // 01. Enterprise Product-first Barcode Directory
  //
  // GET /api/companies/{companyId}/product-labels
  //
  // Features:
  // - All active products
  // - Products with or without active SKUs
  // - Products with or without active barcodes
  // - Enterprise unified smart search
  // - Category filtering
  // - Brand filtering
  // - Barcode readiness filtering
  // - Server-side pagination
  //
  // Required permission:
  // - product.label.view
  //
  // Backend authorization remains authoritative.
  // =========================================================

  getProductLabels(
    companyId: number,
    query: ProductLabelListQuery = {}
  ): Observable<ProductLabelPagedResult> {

    let params = new HttpParams();

    // ---------------------------------------------------------
    // Enterprise Unified Smart Search
    //
    // Supports:
    // - Full or partial product name
    // - System-generated product code
    // - Active product SKU
    // - Registered barcode
    //
    // Users are not required to memorize product codes,
    // SKU numbers or barcode identifiers.
    // ---------------------------------------------------------

    const search = query.search?.trim();

    if (search) {

      params = params.set(
        'search',
        search
      );
    }

    // ---------------------------------------------------------
    // Product Category Filter
    //
    // Undefined means all categories.
    // Backend validates company ownership.
    // ---------------------------------------------------------

    if (query.categoryId !== undefined) {

      params = params.set(
        'categoryId',
        String(query.categoryId)
      );
    }

    // ---------------------------------------------------------
    // Product Brand Filter
    //
    // Undefined means all brands.
    // Backend validates company ownership.
    // ---------------------------------------------------------

    if (query.brandId !== undefined) {

      params = params.set(
        'brandId',
        String(query.brandId)
      );
    }

    // ---------------------------------------------------------
    // Barcode Readiness Filter
    //
    // Backend enum values:
    //
    // 0 = All
    // 1 = Ready
    // 2 = NoBarcode
    // 3 = InactiveBarcode
    // 4 = NoActiveSku
    //
    // Explicit undefined checking preserves enum value 0.
    // ---------------------------------------------------------

    if (query.readinessStatus !== undefined) {

      params = params.set(
        'readinessStatus',
        String(query.readinessStatus)
      );
    }

    // ---------------------------------------------------------
    // Server-side Pagination
    //
    // The backend controls pagination validation,
    // filtered record count and deterministic ordering.
    //
    // The complete product catalog is not loaded
    // into frontend memory.
    // ---------------------------------------------------------

    if (query.pageNumber !== undefined) {

      params = params.set(
        'pageNumber',
        String(query.pageNumber)
      );
    }

    if (query.pageSize !== undefined) {

      params = params.set(
        'pageSize',
        String(query.pageSize)
      );
    }

    // ---------------------------------------------------------
    // Execute Company-scoped Directory Request
    // ---------------------------------------------------------

    return this.http.get<ProductLabelPagedResult>(
      `${this.apiUrl}/${companyId}/product-labels`,
      { params }
    );
  }

  // =========================================================
  // 02. Preview Product Label
  //
  // POST /api/companies/{companyId}/product-labels/preview
  //
  // Required permission:
  // - product.label.view
  //
  // Only a valid product, active SKU and active barcode
  // may be used for label preparation.
  //
  // Returns current product information and
  // server-generated barcode geometry.
  //
  // Client-side readiness does not grant authorization.
  // =========================================================

  previewProductLabel(
    companyId: number,
    request: ProductLabelPreparationRequest
  ): Observable<PreparedProductLabel> {

    return this.http.post<PreparedProductLabel>(
      `${this.apiUrl}/${companyId}/product-labels/preview`,
      request
    );
  }

  // =========================================================
  // 03. Prepare Product Label Printing
  //
  // POST /api/companies/{companyId}/product-labels/print
  //
  // Required permissions:
  // - product.label.view
  // - product.label.print
  //
  // Revalidates:
  // - Company authorization
  // - Product availability
  // - SKU availability
  // - Barcode ownership and active status
  // - Label dimensions
  // - Printer resolution
  // - Requested quantity
  //
  // Existing preview data is never used as a substitute
  // for server-side print authorization.
  // =========================================================

  prepareProductLabelPrint(
    companyId: number,
    request: ProductLabelPreparationRequest
  ): Observable<PreparedProductLabel> {

    return this.http.post<PreparedProductLabel>(
      `${this.apiUrl}/${companyId}/product-labels/print`,
      request
    );
  }

  // =========================================================
  // 04. Prepare Product Label Export
  //
  // POST
  // /api/companies/{companyId}/product-labels/export/prepare
  //
  // Required permissions:
  // - product.label.view
  // - product.label.export
  //
  // Validates the requested export configuration
  // without generating the actual PDF document.
  //
  // Existing endpoint is preserved for compatibility
  // and future reusable label printing workflows.
  // =========================================================

  prepareProductLabelExport(
    companyId: number,
    request: ProductLabelPreparationRequest
  ): Observable<PreparedProductLabel> {

    return this.http.post<PreparedProductLabel>(
      `${this.apiUrl}/${companyId}/product-labels/export/prepare`,
      request
    );
  }

  // =========================================================
  // 05. Export Product Label PDF
  //
  // POST
  // /api/companies/{companyId}/product-labels/export/pdf
  //
  // Required permissions:
  // - product.label.view
  // - product.label.export
  //
  // The backend generates the A4 PDF document using
  // current authorized product and barcode information.
  //
  // Returns application/pdf binary content as Blob.
  //
  // Download management, request cancellation and
  // Global Toast Notifications remain the responsibility
  // of the calling page component.
  //
  // Existing HTTP interceptor behavior is preserved.
  // =========================================================

  exportProductLabelPdf(
    companyId: number,
    request: ProductLabelPreparationRequest
  ): Observable<Blob> {

    return this.http.post(
      `${this.apiUrl}/${companyId}/product-labels/export/pdf`,
      request,
      {
        responseType: 'blob'
      }
    );
  }
}