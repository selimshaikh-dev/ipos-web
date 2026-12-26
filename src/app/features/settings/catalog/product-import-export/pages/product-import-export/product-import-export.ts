import { A11yModule } from '@angular/cdk/a11y';
import { DatePipe, DecimalPipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import {
  Component, DestroyRef, WritableSignal, computed, effect, inject, signal, untracked
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Observable, Subject, Subscription, debounceTime, finalize, timer } from 'rxjs';

import {
  ProductImportBatch, ProductImportBatchDetails, ProductImportBatchStatus,
  ProductImportBatchStatusName, ProductImportMode, ProductImportRow,
  ProductImportRowStatus, ProductImportRowStatusName, ResolveProductImportRowRequest
} from '../../models/product-import-export.model';
import { ProductImportExportService } from '../../service/product-import-export.service';
import { Product } from '../../../products/models/product.model';
import { ProductVariant } from '../../../products/models/product-variant.model';
import { ProductService } from '../../../products/service/product.service';
import { ProductVariantService } from '../../../products/service/product-variant.service';
import { AuthService } from '../../../../../../core/auth/services/auth.service';
import { NotificationService } from '../../../../../../core/notifications/notification.service';
import { WorkspaceContextService } from '../../../../../../core/workspace/services/workspace-context.service';
import { EffectivePermissionService } from '../../../../../../core/authorization/effective-permission.service';
import { PermissionCodes } from '../../../../../../core/authorization/permission-registry';

type ImportView = 'history' | 'export';
type ImportDialog = 'upload' | 'confirm' | 'cancel' | 'resolve';
type ResolutionAction = 'match' | 'create' | 'exclude';

interface RequestScope {
  companyId: number;
  sessionGeneration: number;
  permissionSignature: string;
}

interface RequestSlot {
  version: number;
  subscription: Subscription | null;
}

interface PagedResult<T> {
  items: T[];
  pageNumber: number;
  pageSize: number;
  totalCount: number;
  totalPages: number;
}

interface PageState<T> extends PagedResult<T> {
  loading: boolean;
  failed: boolean;
}

function emptyPage<T>(pageSize = 20): PageState<T> {
  return {
    items: [], pageNumber: 1, pageSize, totalCount: 0, totalPages: 0,
    loading: false, failed: false
  };
}

function requestSlot(): RequestSlot {
  return { version: 0, subscription: null };
}

const BATCH_STATUSES: readonly ProductImportBatchStatusName[] = [
  'Uploaded', 'Validating', 'ValidationFailed', 'ReadyForConfirmation',
  'Queued', 'Processing', 'Completed', 'PartiallyCompleted', 'Failed', 'Cancelled'
];

const ROW_STATUSES: readonly ProductImportRowStatusName[] = [
  'Pending', 'Valid', 'Invalid', 'RequiresReview', 'Processing', 'Succeeded', 'Failed', 'Skipped'
];

const BATCH_LABELS: Record<ProductImportBatchStatusName, string> = {
  Uploaded: 'Uploaded',
  Validating: 'Validating',
  ValidationFailed: 'Needs correction',
  ReadyForConfirmation: 'Ready for review',
  Queued: 'Queued',
  Processing: 'Importing',
  Completed: 'Completed',
  PartiallyCompleted: 'Completed with issues',
  Failed: 'Failed',
  Cancelled: 'Cancelled'
};

const ROW_LABELS: Record<ProductImportRowStatusName, string> = {
  Pending: 'Pending',
  Valid: 'Ready',
  Invalid: 'Needs correction',
  RequiresReview: 'Needs review',
  Processing: 'Importing',
  Succeeded: 'Imported',
  Failed: 'Failed',
  Skipped: 'Skipped'
};

const MAX_FILE_BYTES = 25 * 1024 * 1024;
const MAX_EXPORT_ROWS = 10000;

@Component({
  selector: 'app-product-import-export',
  standalone: true,
  imports: [DatePipe, DecimalPipe, A11yModule],
  templateUrl: './product-import-export.html',
  styleUrl: './product-import-export.scss'
})
export class ProductImportExport {

  // =========================================================
  // Dependencies
  // =========================================================

  private readonly service = inject(ProductImportExportService);
  private readonly products = inject(ProductService);
  private readonly variants = inject(ProductVariantService);
  private readonly notification = inject(NotificationService);
  private readonly workspace = inject(WorkspaceContextService);
  private readonly permissions = inject(EffectivePermissionService);
  private readonly auth = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);

  // =========================================================
  // Workspace and Authorization
  // =========================================================

  readonly companyId = this.workspace.companyId;
  readonly companyDisplayName = this.workspace.companyDisplayName;
  readonly permissionStatus = this.permissions.companyStatus;

  readonly canView = computed(() =>
    this.permissions.hasCompanyPermission(PermissionCodes.productImportExport.view));
  readonly canViewCatalog = computed(() =>
    this.permissions.hasCompanyPermission(PermissionCodes.products.view) &&
    this.permissions.hasCompanyPermission(PermissionCodes.productVariants.view));
  readonly canImport = computed(() => this.canView() && this.canViewCatalog() &&
    this.permissions.hasCompanyPermission(PermissionCodes.productImportExport.import));
  readonly canConfirm = computed(() => this.canImport() &&
    this.permissions.hasCompanyPermission(PermissionCodes.productImportExport.confirm));
  readonly canCancel = computed(() => this.canView() &&
    this.permissions.hasCompanyPermission(PermissionCodes.productImportExport.cancel));
  readonly canExportErrors = computed(() => this.canView() && this.canViewCatalog() &&
    this.permissions.hasCompanyPermission(PermissionCodes.productImportExport.export));
  readonly canExport = computed(() => this.canExportErrors() &&
    this.permissions.hasCompanyPermission(PermissionCodes.productPricing.view));
  readonly canViewCost = computed(() => this.canExport() &&
    this.permissions.hasCompanyPermission(PermissionCodes.productPricing.costView));
  readonly canCreateProduct = computed(() => this.canImport() &&
    this.permissions.hasCompanyPermission(PermissionCodes.products.create) &&
    this.permissions.hasCompanyPermission(PermissionCodes.productVariants.create));

  private readonly permissionSignature = computed(() => [
    this.canView(), this.canViewCatalog(), this.canImport(), this.canConfirm(),
    this.canCancel(), this.canExportErrors(), this.canExport(), this.canViewCost(),
    this.canCreateProduct()
  ].join(':'));

  private readonly scope = signal<RequestScope | null>(null);

  // =========================================================
  // Directory and Import Details
  // =========================================================

  readonly activeView = signal<ImportView>('history');
  readonly pageSizeOptions = [10, 20, 50, 100] as const;
  readonly batchStatusOptions = BATCH_STATUSES.map(status => ({ value: status, label: BATCH_LABELS[status] }));
  readonly rowStatusOptions = ROW_STATUSES.map(status => ({ value: status, label: ROW_LABELS[status] }));

  readonly batches = signal<PageState<ProductImportBatch>>(emptyPage());
  readonly batchSearch = signal('');
  readonly batchFilter = signal<ProductImportBatchStatusName | null>(null);
  readonly selectedBatch = signal<ProductImportBatch | null>(null);
  readonly batchDetails = signal<ProductImportBatchDetails | null>(null);
  readonly detailLoading = signal(false);
  readonly detailFailed = signal(false);
  readonly rows = signal<PageState<ProductImportRow>>(emptyPage());
  readonly rowFilter = signal<ProductImportRowStatusName | null>(null);
  readonly isSaving = signal(false);
  readonly isDownloading = signal(false);

  readonly progress = computed(() => {
    const batch = this.selectedBatch();
    if (!batch || batch.totalRows <= 0) return 0;
    return Math.min(100, Math.round(
      (batch.succeededRows + batch.failedRows + batch.skippedRows) * 100 / batch.totalRows));
  });

  readonly isProcessing = computed(() => {
    const status = this.batchStatus(this.selectedBatch()?.status);
    return status === 'Queued' || status === 'Processing';
  });

  readonly canValidateBatch = computed(() => this.canImport() &&
    ['Uploaded', 'ValidationFailed', 'ReadyForConfirmation'].includes(
      this.batchStatus(this.selectedBatch()?.status) ?? ''));

  readonly canConfirmBatch = computed(() => {
    const batch = this.selectedBatch();
    return !!batch && this.canConfirm() && this.batchStatus(batch.status) === 'ReadyForConfirmation' &&
      batch.validRows > 0 && batch.requiresReviewRows === 0;
  });

  readonly canCancelBatch = computed(() => this.canCancel() &&
    ['Uploaded', 'ValidationFailed', 'ReadyForConfirmation', 'Queued'].includes(
      this.batchStatus(this.selectedBatch()?.status) ?? ''));

  // =========================================================
  // Upload, Confirmation and Row Resolution
  // =========================================================

  readonly dialog = signal<ImportDialog | null>(null);
  readonly selectedFile = signal<File | null>(null);
  readonly uploadMode = signal<ProductImportMode>(1);
  readonly importModes: readonly { value: ProductImportMode; label: string; description: string }[] = [
    { value: 1, label: 'Add new products', description: 'Create new products or variants without updating existing variants.' },
    { value: 2, label: 'Update existing products', description: 'Only update matching products and variants.' },
    { value: 3, label: 'Add and update products', description: 'Add new products and update confirmed existing matches.' }
  ];
  readonly acceptInvalidRows = signal(false);
  readonly dialogError = signal('');
  readonly reviewingRow = signal<ProductImportRow | null>(null);
  readonly reviewAction = signal<ResolutionAction>('match');
  readonly reviewReason = signal('');
  readonly productSearch = signal('');
  readonly productLookup = signal<PageState<Product>>(emptyPage());
  readonly selectedProduct = signal<Product | null>(null);
  readonly selectedVariant = signal<ProductVariant | null>(null);
  readonly variantSearch = signal('');
  readonly variantLookup = signal<PageState<ProductVariant>>(emptyPage());

  readonly canChooseNewProduct = computed(() =>
    this.canCreateProduct() && this.modeNumber(this.selectedBatch()?.importMode) !== 2 &&
    this.rowStatus(this.reviewingRow()?.status) === 'RequiresReview');

  readonly canSaveResolution = computed(() => {
    const row = this.reviewingRow();
    const reason = this.reviewReason().trim();
    if (!row || !this.canImport() || this.isSaving() || this.detailLoading() ||
        !reason || reason.length > 500 ||
        this.batchStatus(this.selectedBatch()?.status) !== 'ReadyForConfirmation') return false;
    const status = this.rowStatus(row.status);
    if (this.reviewAction() === 'exclude') return status === 'RequiresReview' || status === 'Valid';
    if (status !== 'RequiresReview') return false;
    if (this.reviewAction() === 'create') return this.canChooseNewProduct();
    return !!this.selectedProduct() && !this.productLookup().loading && !this.variantLookup().loading;
  });

  // =========================================================
  // Export Products (bounded pages)
  // =========================================================

  readonly includeCostPrice = signal(false);
  readonly exportCursor = signal<number | null>(0);
  readonly exportFiles = signal(0);
  readonly exportPageSize = MAX_EXPORT_ROWS;

  // =========================================================
  // Request Management
  // =========================================================

  private readonly batchRequest = requestSlot();
  private readonly detailRequest = requestSlot();
  private readonly rowRequest = requestSlot();
  private readonly productRequest = requestSlot();
  private readonly variantRequest = requestSlot();
  private readonly mutationRequest = requestSlot();
  private readonly downloadRequest = requestSlot();
  private readonly batchSearchInput = new Subject<{ scope: RequestScope; version: number }>();
  private readonly productSearchInput = new Subject<{ scope: RequestScope; version: number }>();
  private readonly variantSearchInput = new Subject<{ scope: RequestScope; version: number }>();
  private batchSearchVersion = 0;
  private productSearchVersion = 0;
  private variantSearchVersion = 0;

  constructor() {
    this.batchSearchInput.pipe(debounceTime(300), takeUntilDestroyed(this.destroyRef))
      .subscribe(({ scope, version }) => {
        if (this.isCurrent(scope) && version === this.batchSearchVersion) this.loadBatches(1);
      });
    this.productSearchInput.pipe(debounceTime(300), takeUntilDestroyed(this.destroyRef))
      .subscribe(({ scope, version }) => {
        if (this.isCurrent(scope) && version === this.productSearchVersion &&
            this.dialog() === 'resolve' && this.reviewAction() === 'match') this.loadProducts(1);
      });
    this.variantSearchInput.pipe(debounceTime(300), takeUntilDestroyed(this.destroyRef))
      .subscribe(({ scope, version }) => {
        if (this.isCurrent(scope) && version === this.variantSearchVersion &&
            this.dialog() === 'resolve' && this.selectedProduct()) this.loadVariants(1);
      });

    effect(() => {
      const companyId = this.companyId();
      const sessionGeneration = this.auth.sessionGenerationSignal();
      const initialized = this.workspace.isInitialized();
      const authenticated = this.auth.isAuthenticated();
      const status = this.permissionStatus();
      const signature = this.permissionSignature();
      const canView = this.canView();

      untracked(() => {
        this.resetWorkspace();
        if (!initialized || !authenticated || !canView || status !== 'ready' ||
            companyId === null || !Number.isSafeInteger(companyId) || companyId <= 0) return;
        this.scope.set({ companyId, sessionGeneration, permissionSignature: signature });
        this.loadBatches(1);
      });
    });

    timer(5000, 5000).pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => {
      if (!this.getScope() || this.isSaving() || this.dialog() !== null) return;
      const selected = this.selectedBatch();
      if (selected && this.isProcessing() && !this.detailLoading() &&
          !this.detailRequest.subscription) {
        this.loadDetails(true);
      } else if (!selected && this.activeView() === 'history' && !this.batches().loading &&
        this.batches().items.some(b => ['Queued', 'Processing'].includes(this.batchStatus(b.status) ?? ''))) {
        this.loadBatches(this.batches().pageNumber);
      }
    });

    this.destroyRef.onDestroy(() => this.resetWorkspace());
  }

  hasCurrentAccess(): boolean { return this.getScope() !== null; }
  refreshPermissions(): void { this.permissions.refresh(); }

  // =========================================================
  // Display Helpers
  // =========================================================

  batchStatus(value: ProductImportBatchStatus | undefined): ProductImportBatchStatusName | null {
    if (typeof value === 'number') return BATCH_STATUSES[value - 1] ?? null;
    return value && BATCH_STATUSES.includes(value) ? value : null;
  }

  rowStatus(value: ProductImportRowStatus | undefined): ProductImportRowStatusName | null {
    if (typeof value === 'number') return ROW_STATUSES[value - 1] ?? null;
    return value && ROW_STATUSES.includes(value) ? value : null;
  }

  batchLabel(value: ProductImportBatchStatus): string {
    const status = this.batchStatus(value);
    return status ? BATCH_LABELS[status] : 'Unknown status';
  }

  rowLabel(value: ProductImportRowStatus): string {
    const status = this.rowStatus(value);
    return status ? ROW_LABELS[status] : 'Unknown status';
  }

  modeNumber(value: ProductImportBatch['importMode'] | undefined): ProductImportMode | null {
    switch (value) {
      case 1: case 'CreateOnly': return 1;
      case 2: case 'UpdateOnly': return 2;
      case 3: case 'CreateAndUpdate': return 3;
      default: return null;
    }
  }

  modeLabel(value: ProductImportBatch['importMode']): string {
    return this.importModes.find(mode => mode.value === this.modeNumber(value))?.label ?? 'Unknown mode';
  }

  statusTone(status: string | null): string {
    if (['Completed', 'Valid', 'Succeeded'].includes(status ?? '')) return 'success';
    if (['Failed', 'Invalid', 'ValidationFailed'].includes(status ?? '')) return 'danger';
    if (['RequiresReview', 'PartiallyCompleted', 'ReadyForConfirmation'].includes(status ?? '')) return 'warning';
    if (['Processing', 'Queued', 'Validating'].includes(status ?? '')) return 'info';
    return 'neutral';
  }

  fileSize(bytes: number): string {
    return bytes >= 1024 * 1024
      ? `${(bytes / (1024 * 1024)).toFixed(1)} MB`
      : `${Math.max(1, Math.ceil(bytes / 1024))} KB`;
  }

  pageStart<T>(page: PageState<T>): number {
    return page.totalCount ? (page.pageNumber - 1) * page.pageSize + 1 : 0;
  }

  pageEnd<T>(page: PageState<T>): number {
    return Math.min(page.totalCount, page.pageNumber * page.pageSize);
  }

  // =========================================================
  // Directory Navigation
  // =========================================================

  showView(view: ImportView): void {
    if (!this.getScope() || this.isSaving() || this.isDownloading() || this.dialog() ||
        (view === 'export' && !this.canExport())) return;
    this.closeBatch();
    this.activeView.set(view);
    if (view === 'history') this.loadBatches(1);
  }

  refresh(): void {
    if (!this.getScope() || this.isSaving() || this.dialog()) return;
    if (this.selectedBatch()) this.loadDetails();
    else if (this.activeView() === 'history') this.loadBatches(this.batches().pageNumber);
  }

  onBatchSearch(value: string): void {
    const scope = this.getScope();
    if (!scope) return;
    this.batchSearch.set(value);
    this.cancel(this.batchRequest);
    this.batches.update(page => ({ ...page, items: [], loading: true, failed: false }));
    this.batchSearchInput.next({ scope, version: ++this.batchSearchVersion });
  }

  setBatchFilter(value: string): void {
    this.batchFilter.set(BATCH_STATUSES.find(status => status === value) ?? null);
    this.loadBatches(1);
  }

  clearBatchFilters(): void {
    this.batchSearch.set('');
    this.batchFilter.set(null);
    this.loadBatches(1);
  }

  setBatchPageSize(value: string): void {
    const size = Number(value);
    if (![10, 20, 50, 100].includes(size)) return;
    this.batches.update(page => ({ ...page, pageSize: size }));
    this.loadBatches(1);
  }

  loadBatches(pageNumber = 1): void {
    const scope = this.getScope();
    if (!scope || pageNumber < 1) return;
    ++this.batchSearchVersion;
    const pageSize = this.batches().pageSize;
    this.readPage(this.batchRequest, scope, this.batches, pageNumber,
      this.service.getProductImportBatches(scope.companyId, {
        search: this.batchSearch().trim() || undefined,
        status: this.batchFilter() ?? undefined, pageNumber, pageSize
      }), 'Unable to load import history.');
  }

  openBatch(batch: ProductImportBatch): void {
    const scope = this.getScope();
    if (!scope || batch.companyId !== scope.companyId || this.isSaving() || this.dialog()) return;
    this.closeBatch();
    this.selectedBatch.set(batch);
    this.loadDetails();
  }

  closeBatch(): void {
    if (this.isSaving()) return;
    this.cancel(this.detailRequest);
    this.cancel(this.rowRequest);
    this.selectedBatch.set(null);
    this.batchDetails.set(null);
    this.detailLoading.set(false);
    this.detailFailed.set(false);
    this.rowFilter.set(null);
    this.rows.set(emptyPage());
  }

  loadDetails(silent = false): void {
    const scope = this.getScope();
    const selected = this.selectedBatch();
    if (!scope || !selected || this.isSaving()) return;
    const batchId = selected.id;
    this.detailLoading.set(!silent);
    this.detailFailed.set(false);
    this.run(this.detailRequest, scope,
      this.service.getProductImportBatchById(scope.companyId, batchId),
      result => {
        if (result.batch.id !== batchId || result.batch.companyId !== scope.companyId) {
          this.detailFailed.set(true);
          return;
        }
        const changed = this.selectedBatch()?.rowVersion !== result.batch.rowVersion;
        this.batchDetails.set(result);
        this.replaceBatch(result.batch);
        if (this.canViewCatalog() && (!silent || changed)) this.loadRows(this.rows().pageNumber);
      },
      () => {
        this.detailFailed.set(true);
        if (!silent) this.notification.error('Unable to refresh the import details.', { title: 'Product import' });
      },
      () => this.detailLoading.set(false));
  }

  setRowFilter(value: string): void {
    this.rowFilter.set(ROW_STATUSES.find(status => status === value) ?? null);
    this.loadRows(1);
  }

  setRowPageSize(value: string): void {
    const size = Number(value);
    if (![10, 20, 50, 100].includes(size)) return;
    this.rows.update(page => ({ ...page, pageSize: size }));
    this.loadRows(1);
  }

  loadRows(pageNumber = 1): void {
    const scope = this.getScope();
    const batch = this.selectedBatch();
    if (!scope || !batch || !this.canViewCatalog() || pageNumber < 1) return;
    const pageSize = this.rows().pageSize;
    this.readPage(this.rowRequest, scope, this.rows, pageNumber,
      this.service.getProductImportRows(scope.companyId, batch.id, {
        status: this.rowFilter() ?? undefined, pageNumber, pageSize
      }), 'Unable to load import rows.');
  }

  // =========================================================
  // Upload and Batch Actions
  // =========================================================

  openUpload(): void {
    if (!this.getScope() || !this.canImport() || this.isSaving() || this.isDownloading() || this.dialog()) return;
    this.selectedFile.set(null);
    this.uploadMode.set(1);
    this.dialogError.set('');
    this.dialog.set('upload');
  }

  setImportMode(value: string): void {
    const mode = Number(value);
    if (mode === 1 || mode === 2 || mode === 3) this.uploadMode.set(mode);
  }

  chooseFile(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.setFile(input.files?.[0] ?? null);
    input.value = '';
  }

  onFileDrop(event: DragEvent): void {
    event.preventDefault();
    if (this.dialog() === 'upload' && !this.isSaving()) this.setFile(event.dataTransfer?.files[0] ?? null);
  }

  onFileDragOver(event: DragEvent): void { event.preventDefault(); }

  setFile(file: File | null): void {
    this.selectedFile.set(null);
    this.dialogError.set('');
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.xlsx') || file.size <= 0 || file.size > MAX_FILE_BYTES) {
      this.dialogError.set('Choose a non-empty .xlsx Excel file up to 25 MB.');
      return;
    }
    this.selectedFile.set(file);
  }

  upload(): void {
    const scope = this.getScope();
    const file = this.selectedFile();
    if (!scope || !file || !this.canImport() || this.dialog() !== 'upload' || this.isSaving()) return;
    this.mutate(scope, this.service.uploadProductImport(scope.companyId, { file, importMode: this.uploadMode() }),
      'File uploaded. Validate it before importing.', result => {
        this.closeDialogInternal();
        this.activeView.set('history');
        this.selectedBatch.set(result);
        this.batchDetails.set(null);
        this.rowFilter.set(null);
        this.rows.set(emptyPage());
      });
  }

  validate(): void {
    const scope = this.getScope();
    const batch = this.selectedBatch();
    if (!scope || !batch || !this.canValidateBatch() || this.isSaving() || this.detailLoading() || this.dialog()) return;
    this.mutate(scope, this.service.validateProductImport(scope.companyId, batch.id, { rowVersion: batch.rowVersion }),
      'Validation finished. Review the results before confirming.');
  }

  openConfirm(): void {
    if (!this.getScope() || !this.canConfirmBatch() || this.isSaving() || this.detailLoading() || this.dialog()) return;
    this.dialogError.set('');
    this.acceptInvalidRows.set(false);
    this.dialog.set('confirm');
  }

  confirm(): void {
    const scope = this.getScope();
    const batch = this.selectedBatch();
    if (!scope || !batch || this.dialog() !== 'confirm' || !this.canConfirmBatch() ||
        this.isSaving() || (batch.invalidRows > 0 && !this.acceptInvalidRows())) return;
    this.mutate(scope, this.service.confirmProductImport(scope.companyId, batch.id, {
      rowVersion: batch.rowVersion, acceptInvalidRows: this.acceptInvalidRows()
    }), 'Import accepted. Follow its progress here.', () => this.closeDialogInternal());
  }

  openCancel(): void {
    if (!this.getScope() || !this.canCancelBatch() || this.isSaving() || this.detailLoading() || this.dialog()) return;
    this.dialogError.set('');
    this.dialog.set('cancel');
  }

  cancelBatch(): void {
    const scope = this.getScope();
    const batch = this.selectedBatch();
    if (!scope || !batch || this.dialog() !== 'cancel' || !this.canCancelBatch() || this.isSaving()) return;
    this.mutate(scope, this.service.cancelProductImport(scope.companyId, batch.id, { rowVersion: batch.rowVersion }),
      'Import batch cancelled.', () => this.closeDialogInternal());
  }

  closeDialog(): void { if (!this.isSaving()) this.closeDialogInternal(); }

  // =========================================================
  // Manual Resolution and Product Lookup
  // =========================================================

  canReviewRow(row: ProductImportRow): boolean {
    return this.canImport() && !this.isSaving() && !this.detailLoading() &&
      this.batchStatus(this.selectedBatch()?.status) === 'ReadyForConfirmation' &&
      ['Valid', 'RequiresReview'].includes(this.rowStatus(row.status) ?? '');
  }

  openResolution(row: ProductImportRow): void {
    if (!this.getScope() || !this.canReviewRow(row) || this.dialog()) return;
    this.resetLookup();
    this.reviewingRow.set(row);
    this.reviewAction.set(this.rowStatus(row.status) === 'Valid' ? 'exclude' : 'match');
    this.reviewReason.set('');
    this.dialogError.set('');
    this.dialog.set('resolve');
    if (this.reviewAction() === 'match') {
      this.productSearch.set(row.sourceProductName ?? row.matchedProductName ?? '');
      this.loadProducts(1);
    }
  }

  setReviewAction(action: ResolutionAction): void {
    if (this.dialog() !== 'resolve' || this.isSaving()) return;
    if (action === 'create' && !this.canChooseNewProduct()) return;
    if (action === 'match' && this.rowStatus(this.reviewingRow()?.status) !== 'RequiresReview') return;
    this.resetLookup();
    this.reviewAction.set(action);
    this.dialogError.set('');
    if (action === 'match') {
      this.productSearch.set(this.reviewingRow()?.sourceProductName ?? '');
      this.loadProducts(1);
    }
  }

  onProductSearch(value: string): void {
    const scope = this.getScope();
    if (!scope || this.dialog() !== 'resolve' || this.reviewAction() !== 'match') return;
    this.productSearch.set(value);
    this.clearProductSelection();
    this.cancel(this.productRequest);
    this.productLookup.update(page => ({ ...page, items: [], loading: true, failed: false }));
    this.productSearchInput.next({ scope, version: ++this.productSearchVersion });
  }

  loadProducts(pageNumber = 1): void {
    const scope = this.getScope();
    if (!scope || this.dialog() !== 'resolve' || this.reviewAction() !== 'match' ||
        !this.canViewCatalog() || pageNumber < 1) return;
    ++this.productSearchVersion;
    this.readPage(this.productRequest, scope, this.productLookup, pageNumber,
      this.products.getProducts(scope.companyId, {
        search: this.productSearch().trim() || undefined, isActive: true,
        sortBy: 'name', sortDirection: 'asc', pageNumber, pageSize: 20
      }), 'Unable to search for products.');
  }

  chooseProduct(product: Product): void {
    const scope = this.getScope();
    if (!scope || this.dialog() !== 'resolve' || this.reviewAction() !== 'match' ||
        !product.isActive || product.companyId !== scope.companyId || this.isSaving()) return;
    this.clearProductSelection();
    this.selectedProduct.set(product);
    this.loadVariants(1);
  }

  onVariantSearch(value: string): void {
    const scope = this.getScope();
    if (!scope || !this.selectedProduct() || this.dialog() !== 'resolve') return;
    this.variantSearch.set(value);
    this.selectedVariant.set(null);
    this.cancel(this.variantRequest);
    this.variantLookup.update(page => ({ ...page, items: [], loading: true, failed: false }));
    this.variantSearchInput.next({ scope, version: ++this.variantSearchVersion });
  }

  loadVariants(pageNumber = 1): void {
    const scope = this.getScope();
    const product = this.selectedProduct();
    if (!scope || !product || this.dialog() !== 'resolve' || !this.canViewCatalog() || pageNumber < 1) return;
    ++this.variantSearchVersion;
    this.readPage(this.variantRequest, scope, this.variantLookup, pageNumber,
      this.variants.getVariants(scope.companyId, product.id, {
        sku: this.variantSearch().trim() || undefined, isActive: true,
        pageNumber, pageSize: 20
      }), 'Unable to load product variants.');
  }

  chooseVariant(variant: ProductVariant | null): void {
    if (this.isSaving() || !this.selectedProduct() || this.dialog() !== 'resolve') return;
    if (variant && (!variant.isActive || variant.companyId !== this.companyId() ||
        variant.productId !== this.selectedProduct()?.id)) return;
    this.selectedVariant.set(variant);
  }

  saveResolution(): void {
    const scope = this.getScope();
    const batch = this.selectedBatch();
    const row = this.reviewingRow();
    if (!scope || !batch || !row || this.dialog() !== 'resolve' || !this.canSaveResolution()) return;
    const action = this.reviewAction();
    const request: ResolveProductImportRowRequest = {
      rowVersion: row.rowVersion,
      batchRowVersion: batch.rowVersion,
      reason: this.reviewReason().trim(),
      exclude: action === 'exclude',
      productId: action === 'match' ? this.selectedProduct()?.id ?? null : null,
      variantId: action === 'match' ? this.selectedVariant()?.id ?? null : null,
      createNew: action === 'create'
    };
    this.mutate(scope, this.service.resolveProductImportRow(scope.companyId, batch.id, row.id, request),
      action === 'exclude' ? 'Row excluded from this import.' : 'Row reviewed and validated.',
      () => this.closeDialogInternal());
  }

  // =========================================================
  // Excel Downloads
  // =========================================================

  downloadTemplate(): void {
    const scope = this.getScope();
    if (!scope || !this.canImport() || this.isDownloading()) return;
    this.download(scope, this.service.downloadProductImportTemplate(scope.companyId),
      'ProductImportTemplate.xlsx', 'Template downloaded.');
  }

  downloadErrors(): void {
    const scope = this.getScope();
    const batch = this.selectedBatch();
    if (!scope || !batch || !this.canExportErrors() || this.isDownloading()) return;
    this.download(scope, this.service.exportProductImportErrors(scope.companyId, batch.id),
      'ProductImportErrors.xlsx', 'Error report downloaded.');
  }

  changeCostPriceExport(value: boolean): void {
    if (this.isDownloading() || (value && !this.canViewCost())) return;
    this.includeCostPrice.set(value);
    this.resetExport();
  }

  resetExport(): void {
    if (this.isDownloading()) return;
    this.exportCursor.set(0);
    this.exportFiles.set(0);
  }

  exportProducts(): void {
    const scope = this.getScope();
    const cursor = this.exportCursor();
    if (!scope || cursor === null || !this.canExport() || this.isDownloading()) return;
    this.isDownloading.set(true);
    this.run(this.downloadRequest, scope,
      this.service.exportProducts(scope.companyId, {
        afterVariantId: cursor, pageSize: MAX_EXPORT_ROWS,
        includeCostPrice: this.canViewCost() && this.includeCostPrice()
      }),
      result => {
        this.saveFile(result.data, `Products-${String(this.exportFiles() + 1).padStart(3, '0')}.xlsx`);
        this.exportFiles.update(count => count + 1);
        this.exportCursor.set(result.nextVariantId);
        this.notification.success('Product export file downloaded.', { title: 'Product export' });
      },
      error => this.notifyError(error, 'Unable to export products. Try again.'),
      () => this.isDownloading.set(false));
  }

  // =========================================================
  // Request, Scope and State Utilities
  // =========================================================

  private readPage<T>(
    slot: RequestSlot, scope: RequestScope, state: WritableSignal<PageState<T>>,
    pageNumber: number, request: Observable<PagedResult<T>>, fallback: string
  ): void {
    state.update(page => ({ ...page, pageNumber, loading: true, failed: false }));
    this.run(slot, scope, request,
      response => state.set({
        ...response, pageNumber: response.totalCount === 0 ? 1 : response.pageNumber,
        loading: false, failed: false
      }),
      error => {
        state.update(page => ({ ...emptyPage<T>(page.pageSize), pageNumber, failed: true }));
        this.notifyError(error, fallback);
      },
      () => state.update(page => ({ ...page, loading: false })));
  }

  private mutate(
    scope: RequestScope, request: Observable<ProductImportBatch>,
    success: string, after?: (result: ProductImportBatch) => void
  ): void {
    const expectedBatchId = this.dialog() === 'upload' ? null : this.selectedBatch()?.id ?? null;
    this.isSaving.set(true);
    this.dialogError.set('');
    this.cancel(this.detailRequest);
    this.cancel(this.rowRequest);
    this.detailLoading.set(false);
    this.rows.update(page => ({ ...page, loading: false }));
    let refresh = false;

    this.run(this.mutationRequest, scope, request,
      result => {
        if (!result || result.companyId !== scope.companyId ||
          (expectedBatchId !== null && result.id !== expectedBatchId)) {
          this.notification.error('The server response could not be verified. Refresh the import history.', { title: 'Product import' });
          return;
        }
        this.replaceBatch(result);
        after?.(result);
        refresh = true;
        this.notification.success(success, { title: 'Product import' });
      },
      error => {
        const message = this.errorMessage(error, 'The operation could not be completed. Review the details and try again.');
        this.dialogError.set(message);
        this.notification.error(message, { title: 'Product import' });
        if (error instanceof HttpErrorResponse && error.status === 409) {
          this.closeDialogInternal();
          refresh = true;
        }
      },
      () => {
        this.isSaving.set(false);
        if (refresh) {
          this.loadBatches(this.batches().pageNumber);
          this.loadDetails();
        }
      });
  }

  private download(scope: RequestScope, request: Observable<Blob>, name: string, message: string): void {
    this.isDownloading.set(true);
    this.run(this.downloadRequest, scope, request,
      data => {
        if (!data.size) {
          this.notification.error('The server returned an empty file.', { title: 'Product import / export' });
          return;
        }
        this.saveFile(data, name);
        this.notification.success(message, { title: 'Product import / export' });
      },
      error => this.notifyError(error, 'Unable to download the file. Try again.'),
      () => this.isDownloading.set(false));
  }

  private saveFile(data: Blob, name: string): void {
    const url = URL.createObjectURL(data);
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    document.body.appendChild(link);
    try { link.click(); }
    finally {
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  }

  private replaceBatch(batch: ProductImportBatch): void {
    if (this.selectedBatch()?.id === batch.id || this.dialog() === 'upload') this.selectedBatch.set(batch);
    this.batches.update(page => ({
      ...page, items: page.items.map(item => item.id === batch.id ? batch : item)
    }));
  }

  private run<T>(
    slot: RequestSlot, scope: RequestScope, request: Observable<T>,
    next: (value: T) => void, error: (reason: unknown) => void, complete: () => void
  ): void {
    this.cancel(slot);
    const version = slot.version;
    const current = () => this.isCurrent(scope) && slot.version === version;
    slot.subscription = request.pipe(
      takeUntilDestroyed(this.destroyRef),
      finalize(() => {
        if (current()) {
          slot.subscription = null;
          complete();
        }
      })
    ).subscribe({
      next: value => { if (current()) next(value); },
      error: reason => { if (current()) error(reason); }
    });
  }

  private cancel(slot: RequestSlot): void {
    ++slot.version;
    slot.subscription?.unsubscribe();
    slot.subscription = null;
  }

  private resetLookup(): void {
    ++this.productSearchVersion;
    this.cancel(this.productRequest);
    this.productSearch.set('');
    this.productLookup.set(emptyPage());
    this.clearProductSelection();
  }

  private clearProductSelection(): void {
    ++this.variantSearchVersion;
    this.cancel(this.variantRequest);
    this.selectedProduct.set(null);
    this.selectedVariant.set(null);
    this.variantSearch.set('');
    this.variantLookup.set(emptyPage());
  }

  private closeDialogInternal(): void {
    this.dialog.set(null);
    this.dialogError.set('');
    this.selectedFile.set(null);
    this.reviewingRow.set(null);
    this.reviewReason.set('');
    this.acceptInvalidRows.set(false);
    this.resetLookup();
  }

  private resetWorkspace(): void {
    this.scope.set(null);
    for (const slot of [
      this.batchRequest, this.detailRequest, this.rowRequest, this.productRequest,
      this.variantRequest, this.mutationRequest, this.downloadRequest
    ]) this.cancel(slot);
    ++this.batchSearchVersion;
    this.isSaving.set(false);
    this.isDownloading.set(false);
    this.closeDialogInternal();
    this.closeBatch();
    this.batches.set(emptyPage());
    this.batchSearch.set('');
    this.batchFilter.set(null);
    this.activeView.set('history');
    this.includeCostPrice.set(false);
    this.resetExport();
  }

  private getScope(): RequestScope | null {
    const scope = this.scope();
    return scope && this.isCurrent(scope) ? scope : null;
  }

  private isCurrent(scope: RequestScope): boolean {
    return this.scope() === scope && this.companyId() === scope.companyId &&
      this.auth.getSessionGeneration() === scope.sessionGeneration &&
      this.auth.isAuthenticated() && this.workspace.isInitialized() &&
      this.permissionStatus() === 'ready' && this.canView() &&
      this.permissionSignature() === scope.permissionSignature;
  }

  private errorMessage(error: unknown, fallback: string): string {
    if (!(error instanceof HttpErrorResponse)) return fallback;
    if (error.status === 0) return 'Unable to connect. Check your connection before retrying.';
    if (error.status === 401 || error.status === 403) return 'You do not have permission for this action.';
    if (error.status === 404) return 'This import or product is no longer available. Refresh the page.';
    if (error.status === 409) return 'The import has changed. Review the refreshed data before retrying.';
    if (error.status === 400) {
      // Only known business-validation messages are shown verbatim.
      // Never surface arbitrary API exception bodies to users.
      const message: unknown = error.error?.message;
      const knownMessages = [
        'Choose an existing active category and unit of measure.',
        'Choose one existing active brand.',
        'A matching product already exists. Select it instead.',
        'Multiple products share this name. Select the correct product.',
        'Choose the correct variant by name, SKU or attributes.',
        'Selected variant conflicts with SKU or barcode.',
        'Attributes conflict with the selected variant.',
        'Another approved row already targets this variant.',
        'This row does not match the selected import mode.',
        'Selling price is required for a new variant.',
        'Change existing product units through Product Management.',
        'Changing existing SKU or barcode is not supported in bulk import.',
        'The batch is not ready for confirmation.',
        'Confirm that invalid rows will be skipped.',
        'The uploaded workbook cannot be read. Upload a valid template again.'
      ];
      if (typeof message === 'string' && knownMessages.includes(message)) return message;
      return 'The request could not be accepted. Check the file, selected product and current import status.';
    }
    return fallback;
  }

  private notifyError(error: unknown, fallback: string): void {
    this.notification.error(this.errorMessage(error, fallback), { title: 'Product import / export' });
  }
}