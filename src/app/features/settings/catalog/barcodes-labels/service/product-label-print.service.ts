import {
  Injectable
} from '@angular/core';

import {
  PRODUCT_LABEL_LIMITS,
  ProductLabelBarcodeFormat,
  ProductLabelOperation
} from '../models/product-label.model';

import type {
  PreparedProductLabel,
  ProductLabelContentOptions,
  ProductLabelLayoutOptions,
  ProductLabelPreparationRequest
} from '../models/product-label.model';

/**
 * Shared iPOS product barcode print rendering.
 *
 * Individual and bulk label printing use the same physical
 * label dimensions, vector barcode geometry and typography.
 *
 * Product information is inserted using DOM textContent.
 * No innerHTML, document.write or sanitizer bypass is used.
 *
 * Authorization, API requests, notification handling and
 * print-window lifecycle remain with the calling page.
 */
@Injectable({
  providedIn: 'root'
})
export class ProductLabelPrintService {

  // =========================================================
  // Physical Barcode Height
  // =========================================================

  calculateBarcodeHeight(
    layout: ProductLabelLayoutOptions,
    content: ProductLabelContentOptions
  ): number {

    const textLineHeight = 3;
    const priceLineHeight = 4;
    const contentGap = 0.5;

    const availableHeight =
      layout.heightMillimeters -
      (layout.paddingMillimeters * 2);

    let reservedHeight = 0;

    if (content.showCompanyName) {
      reservedHeight += textLineHeight + contentGap;
    }

    if (content.showProductName) {
      reservedHeight += textLineHeight + contentGap;
    }

    if (content.showSku) {
      reservedHeight += textLineHeight + contentGap;
    }

    if (content.showBarcodeText) {
      reservedHeight += textLineHeight + contentGap;
    }

    if (content.showSellingPrice) {
      reservedHeight += priceLineHeight + contentGap;
    }

    return availableHeight - reservedHeight;
  }

  // =========================================================
  // Prepared Label Response Validation
  // =========================================================

  isMatchingPreparedLabel(
    label: PreparedProductLabel,
    companyId: number,
    request: ProductLabelPreparationRequest,
    operation: ProductLabelOperation
  ): boolean {

    if (
      !label ||
      label.companyId !== companyId ||
      label.productId !== request.productId ||
      label.productVariantId !==
        request.productVariantId ||
      label.barcodeId !== request.barcodeId ||
      label.operation !== operation ||
      label.quantity !== request.quantity ||
      !label.layout ||
      !label.content ||
      !label.barcodeRendering
    ) {
      return false;
    }

    const layout = label.layout;
    const content = label.content;
    const rendering = label.barcodeRendering;

    if (
      layout.widthMillimeters !==
        request.layout.widthMillimeters ||
      layout.heightMillimeters !==
        request.layout.heightMillimeters ||
      layout.paddingMillimeters !==
        request.layout.paddingMillimeters ||
      layout.printerDpi !==
        request.layout.printerDpi ||
      layout.barcodeFormat !==
        request.layout.barcodeFormat ||
      content.showCompanyName !==
        request.content.showCompanyName ||
      content.showProductName !==
        request.content.showProductName ||
      content.showSku !==
        request.content.showSku ||
      content.showSellingPrice !==
        request.content.showSellingPrice ||
      content.showBarcodeText !==
        request.content.showBarcodeText
    ) {
      return false;
    }

    if (
      rendering.barcode !== label.barcode ||
      rendering.printerDpi !== layout.printerDpi ||
      !Number.isSafeInteger(rendering.widthDots) ||
      rendering.widthDots <= 0 ||
      !Number.isSafeInteger(rendering.moduleWidthDots) ||
      rendering.moduleWidthDots <= 0 ||
      !Number.isFinite(rendering.widthMillimeters) ||
      rendering.widthMillimeters <= 0 ||
      !Array.isArray(rendering.bars) ||
      rendering.bars.length === 0 ||
      !Number.isFinite(label.sellingPrice)
    ) {
      return false;
    }

    if (
      rendering.format !== ProductLabelBarcodeFormat.Ean13 &&
      rendering.format !== ProductLabelBarcodeFormat.Code128
    ) {
      return false;
    }

    const availableWidth =
      layout.widthMillimeters -
      (layout.paddingMillimeters * 2);

    const physicalWidth =
      rendering.widthDots *
      25.4 /
      rendering.printerDpi;

    if (
      physicalWidth > availableWidth + 0.001 ||
      Math.abs(
        physicalWidth - rendering.widthMillimeters
      ) > 0.001
    ) {
      return false;
    }

    if (
      !Number.isSafeInteger(
        rendering.leftQuietZoneDots
      ) ||
      !Number.isSafeInteger(
        rendering.rightQuietZoneDots
      ) ||
      rendering.leftQuietZoneDots <= 0 ||
      rendering.rightQuietZoneDots <= 0
    ) {
      return false;
    }

    const maximumBarEnd =
      rendering.widthDots -
      rendering.rightQuietZoneDots;

    let previousEnd =
      rendering.leftQuietZoneDots;

    for (const bar of rendering.bars) {

      if (
        !Number.isSafeInteger(bar.x) ||
        !Number.isSafeInteger(bar.width) ||
        bar.x < previousEnd ||
        bar.width <= 0 ||
        bar.x % rendering.moduleWidthDots !== 0 ||
        bar.width % rendering.moduleWidthDots !== 0 ||
        bar.x + bar.width > maximumBarEnd
      ) {
        return false;
      }

      previousEnd = bar.x + bar.width;
    }

    return (
      this.calculateBarcodeHeight(
        layout,
        content
      ) >= PRODUCT_LABEL_LIMITS.minimumBarcodeHeightMillimeters
    );
  }

