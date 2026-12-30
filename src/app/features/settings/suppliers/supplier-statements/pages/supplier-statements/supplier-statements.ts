import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, signal, untracked } from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Observable, Subscription, finalize } from 'rxjs';

import { SupplierApprovalStatus } from '../../../supplier-directory/models/supplier.model';
import { SupplierLedgerEntryType } from '../../../supplier-ledger/models/supplier-ledger.model';
import {
  SupplierStatementDetails, SupplierStatementFilters, SupplierStatementQuery,
  SupplierStatementSupplier, SupplierStatementSupplierPage
} from '../../models/supplier-statements.model';
import { SupplierStatementsService } from '../../service/supplier-statements.service';
import { NotificationService } from '../../../../../../core/notifications/notification.service';
import { WorkspaceContextService } from '../../../../../../core/workspace/services/workspace-context.service';
import { EffectivePermissionService } from '../../../../../../core/authorization/effective-permission.service';
import { PermissionCodes } from '../../../../../../core/authorization/permission-registry';
import { AuthService } from '../../../../../../core/auth/services/auth.service';

type StatementView = 'directory' | 'details';
type ExportAction = 'print' | 'csv';

interface RequestScope {
  companyId: number;
  sessionGeneration: number;
  permissions: string;
}

@Component({
  selector: 'app-supplier-statements',
  standalone: true,
  imports: [ReactiveFormsModule, DatePipe, DecimalPipe],
  templateUrl: './supplier-statements.html',
  styleUrl: './supplier-statements.scss',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class SupplierStatements {
  private readonly formBuilder = inject(FormBuilder);
  private readonly statementService = inject(SupplierStatementsService);
  private readonly notificationService = inject(NotificationService);
  private readonly workspaceContext = inject(WorkspaceContextService);
  private readonly permissionService = inject(EffectivePermissionService);
  private readonly auth = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);

  readonly companyId = this.workspaceContext.companyId;
  readonly companyName = this.workspaceContext.companyDisplayName;
  readonly permissionStatus = this.permissionService.companyStatus;
  readonly canView = computed(() => this.permissionService.hasCompanyPermission(PermissionCodes.supplierStatements.view));
  readonly canExport = computed(() => this.canView() &&
    this.permissionService.hasCompanyPermission(PermissionCodes.supplierStatements.export));
  private readonly permissionSignature = computed(() => [this.canView(), this.canExport()].join(':'));

  readonly activeView = signal<StatementView>('directory');
  readonly loading = signal(false);
  readonly exporting = signal(false);
  readonly busy = computed(() => this.loading() || this.exporting());
  readonly loadFailed = signal(false);
  readonly search = signal('');
  readonly supplierPage = signal<SupplierStatementSupplierPage | null>(null);
  readonly selectedSupplier = signal<SupplierStatementSupplier | null>(null);
  readonly statement = signal<SupplierStatementDetails | null>(null);
  readonly businessDate = signal('');
  readonly currencies = signal<string[]>([]);
  readonly pageSize = signal(20);

  readonly statementFilters = this.formBuilder.nonNullable.group({
    dateFrom: '',
    dateTo: '',
    currencyCode: ''
  });

  private scope: RequestScope | null = null;
  private request: Subscription | null = null;
  private requestVersion = 0;
  private appliedSearch = '';
  private directoryPage = 1;
  private appliedQuery: SupplierStatementQuery = { pageNumber: 1, pageSize: 20 };
  private pendingPrintWindow: Window | null = null;

  constructor() {
    effect(() => {
      const companyId = this.companyId();
      const generation = this.auth.sessionGenerationSignal();
      const initialized = this.workspaceContext.isInitialized();
      const authenticated = this.auth.hasSessionIdentity();
      const status = this.permissionStatus();
      const permissions = this.permissionSignature();
      const allowed = this.canView();

      untracked(() => {
        this.resetWorkspace();
        if (initialized && authenticated && status === 'ready' && allowed &&
            typeof companyId === 'number' && Number.isSafeInteger(companyId) && companyId > 0) {
          this.scope = { companyId, sessionGeneration: generation, permissions };
          this.loadSuppliers();
        }
      });
    });
    this.destroyRef.onDestroy(() => {
      this.scope = null;
      this.cancelRequest();
    });
  }

  showDirectory(): void {
    if (this.busy()) return;
    this.activeView.set('directory');
    this.loadSuppliers(this.directoryPage);
  }

  searchSuppliers(): void {
    if (this.busy()) return;
    const search = this.search().trim();
    if (search.length > 200) {
      this.notificationService.warning('Search cannot exceed 200 characters.');
      return;
    }
    this.appliedSearch = search;
    this.loadSuppliers();
  }

  loadSuppliers(pageNumber = 1): void {
    const scope = this.getScope();
    if (!scope || this.busy()) return;
    this.directoryPage = Math.max(1, pageNumber);
    this.supplierPage.set(null);
    this.run(scope, this.statementService.getSuppliers(scope.companyId,
      this.appliedSearch, this.directoryPage, this.pageSize()), result => {
      this.supplierPage.set(result);
    });
  }

  openSupplier(supplier: SupplierStatementSupplier): void {
    if (!this.getScope() || this.busy()) return;
    this.selectedSupplier.set(supplier);
    this.businessDate.set('');
    this.currencies.set([]);
    this.statementFilters.reset();
    this.appliedQuery = { pageNumber: 1, pageSize: this.pageSize() };
    this.activeView.set('details');
    this.loadStatement();
  }

  showDetails(): void {
    if (!this.selectedSupplier() || this.busy()) return;
    this.activeView.set('details');
    this.loadStatement();
  }

  applyFilters(): void {
    if (this.busy() || !this.businessDate()) return;
    const { dateFrom, dateTo, currencyCode } = this.statementFilters.getRawValue();
    if (!dateFrom || !dateTo || dateFrom < '0001-01-02' || dateFrom > dateTo ||
        dateTo > this.businessDate()) {
      this.notificationService.warning('Select a valid date range ending on or before the company business date.');
      return;
    }
    if (!this.currencies().includes(currencyCode)) {
      this.notificationService.warning('Select an available currency.');
      return;
    }
    this.appliedQuery = { dateFrom, dateTo, currencyCode, pageNumber: 1, pageSize: this.pageSize() };
    this.loadStatement();
  }

  clearFilters(): void {
    if (this.busy()) return;
    this.appliedQuery = { pageNumber: 1, pageSize: this.pageSize() };
    this.loadStatement();
  }

  loadStatement(pageNumber = 1): void {
    const scope = this.getScope();
    const supplier = this.selectedSupplier();
    if (!scope || !supplier || this.busy()) return;

    this.statement.set(null);
    const query: SupplierStatementQuery = { ...this.appliedQuery,
      pageNumber: Math.max(1, pageNumber), pageSize: this.pageSize() };
    this.appliedQuery = query;
    this.run(scope, this.statementService.getStatement(scope.companyId, supplier.id, query), result => {
      if (!this.matchesSupplier(result, supplier.id, query)) {
        this.loadFailed.set(true);
        this.notificationService.error('The statement response could not be verified. Refresh and try again.');
        return;
      }
      this.selectedSupplier.set(result.supplier);
      this.businessDate.set(result.businessDate);
      this.currencies.set(result.availableCurrencies);
      this.appliedQuery = {
        dateFrom: result.dateFrom, dateTo: result.dateTo, currencyCode: result.currencyCode,
        pageNumber: result.pageNumber, pageSize: result.pageSize
      };
      this.statementFilters.reset({ dateFrom: result.dateFrom, dateTo: result.dateTo, currencyCode: result.currencyCode });
      this.statement.set(result);
    });
  }

  refresh(): void {
    if (this.busy()) return;
    if (this.activeView() === 'directory') this.loadSuppliers(this.directoryPage);
    else this.loadStatement(this.appliedQuery.pageNumber);
  }

  changePageSize(value: string): void {
    const size = Number(value);
    if (this.busy() || ![20, 50, 100].includes(size)) return;
    this.pageSize.set(size);
    if (this.activeView() === 'directory') this.loadSuppliers();
    else this.loadStatement();
  }

  previousDirectoryPage(): void {
    const page = this.supplierPage();
    if (page && page.pageNumber > 1) this.loadSuppliers(Math.max(1, Math.min(page.pageNumber - 1, page.totalPages)));
  }

  previousStatementPage(): void {
    const data = this.statement();
    if (data && data.pageNumber > 1) this.loadStatement(Math.max(1, Math.min(data.pageNumber - 1, data.totalPages)));
  }

  exportStatement(action: ExportAction): void {
    const scope = this.getScope();
    const data = this.statement();
    if (!scope || !data || this.busy() || !this.canExport()) return;
    if (data.totalCount > 5000) {
      this.notificationService.warning('Select a shorter date range to print or export up to 5,000 transactions.');
      return;
    }
    const filters = this.statementFilters.getRawValue();
    if (filters.dateFrom !== data.dateFrom || filters.dateTo !== data.dateTo ||
        filters.currencyCode !== data.currencyCode) {
      this.notificationService.warning('Apply your filters before printing or exporting the statement.');
      return;
    }
    const companyName = this.companyName() || 'Company';
    let printWindow: Window | null = null;
    if (action === 'print') {
      try {
        printWindow = window.open('', '_blank');
        if (!printWindow) {
          this.notificationService.warning('Allow pop-ups for iPOS to open the print preview.');
          return;
        }
        printWindow.opener = null;
        printWindow.document.title = 'Supplier statement';
        printWindow.document.body.textContent = 'Preparing statement...';
      } catch {
        printWindow?.close();
        this.notificationService.error('Unable to open the print preview. Check your browser settings.');
        return;
      }
    }

    this.run(scope, this.statementService.getExportData(scope.companyId, data.supplier.id, filters), result => {
      if (!this.canExport() || !this.matchesSupplier(result, data.supplier.id, filters) ||
          result.pageNumber !== 1 || result.totalCount !== result.items.length) {
        this.notificationService.error('The complete statement could not be verified. Please try again.');
        return;
      }
      try {
        if (action === 'csv') {
          this.downloadCsv(result, companyName);
          this.notificationService.success('Statement CSV download started.');
        } else if (printWindow && !printWindow.closed) {
          this.renderPrintPreview(printWindow, result, companyName);
          this.pendingPrintWindow = null;
          this.notificationService.success('Print preview is ready.');
        } else {
          this.notificationService.info('Print preview was closed. Open it again when ready.');
        }
      } catch {
        this.notificationService.error('Unable to prepare the statement. Please try again.');
      }
    }, true, printWindow);
  }

  entryTypeLabel(type: SupplierLedgerEntryType): string {
    switch (type) {
      case SupplierLedgerEntryType.OpeningBalance: return 'Opening balance';
      case SupplierLedgerEntryType.PurchaseInvoice: return 'Purchase invoice';
      case SupplierLedgerEntryType.SupplierPayment: return 'Supplier payment';
      case SupplierLedgerEntryType.PurchaseReturn: return 'Purchase return';
      case SupplierLedgerEntryType.Reversal: return 'Reversal';
      default: return 'Transaction';
    }
  }

  supplierStatus(item: SupplierStatementSupplier): string {
    if (!item.isActive) return 'Inactive';
    switch (item.approvalStatus) {
      case SupplierApprovalStatus.Approved: return 'Approved';
      case SupplierApprovalStatus.Pending: return 'Pending approval';
      case SupplierApprovalStatus.Rejected: return 'Rejected';
      default: return 'Not submitted';
    }
  }

  private matchesSupplier(data: SupplierStatementDetails, supplierId: number,
    filters: SupplierStatementFilters): boolean {
    return data.supplier.id === supplierId && data.branchId == null &&
      (!filters.currencyCode || data.currencyCode === filters.currencyCode) &&
      (!filters.dateFrom || data.dateFrom === filters.dateFrom) &&
      (!filters.dateTo || data.dateTo === filters.dateTo);
  }

  // All exports use the server's complete, authorized financial snapshot.
  private downloadCsv(data: SupplierStatementDetails, companyName: string): void {
    const text = (value: string): string => {
      // Protect text cells against spreadsheet formula injection.
      const safe = /^[\s\u0000-\u001f]*[=+@-]|^[\t\r\n]/.test(value) ? "'" + value : value;
      return '"' + safe.replace(/"/g, '""') + '"';
    };
    const amount = (value: number): string => {
      if (!Number.isFinite(value)) throw new Error('Invalid financial amount');
      return value.toFixed(4);
    };
    const lines = [
      [text('Company'), text(companyName)].join(','),
      [text('Supplier'), text(data.supplier.name), text(data.supplier.code)].join(','),
      [text('Date from'), text(data.dateFrom), text('Date to'), text(data.dateTo)].join(','),
      [text('Currency'), text(data.currencyCode)].join(','),
      [text('Opening balance'), amount(data.openingBalance)].join(','),
      [text('Total debit'), amount(data.totalDebit)].join(','),
      [text('Total credit'), amount(data.totalCredit)].join(','),
      [text('Closing balance'), amount(data.closingBalance)].join(','),
      '',
      ['Date', 'Reference', 'Description', 'Type', 'Branch', 'Debit', 'Credit', 'Running balance'].map(text).join(','),
      ...data.items.map(entry => [
        text(entry.businessDate), text(entry.referenceNumber), text(entry.description ?? ''),
        text(this.entryTypeLabel(entry.entryType)), text(entry.branchName ?? 'Company'),
        amount(entry.debitAmount), amount(entry.creditAmount), amount(entry.runningBalance)
      ].join(','))
    ];
    const blob = new Blob(['\uFEFF', lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    try {
      const link = document.createElement('a');
      link.href = url;
      link.download = `Supplier-Statement-${data.supplier.code.replace(/[^a-zA-Z0-9_-]/g, '_')}-${data.dateTo}.csv`;
      document.body.appendChild(link);
      try { link.click(); } finally { link.remove(); }
    } finally {
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  }

  private renderPrintPreview(preview: Window, data: SupplierStatementDetails, companyName: string): void {
    const doc = preview.document;
    doc.title = 'Supplier Statement';
    doc.documentElement.lang = 'en';

    const style = doc.createElement('style');
    style.textContent = `
      @page {
        size: A4 landscape;
        margin: 12mm 12mm 17mm;
        @bottom-left {
          content: "Supplier Statement";
          font: 9pt Arial, sans-serif;
          color: #596579;
        }
        @bottom-right {
          content: "Page " counter(page) " of " counter(pages);
          font: 9pt Arial, sans-serif;
          color: #596579;
        }
      }
      * { box-sizing: border-box; }
      body {
        margin: 0;
        background: #f3f5f8;
        color: #172033;
        font: 11pt Arial, sans-serif;
        line-height: 1.45;
      }
      .toolbar {
        max-width: 1180px;
        margin: 0 auto;
        padding: 18px 24px;
        display: flex;
        align-items: center;
        justify-content: flex-end;
      }
      button {
        border: 1px solid #2563eb;
        border-radius: 8px;
        padding: 10px 16px;
        background: #2563eb;
        color: #fff;
        cursor: pointer;
        font: inherit;
        font-weight: 600;
      }
      button:hover { background: #1d4ed8; }
      button:focus-visible { outline: 2px solid #2563eb; outline-offset: 3px; }
      .statement-document {
        max-width: 1180px;
        min-height: 550px;
        margin: 0 auto 24px;
        padding: 32px;
        background: #fff;
        border: 1px solid #e4e8ee;
        border-radius: 12px;
        box-shadow: 0 2px 6px rgba(16, 24, 40, .04);
      }
      .heading {
        display: flex;
        justify-content: space-between;
        align-items: flex-start;
        gap: 24px;
        padding-bottom: 15px;
        border-bottom: 2px solid #172033;
        break-inside: avoid;
      }
      h1 { margin: 0 0 4px; font-size: 20pt; line-height: 1.2; }
      h2 { margin: 0; font-size: 14pt; line-height: 1.3; }
      h3 { margin: 0 0 6px; font-size: 11pt; }
      p { margin: 0; overflow-wrap: anywhere; }
      .report-meta { min-width: 190px; text-align: right; font-size: 9pt; color: #596579; }
      .report-meta p + p { margin-top: 4px; }
      .statement-identity {
        display: grid;
        grid-template-columns: minmax(0, 1.4fr) minmax(0, 1fr);
        gap: 20px;
        padding: 15px 0;
        border-bottom: 1px solid #d9dee7;
        break-inside: avoid;
      }
      .label { font-size: 9pt; color: #596579; }
      .supplier-name { font-size: 12pt; font-weight: 700; margin: 4px 0; overflow-wrap: anywhere; }
      .statement-value { font-weight: 600; margin: 4px 0; }
      .summary {
        display: grid;
        grid-template-columns: repeat(4, minmax(0, 1fr));
        gap: 10px;
        margin: 16px 0 12px;
        break-inside: avoid;
      }
      .balance {
        border: 1px solid #d9dee7;
        border-radius: 6px;
        padding: 10px;
        min-width: 0;
      }
      .balance strong {
        display: block;
        margin-top: 4px;
        font-size: 13pt;
        line-height: 1.3;
        overflow-wrap: anywhere;
        font-variant-numeric: tabular-nums;
      }
      .balance--closing { border-color: #8099bf; background: #eff6ff; }
      .balance--closing strong { color: #1d4ed8; }
      .balance-status { margin-top: 4px; font-size: 9pt; }
      .report-note { color: #596579; font-size: 9pt; margin: 0 0 16px; }
      .table-scroll { overflow-x: auto; }
      table { width: 100%; table-layout: fixed; border-collapse: collapse; font-size: 9.5pt; }
      .col-date { width: 11%; }
      .col-reference { width: 28%; }
      .col-type { width: 13%; }
      .col-branch { width: 10%; }
      .col-amount { width: 12.666%; }
      thead { display: table-header-group; }
      th, td {
        border-bottom: 1px solid #d9dee7;
        padding: 8px 6px;
        text-align: left;
        vertical-align: top;
        overflow-wrap: anywhere;
      }
      th {
        background: #f1f4f8;
        border-top: 1px solid #d9dee7;
        border-bottom: 1px solid #b9c4d2;
        font-size: 9pt;
        font-weight: 700;
        color: #344054;
      }
      tr { break-inside: avoid; }
      .amount { text-align: right; font-variant-numeric: tabular-nums; }
      .reference { font-weight: 600; }
      .entry-description { margin-top: 3px; font-size: 9pt; color: #596579; white-space: pre-wrap; }
      .empty { padding: 20px 8px; text-align: center; color: #596579; }
      .report-footer {
        display: flex;
        justify-content: space-between;
        flex-wrap: wrap;
        gap: 8px 20px;
        padding-top: 12px;
        margin-top: 12px;
        border-top: 1px solid #d9dee7;
        font-size: 9pt;
        break-inside: avoid;
      }
      .report-footer strong { font-variant-numeric: tabular-nums; }
      @media screen {
        table { min-width: 850px; }
        @media (max-width: 700px) {
          .toolbar { padding: 12px; }
          .statement-document { margin: 0 10px 16px; padding: 16px; }
          .heading, .report-footer { flex-direction: column; }
          .report-meta { text-align: left; min-width: 0; }
          .statement-identity { grid-template-columns: minmax(0, 1fr); gap: 10px; }
          .summary { grid-template-columns: repeat(2, minmax(0, 1fr)); }
        }
        @media (max-width: 400px) {
          .summary { grid-template-columns: minmax(0, 1fr); }
        }
      }
      @media print {
        body { background: #fff; }
        .toolbar { display: none; }
        .statement-document { max-width: none; min-height: 0; margin: 0; padding: 0; border: 0; border-radius: 0; box-shadow: none; }
        .table-scroll { overflow: visible; }
        .balance--closing { background: #fff; border-color: #667085; }
        .balance--closing strong { color: #172033; }
        h3 { break-after: avoid; }
      }
    `;
    doc.head.appendChild(style);
    doc.body.replaceChildren();

    // Use textContent for all names, references and descriptions from the API.
    const make = (tag: string, value: string, parent: HTMLElement, className = ''): HTMLElement => {
      const element = doc.createElement(tag);
      element.textContent = value;
      if (className) element.className = className;
      parent.appendChild(element);
      return element;
    };
    const format = new Intl.NumberFormat('en-BD', { minimumFractionDigits: 2, maximumFractionDigits: 4 });
    const dateFormat = new Intl.DateTimeFormat('en-GB', {
      day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC'
    });
    const date = (value: string): string => {
      const parsed = new Date(value + 'T00:00:00Z');
      return Number.isNaN(parsed.getTime()) ? value : dateFormat.format(parsed);
    };
    const amount = (value: number): string => {
      if (!Number.isFinite(value)) throw new Error('Invalid financial amount');
      return format.format(value);
    };
    const balanceStatus = data.closingBalance > 0
      ? 'Payable to supplier' : data.closingBalance < 0 ? 'Advance / recoverable' : 'Settled';

    const toolbar = make('div', '', doc.body, 'toolbar');
    const printButton = make('button', 'Print / Save PDF', toolbar);
    printButton.setAttribute('type', 'button');
    printButton.addEventListener('click', () => preview.print());

    const report = make('main', '', doc.body, 'statement-document');
    const header = make('header', '', report, 'heading');
    const title = make('div', '', header);
    make('h1', companyName, title);
    make('h2', 'Supplier Statement', title);
    const meta = make('div', '', header, 'report-meta');
    make('p', 'Company-wide account', meta);
    make('p', 'Business date: ' + date(data.businessDate), meta);
    const generated = new Intl.DateTimeFormat('en-GB', {
      day: '2-digit', month: 'short', year: 'numeric',
      hour: '2-digit', minute: '2-digit', timeZoneName: 'short'
    }).format(new Date());
    make('p', 'Generated: ' + generated, meta);

    const identity = make('section', '', report, 'statement-identity');
    const supplier = make('div', '', identity);
    make('p', 'Supplier', supplier, 'label');
    make('p', data.supplier.name, supplier, 'supplier-name');
    make('p', 'Supplier code: ' + data.supplier.code, supplier, 'label');
    const period = make('div', '', identity);
    make('p', 'Statement period', period, 'label');
    make('p', date(data.dateFrom) + ' – ' + date(data.dateTo), period, 'statement-value');
    make('p', 'Currency: ' + data.currencyCode, period, 'label');

    const summary = make('section', '', report, 'summary');
    summary.setAttribute('aria-label', 'Account balance summary');
    for (const [label, value] of [
      ['Opening balance', data.openingBalance], ['Total debit', data.totalDebit],
      ['Total credit', data.totalCredit], ['Closing balance', data.closingBalance]
    ] as const) {
      const closing = label === 'Closing balance';
      const card = make('div', '', summary, closing ? 'balance balance--closing' : 'balance');
      make('p', label, card, 'label');
      make('strong', data.currencyCode + ' ' + amount(value), card);
      if (closing) make('p', balanceStatus, card, 'balance-status');
    }
    make('p', 'Credit increases supplier payable; debit reduces it. A negative balance represents an advance or recoverable amount.', report, 'report-note');

    make('h3', 'Statement transactions', report);
    const tableScroll = make('div', '', report, 'table-scroll');
    const table = make('table', '', tableScroll);
    table.setAttribute('aria-label', 'Supplier statement transactions');
    const columns = make('colgroup', '', table);
    for (const name of ['date', 'reference', 'type', 'branch', 'amount', 'amount', 'amount']) {
      make('col', '', columns, 'col-' + name);
    }
    const thead = make('thead', '', table);
    const headings = make('tr', '', thead);
    ['Date', 'Reference / Description', 'Type', 'Branch', 'Debit', 'Credit', 'Balance'].forEach((label, index) => {
      const th = make('th', label, headings, index >= 4 ? 'amount' : '');
      th.setAttribute('scope', 'col');
    });
    const tbody = make('tbody', '', table);
    for (const entry of data.items) {
      const row = make('tr', '', tbody);
      make('td', date(entry.businessDate), row);
      const reference = make('td', '', row);
      make('p', entry.referenceNumber, reference, 'reference');
      if (entry.description) make('p', entry.description, reference, 'entry-description');
      make('td', this.entryTypeLabel(entry.entryType), row);
      make('td', entry.branchName ?? 'Company', row);
      make('td', amount(entry.debitAmount), row, 'amount');
      make('td', amount(entry.creditAmount), row, 'amount');
      const balance = make('td', '', row, 'amount');
      make('strong', amount(entry.runningBalance), balance);
    }
    if (!data.items.length) {
      const row = make('tr', '', tbody);
      const cell = doc.createElement('td');
      cell.colSpan = 7;
      cell.className = 'empty';
      cell.textContent = 'No transactions in this period.';
      row.appendChild(cell);
    }

    const footer = make('footer', '', report, 'report-footer');
    make('p', data.totalCount + (data.totalCount === 1 ? ' transaction' : ' transactions'), footer);
    make('strong', 'Closing balance: ' + data.currencyCode + ' ' + amount(data.closingBalance) + ' · ' + balanceStatus, footer);
    preview.focus();
  }

  // Guard asynchronous operations against session or workspace changes.
  private getScope(): RequestScope | null {
    const scope = this.scope;
    return scope && this.isCurrentScope(scope) ? scope : null;
  }

  private isCurrentScope(scope: RequestScope): boolean {
    return this.scope === scope && this.companyId() === scope.companyId &&
      this.auth.getSessionGeneration() === scope.sessionGeneration && this.auth.hasSessionIdentity() &&
      this.workspaceContext.isInitialized() && this.permissionStatus() === 'ready' &&
      this.canView() && this.permissionSignature() === scope.permissions;
  }

  private run<T>(scope: RequestScope, operation: Observable<T>, next: (result: T) => void,
    exportOperation = false, printWindow: Window | null = null): void {
    this.cancelRequest();
    this.pendingPrintWindow = printWindow;
    const version = this.requestVersion;
    this.loading.set(!exportOperation);
    this.exporting.set(exportOperation);
    if (!exportOperation) this.loadFailed.set(false);
    this.statementFilters.disable({ emitEvent: false });
    const current = () => version === this.requestVersion && this.isCurrentScope(scope);
    this.request = operation.pipe(takeUntilDestroyed(this.destroyRef), finalize(() => {
      if (current()) {
        this.loading.set(false);
        this.exporting.set(false);
        this.statementFilters.enable({ emitEvent: false });
        this.closePendingPrintWindow();
      }
    })).subscribe({
      next: result => { if (current()) next(result); },
      error: (error: HttpErrorResponse) => {
        if (!current()) return;
        if (!exportOperation) this.loadFailed.set(true);
        this.notificationService.error(this.errorMessage(error), { title: 'Supplier statements' });
      }
    });
  }

  private closePendingPrintWindow(): void {
    if (this.pendingPrintWindow && !this.pendingPrintWindow.closed) this.pendingPrintWindow.close();
    this.pendingPrintWindow = null;
  }

  private cancelRequest(): void {
    this.requestVersion++;
    this.request?.unsubscribe();
    this.request = null;
    this.closePendingPrintWindow();
    this.loading.set(false);
    this.exporting.set(false);
  }

  private resetWorkspace(): void {
    this.scope = null;
    this.cancelRequest();
    this.activeView.set('directory');
    this.search.set('');
    this.appliedSearch = '';
    this.directoryPage = 1;
    this.pageSize.set(20);
    this.supplierPage.set(null);
    this.selectedSupplier.set(null);
    this.statement.set(null);
    this.businessDate.set('');
    this.currencies.set([]);
    this.loadFailed.set(false);
    this.statementFilters.enable({ emitEvent: false });
    this.statementFilters.reset();
    this.appliedQuery = { pageNumber: 1, pageSize: 20 };
  }

  private errorMessage(error: HttpErrorResponse): string {
    if (error.error?.code === 'session_refreshed_retry') return 'Your session has been refreshed. Review and try again.';
    if (error.error?.code === 'session_refresh_unavailable') return 'Unable to refresh your session. Check your connection and try again.';
    if (error.status === 0) return 'Unable to connect to the server. Check your connection.';
    if (error.status === 401) return 'Your session could not be authorized. Sign in again if needed.';
    if (error.status === 403) return 'You do not have permission for this action.';
    if ([400, 404, 409].includes(error.status) && typeof error.error?.message === 'string') return error.error.message;
    return 'Unable to complete the request. Refresh and try again.';
  }
}