  // =========================================================
  // Safe Print Document Rendering
  // =========================================================

  initializePrintWindow(
    printWindow: Window
  ): void {

    const document = printWindow.document;

    document.title = 'Product Barcode Labels | iPOS';
    document.body.replaceChildren();

    const message = document.createElement('p');

    message.textContent =
      'Preparing product barcode labels...';

    message.style.fontFamily =
      'Arial, sans-serif';

    message.style.fontSize = '14px';
    message.style.padding = '24px';

    document.body.appendChild(message);
  }

  renderPrintDocument(
    printWindow: Window,
    labels: readonly PreparedProductLabel[]
  ): void {

    // Validate the bounded print job before creating DOM nodes.
    // The calling component must independently verify that
    // the prepared response matches its authorized request.
    const first = labels[0];

    if (!first || labels.length > PRODUCT_LABEL_LIMITS.maximumQuantity) {
      throw new Error('Invalid label print job.');
    }

    const layout = first.layout;
    const content = first.content;

    if (
      !layout ||
      !content ||
      !Number.isFinite(layout.widthMillimeters) ||
      !Number.isFinite(layout.heightMillimeters) ||
      !Number.isFinite(layout.paddingMillimeters) ||
      layout.widthMillimeters < PRODUCT_LABEL_LIMITS.minimumWidthMillimeters ||
      layout.widthMillimeters > PRODUCT_LABEL_LIMITS.maximumWidthMillimeters ||
      layout.heightMillimeters < PRODUCT_LABEL_LIMITS.minimumHeightMillimeters ||
      layout.heightMillimeters > PRODUCT_LABEL_LIMITS.maximumHeightMillimeters ||
      layout.paddingMillimeters < PRODUCT_LABEL_LIMITS.minimumPaddingMillimeters ||
      layout.paddingMillimeters > PRODUCT_LABEL_LIMITS.maximumPaddingMillimeters ||
      layout.widthMillimeters - layout.paddingMillimeters * 2 <
        PRODUCT_LABEL_LIMITS.minimumBarcodeWidthMillimeters ||
      this.calculateBarcodeHeight(layout, content) <
        PRODUCT_LABEL_LIMITS.minimumBarcodeHeightMillimeters
    ) {
      throw new Error('Invalid label print configuration.');
    }

    let totalQuantity = 0;

    for (const label of labels) {
      if (
        !label ||
        label.companyId !== first.companyId ||
        !Number.isSafeInteger(label.quantity) ||
        label.quantity < PRODUCT_LABEL_LIMITS.minimumQuantity ||
        !this.isMatchingPreparedLabel(
          label,
          first.companyId,
          {
            productId: label.productId,
            productVariantId: label.productVariantId,
            barcodeId: label.barcodeId,
            quantity: label.quantity,
            layout,
            content
          },
          ProductLabelOperation.Print
        )
      ) {
        throw new Error('Invalid prepared label print information.');
      }

      totalQuantity += label.quantity;

      if (totalQuantity > PRODUCT_LABEL_LIMITS.maximumQuantity) {
        throw new Error('Label print quantity exceeds the supported limit.');
      }
    }

    const document = printWindow.document;

    document.documentElement.lang = 'en';
    document.head.replaceChildren();
    document.body.replaceChildren();
    document.title = 'Product Barcode Labels | iPOS';

    const charset = document.createElement('meta');
    charset.setAttribute('charset', 'utf-8');

    const style = document.createElement('style');

    style.textContent = `
      @page {
        size: ${layout.widthMillimeters}mm
              ${layout.heightMillimeters}mm;
        margin: 0;
      }

      * {
        box-sizing: border-box;
      }

      html,
      body {
        margin: 0;
        padding: 0;
        background: #ffffff;
        color: #000000;
        font-family: Arial, sans-serif;
      }

      .ipos-print-label {
        display: flex;
        flex-direction: column;
        align-items: center;

        width: ${layout.widthMillimeters}mm;
        height: ${layout.heightMillimeters}mm;

        padding: ${layout.paddingMillimeters}mm;

        overflow: hidden;
        background: #ffffff;

        break-inside: avoid;
        break-after: page;
        page-break-after: always;

        -webkit-print-color-adjust: exact;
        print-color-adjust: exact;
      }

      .ipos-print-label:last-child {
        break-after: auto;
        page-break-after: auto;
      }

      .ipos-print-text {
        display: block;
        flex: 0 0 auto;
        width: 100%;
        height: 3mm;
        line-height: 3mm;

        font-size: 7pt;
        text-align: center;

        white-space: nowrap;
        overflow: hidden;
      }

      .ipos-print-company,
      .ipos-print-product {
        font-weight: 700;
        text-overflow: ellipsis;
        margin-bottom: 0.5mm;
      }

      .ipos-print-sku {
        font-size: 6pt;
        margin-bottom: 0.5mm;
      }

      .ipos-print-barcode-value {
        margin-top: 0.5mm;
        letter-spacing: 0;
      }

      .ipos-print-price {
        height: 4mm;
        line-height: 4mm;

        margin-top: 0.5mm;

        font-size: 9pt;
        font-weight: 700;
      }

      .ipos-print-barcode {
        display: block;
        flex: 0 0 auto;
        margin: 0 auto;
        background: #ffffff;
        shape-rendering: crispEdges;
      }

      @media screen {
        body {
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 12px;
          padding: 20px;
          background: #eef2f6;
        }

        .ipos-print-label {
          outline: 1px solid #cbd5e1;
        }
      }

      @media print {
        body {
          display: block;
        }
      }
    `;

    document.head.append(
      charset,
      style
    );

    const fragment =
      document.createDocumentFragment();

    for (const label of labels) {
      for (
        let index = 0;
        index < label.quantity;
        index++
      ) {
        fragment.appendChild(
          this.createPrintLabel(
            document,
            label
          )
        );
      }
    }

    document.body.appendChild(fragment);

    // Essential identifiers and prices must not be silently
    // clipped in the printed output.

    const requiredText = document.querySelectorAll<HTMLElement>(
      '.ipos-print-sku, ' +
      '.ipos-print-barcode-value, ' +
      '.ipos-print-price'
    );

    for (const element of requiredText) {

      if (
        element.scrollWidth >
        element.clientWidth + 1
      ) {
        throw new Error(
          'Insufficient label width for required information.'
        );
      }
    }
  }

  private createPrintLabel(
    document: Document,
    label: PreparedProductLabel
  ): HTMLElement {

    const element =
      document.createElement('section');

    element.className = 'ipos-print-label';

    const content = label.content;

    if (content.showCompanyName) {

      element.appendChild(
        this.createPrintText(
          document,
          label.companyName,
          'ipos-print-company'
        )
      );
    }

    if (content.showProductName) {

      element.appendChild(
        this.createPrintText(
          document,
          label.productName,
          'ipos-print-product'
        )
      );
    }

    if (content.showSku) {

      element.appendChild(
        this.createPrintText(
          document,
          `SKU: ${label.sku}`,
          'ipos-print-sku'
        )
      );
    }

    element.appendChild(
      this.createPrintBarcode(
        document,
        label
      )
    );

    if (content.showBarcodeText) {

      element.appendChild(
        this.createPrintText(
          document,
          label.barcode,
          'ipos-print-barcode-value'
        )
      );
    }

    if (content.showSellingPrice) {

      element.appendChild(
        this.createPrintText(
          document,
          this.formatPrice(label.sellingPrice),
          'ipos-print-price'
        )
      );
    }

    return element;
  }

  private createPrintText(
    document: Document,
    text: string,
    className: string
  ): HTMLElement {

    const element =
      document.createElement('div');

    element.className =
      `ipos-print-text ${className}`;

    element.textContent = text;

    return element;
  }

  private createPrintBarcode(
    document: Document,
    label: PreparedProductLabel
  ): SVGSVGElement {

    const namespace =
      'http://www.w3.org/2000/svg';

    const rendering = label.barcodeRendering;

    const height = this.calculateBarcodeHeight(
      label.layout,
      label.content
    );

    const width =
      rendering.widthDots *
      25.4 /
      rendering.printerDpi;

    const svg = document.createElementNS(
      namespace,
      'svg'
    );

    svg.setAttribute(
      'class',
      'ipos-print-barcode'
    );

    svg.setAttribute(
      'width',
      `${width}mm`
    );

    svg.setAttribute(
      'height',
      `${height}mm`
    );

    svg.style.width = `${width}mm`;
    svg.style.height = `${height}mm`;

    svg.setAttribute(
      'viewBox',
      `0 0 ${rendering.widthDots} 100`
    );

    svg.setAttribute(
      'preserveAspectRatio',
      'none'
    );

    svg.setAttribute(
      'shape-rendering',
      'crispEdges'
    );

    svg.setAttribute(
      'role',
      'img'
    );

    svg.setAttribute(
      'aria-label',
      `Product barcode ${label.barcode}`
    );

    const background = document.createElementNS(
      namespace,
      'rect'
    );

    background.setAttribute('x', '0');
    background.setAttribute('y', '0');

    background.setAttribute(
      'width',
      String(rendering.widthDots)
    );

    background.setAttribute('height', '100');
    background.setAttribute('fill', '#ffffff');

    svg.appendChild(background);

    for (const bar of rendering.bars) {

      const rectangle = document.createElementNS(
        namespace,
        'rect'
      );

      rectangle.setAttribute(
        'x',
        String(bar.x)
      );

      rectangle.setAttribute('y', '0');

      rectangle.setAttribute(
        'width',
        String(bar.width)
      );

      rectangle.setAttribute('height', '100');
      rectangle.setAttribute('fill', '#000000');

      svg.appendChild(rectangle);
    }

    return svg;
  }

  // =========================================================
  // Selling Price Formatting
  // =========================================================

  formatPrice(value: number): string {

    const formatted = new Intl.NumberFormat(
      'en-BD',
      {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
      }
    ).format(value);

    return `BDT ${formatted}`;
  }
}