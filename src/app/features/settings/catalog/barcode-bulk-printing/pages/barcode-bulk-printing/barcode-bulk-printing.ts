import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  ViewChild,
  computed,
  effect,
  inject,
  signal,
  untracked
} from '@angular/core';

import { DecimalPipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  FormBuilder,
  ReactiveFormsModule,
  Validators
} from '@angular/forms';

import {
  EMPTY,
  Subject,
  Subscription,
  debounceTime,
  expand,
  finalize,
  reduce
} from 'rxjs';

import {
  DEFAULT_PRODUCT_LABEL_CONTENT,
  DEFAULT_PRODUCT_LABEL_LAYOUT,
  PRODUCT_LABEL_LIMITS,
  PRODUCT_LABEL_READINESS_OPTIONS,
  ProductLabelBarcodeFormat,
  ProductLabelOperation,
  ProductLabelReadinessStatus,
  isPrintableProductLabel
} from '../../../barcodes-labels/models/product-label.model';

import type {
  PrintableProductLabel,
  ProductLabel,
  ProductLabelContentOptions,
  ProductLabelLayoutOptions,
  ProductLabelListQuery,
  ProductLabelPrinterDpi
} from '../../../barcodes-labels/models/product-label.model';

import {
  ProductLabelPrintService
} from '../../../barcodes-labels/service/product-label-print.service';

import {
  ProductCategoryService
} from '../../../product-categories/service/product-category.service';

import {
  ProductBrandService
} from '../../../product-brands/service/product-brand.service';

import {
  BULK_PRODUCT_LABEL_LIMITS
} from '../../models/bulk-product-label.model';

import type {
  BulkProductLabelPreparationRequest,
  BulkProductLabelSelection,
  PreparedBulkProductLabels
} from '../../models/bulk-product-label.model';

import {
  BulkProductLabelService
} from '../../service/bulk-product-label.service';

import {
  NotificationService
} from '../../../../../../core/notifications/notification.service';

import {
  WorkspaceContextService
} from '../../../../../../core/workspace/services/workspace-context.service';

import {
  EffectivePermissionService
} from '../../../../../../core/authorization/effective-permission.service';

import {
  PermissionCodes
} from '../../../../../../core/authorization/permission-registry';

import {
  AuthService
} from '../../../../../../core/auth/services/auth.service';

type BulkLabelAction = 'preview' | 'print' | 'export';

type SessionGeneration =
  ReturnType<AuthService['sessionGenerationSignal']>;

interface ReferenceOption {
  readonly id: number;
  readonly name: string;
}

interface LabelSizePreset {
  readonly value: string;
  readonly label: string;
  readonly width: number;
  readonly height: number;
}

interface SearchInput {
  readonly value: string;
  readonly version: number;
  readonly scopeVersion: number;
}

interface BulkOperationContext {
  readonly companyId: number;
  readonly scopeVersion: number;
  readonly version: number;
  readonly action: BulkLabelAction;
  readonly request: BulkProductLabelPreparationRequest;
}

@Component({
  selector: 'app-barcode-bulk-printing',
  standalone: true,
  imports: [
    ReactiveFormsModule,
    DecimalPipe
  ],
  templateUrl: './barcode-bulk-printing.html',
  styleUrl: './barcode-bulk-printing.scss',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class BarcodeBulkPrinting {

  // =========================================================
  // Dependencies and Workspace
  // =========================================================

  private readonly formBuilder = inject(FormBuilder);
  private readonly bulkService = inject(BulkProductLabelService);
  private readonly printService = inject(ProductLabelPrintService);
  private readonly categoryService = inject(ProductCategoryService);
  private readonly brandService = inject(ProductBrandService);
  private readonly notificationService = inject(NotificationService);
  private readonly workspaceContext = inject(WorkspaceContextService);
  private readonly permissionService = inject(EffectivePermissionService);
  private readonly auth = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);

  readonly companyId = this.workspaceContext.companyId;
  readonly companyName = this.workspaceContext.companyDisplayName;

  private readonly scopeCompanyId = signal<number | null>(null);
  private readonly scopeSession = signal<SessionGeneration | null>(null);

  readonly canView = computed(() =>
    this.permissionService.hasCompanyPermission(
      PermissionCodes.productLabels.view
    )
  );

  readonly canPrint = computed(() =>
    this.canView() &&
    this.permissionService.hasCompanyPermission(
      PermissionCodes.productLabels.print
    )
  );

  readonly canExport = computed(() =>
    this.canView() &&
    this.permissionService.hasCompanyPermission(
      PermissionCodes.productLabels.export
    )
  );

  readonly canViewCategories = computed(() =>
    this.canView() &&
    this.permissionService.hasCompanyPermission(
      PermissionCodes.productCategories.view
    )
  );

  readonly canViewBrands = computed(() =>
    this.canView() &&
    this.permissionService.hasCompanyPermission(
      PermissionCodes.productBrands.view
    )
  );

  readonly hasScope = computed(() =>
    this.canView() &&
    this.isValidId(this.companyId()) &&
    this.scopeCompanyId() === this.companyId() &&
    this.scopeSession() === this.auth.sessionGenerationSignal()
  );

  // =========================================================
  // Directory and Filter State
  // =========================================================

  readonly limits = PRODUCT_LABEL_LIMITS;
  readonly bulkLimits = BULK_PRODUCT_LABEL_LIMITS;

  private readonly directoryItems = signal<ProductLabel[]>([]);

  readonly labels = computed(() =>
    this.hasScope() ? this.directoryItems() : []
  );

  readonly isLoadingLabels = signal(false);
  readonly directoryLoadFailed = signal(false);

  readonly searchDraft = signal('');
  readonly searchTerm = signal('');

  readonly readinessOptions = PRODUCT_LABEL_READINESS_OPTIONS;

  readonly readinessStatus = signal(
    ProductLabelReadinessStatus.Ready
  );

  readonly categoryId = signal<number | null>(null);
  readonly brandId = signal<number | null>(null);

  readonly categories = signal<ReferenceOption[]>([]);
  readonly brands = signal<ReferenceOption[]>([]);

  readonly isLoadingCategories = signal(false);
  readonly isLoadingBrands = signal(false);

  readonly pageNumber = signal(1);
  readonly pageSize = signal(20);
  readonly totalCount = signal(0);
  readonly totalPages = signal(0);

  readonly pageSizeOptions = [10, 20, 50, 100];

  readonly hasFilters = computed(() =>
    !!this.searchDraft().trim() ||
    this.categoryId() !== null ||
    this.brandId() !== null ||
    this.readinessStatus() !== ProductLabelReadinessStatus.All
  );

  readonly hasPreviousPage = computed(() => this.pageNumber() > 1);

  readonly hasNextPage = computed(() =>
    this.pageNumber() < this.totalPages()
  );

  readonly firstRecord = computed(() =>
    this.labels().length
      ? (this.pageNumber() - 1) * this.pageSize() + 1
      : 0
  );

  readonly lastRecord = computed(() =>
    this.labels().length
      ? Math.min(
          this.firstRecord() + this.labels().length - 1,
          this.totalCount()
        )
      : 0
  );

  // =========================================================
  // Company-scoped Print Queue
  //
  // Selection is unique by barcode ID. It survives pagination,
  // search and filter changes, but not a workspace/session change.
  // =========================================================

  private readonly queueState =
    signal<readonly BulkProductLabelSelection[]>([]);

  readonly selectedItems = computed(() =>
    this.hasScope() ? this.queueState() : []
  );

  readonly selectedItemMap = computed(() =>
    new Map(
      this.selectedItems().map(item =>
        [item.label.barcodeId, item] as const
      )
    )
  );

  readonly totalItemCount = computed(() =>
    this.selectedItems().length
  );

  readonly selectedProductCount = computed(() =>
    new Set(
      this.selectedItems().map(item => item.label.productId)
    ).size
  );

  readonly totalLabelCount = computed(() =>
    this.selectedItems().reduce(
      (total, item) => total + item.quantity,
      0
    )
  );

  readonly remainingLabelCapacity = computed(() =>
    this.bulkLimits.maximumBatchLabelQuantity -
    this.totalLabelCount()
  );

  readonly selectableRows = computed(() => {
    const unique = new Map<number, PrintableProductLabel>();

    for (const label of this.labels()) {
      if (isPrintableProductLabel(label)) {
        unique.set(label.barcodeId, label);
      }
    }

    return [...unique.values()];
  });

  readonly allPageSelected = computed(() =>
    this.selectableRows().length > 0 &&
    this.selectableRows().every(label =>
      this.selectedItemMap().has(label.barcodeId)
    )
  );

  readonly somePageSelected = computed(() =>
    !this.allPageSelected() &&
    this.selectableRows().some(label =>
      this.selectedItemMap().has(label.barcodeId)
    )
  );

  readonly bulkQuantityDraft = signal('1');

  readonly failedBarcodeId = signal<number | null>(null);
  readonly failedItemMessage = signal('');

  // =========================================================
  // Shared Label Configuration
  // =========================================================

  readonly barcodeFormats = [
    { value: ProductLabelBarcodeFormat.Auto, label: 'Automatic detection' },
    { value: ProductLabelBarcodeFormat.Ean13, label: 'EAN-13' },
    { value: ProductLabelBarcodeFormat.Code128, label: 'Code 128' }
  ];

  readonly printerResolutions: ProductLabelPrinterDpi[] = [
    203, 300, 600
  ];

  readonly labelSizePresets: LabelSizePreset[] = [
    { value: '40x25', label: '40 × 25 mm', width: 40, height: 25 },
    { value: '50x30', label: '50 × 30 mm — Standard', width: 50, height: 30 },
    { value: '60x40', label: '60 × 40 mm', width: 60, height: 40 },
    { value: '70x50', label: '70 × 50 mm', width: 70, height: 50 },
    { value: '100x50', label: '100 × 50 mm', width: 100, height: 50 }
  ];

  readonly selectedSizePreset = signal('50x30');
  readonly advancedSettingsOpen = signal(false);

  readonly labelForm = this.formBuilder.nonNullable.group({
    widthMillimeters: [
      DEFAULT_PRODUCT_LABEL_LAYOUT.widthMillimeters,
      [
        Validators.required,
        Validators.min(PRODUCT_LABEL_LIMITS.minimumWidthMillimeters),
        Validators.max(PRODUCT_LABEL_LIMITS.maximumWidthMillimeters)
      ]
    ],
    heightMillimeters: [
      DEFAULT_PRODUCT_LABEL_LAYOUT.heightMillimeters,
      [
        Validators.required,
        Validators.min(PRODUCT_LABEL_LIMITS.minimumHeightMillimeters),
        Validators.max(PRODUCT_LABEL_LIMITS.maximumHeightMillimeters)
      ]
    ],
    paddingMillimeters: [
      DEFAULT_PRODUCT_LABEL_LAYOUT.paddingMillimeters,
      [
        Validators.required,
        Validators.min(PRODUCT_LABEL_LIMITS.minimumPaddingMillimeters),
        Validators.max(PRODUCT_LABEL_LIMITS.maximumPaddingMillimeters)
      ]
    ],
    printerDpi:
      this.formBuilder.nonNullable.control<ProductLabelPrinterDpi>(
        DEFAULT_PRODUCT_LABEL_LAYOUT.printerDpi,
        Validators.required
      ),
    barcodeFormat:
      this.formBuilder.nonNullable.control<ProductLabelBarcodeFormat>(
        DEFAULT_PRODUCT_LABEL_LAYOUT.barcodeFormat,
        Validators.required
      ),
    showCompanyName: [DEFAULT_PRODUCT_LABEL_CONTENT.showCompanyName],
    showProductName: [DEFAULT_PRODUCT_LABEL_CONTENT.showProductName],
    showSku: [DEFAULT_PRODUCT_LABEL_CONTENT.showSku],
    showSellingPrice: [DEFAULT_PRODUCT_LABEL_CONTENT.showSellingPrice],
    showBarcodeText: [DEFAULT_PRODUCT_LABEL_CONTENT.showBarcodeText]
  });

  private readonly formRevision = signal(0);

  readonly layoutValidationMessage = computed(() => {
    this.formRevision();
    return this.getLayoutValidationMessage();
  });

  readonly currentLayout = computed<ProductLabelLayoutOptions>(() => {
    this.formRevision();
    return this.readConfiguration().layout;
  });

  readonly pdfWidthUnsupported = computed(() =>
    this.currentLayout().widthMillimeters > 200
  );

  // =========================================================
  // Preview and Operation State
  // =========================================================

  private readonly action = signal<BulkLabelAction | null>(null);

  readonly isPreparingPreview = computed(() => this.action() === 'preview');
  readonly isPrinting = computed(() => this.action() === 'print');
  readonly isExporting = computed(() => this.action() === 'export');
  readonly isProcessing = computed(() => this.action() !== null);

  readonly canEdit = computed(() =>
    this.hasScope() && !this.isProcessing()
  );

  readonly preparedBatch =
    signal<PreparedBulkProductLabels | null>(null);

  readonly previewIndex = signal(0);

  readonly activePreviewLabel = computed(() =>
    this.hasScope()
      ? this.preparedBatch()?.items[this.previewIndex()] ?? null
      : null
  );

  readonly previewBarcodeViewBox = computed(() => {
    const label = this.activePreviewLabel();
    return label ? `0 0 ${label.barcodeRendering.widthDots} 100` : '0 0 1 100';
  });

  readonly previewBarcodeHeight = computed(() => {
    const label = this.activePreviewLabel();
    return label
      ? this.printService.calculateBarcodeHeight(label.layout, label.content)
      : 0;
  });

  readonly previewBarcodeFormat = computed(() => {
    const format = this.activePreviewLabel()?.barcodeRendering.format;
    return format === ProductLabelBarcodeFormat.Ean13
      ? 'EAN-13'
      : format === ProductLabelBarcodeFormat.Code128
        ? 'Code 128'
        : 'Barcode';
  });

  readonly canExecutePreview = computed(() =>
    this.canEdit() &&
    this.totalItemCount() > 0 &&
    this.totalLabelCount() <= this.bulkLimits.maximumBatchLabelQuantity &&
    this.layoutValidationMessage() === null
  );

  readonly canExecutePrint = computed(() =>
    this.canExecutePreview() &&
    this.canPrint() &&
    this.preparedBatch() !== null
  );

  readonly canExecuteExport = computed(() =>
    this.canExecutePreview() &&
    this.canExport() &&
    !this.pdfWidthUnsupported()
  );

  @ViewChild('previewDialog')
  private previewDialog?: ElementRef<HTMLDialogElement>;

  @ViewChild('clearQueueDialog')
  private clearQueueDialog?: ElementRef<HTMLDialogElement>;

  // =========================================================
  // Request Ownership and Cleanup
  // =========================================================

  private scopeVersion = 0;
  private directoryVersion = 0;
  private referenceVersion = 0;
  private actionVersion = 0;
  private searchVersion = 0;

  private directorySubscription?: Subscription;
  private categorySubscription?: Subscription;
  private brandSubscription?: Subscription;
  private actionSubscription?: Subscription;

  private readonly searchInput = new Subject<SearchInput>();

  private activePrintWindow: Window | null = null;
  private readonly downloadTimers =
    new Map<string, ReturnType<typeof setTimeout>>();

  constructor() {

    this.searchInput.pipe(
      debounceTime(300),
      takeUntilDestroyed(this.destroyRef)
    ).subscribe(input => {
      if (
        input.version === this.searchVersion &&
        input.scopeVersion === this.scopeVersion &&
        this.hasScope()
      ) {
        this.applySearch(input.value);
      }
    });

    this.labelForm.valueChanges.pipe(
      takeUntilDestroyed(this.destroyRef)
    ).subscribe(() => {
      this.formRevision.update(value => value + 1);
      this.updateSelectedSizePreset();
      this.cancelAction();
      this.invalidatePreview();
    });

    // A company or authenticated session change always clears
    // the previous company's queue and cancels its requests.
    effect(() => {
      const companyId = this.companyId();
      const session = this.auth.sessionGenerationSignal();
      const allowed = this.canView();

      untracked(() => {
        this.resetWorkspace();

        if (!allowed || !this.isValidId(companyId)) {
          return;
        }

        this.scopeSession.set(session);
        this.scopeCompanyId.set(companyId);
        this.loadLabels();
      });
    });

    // Reference filters follow the existing category/brand
    // service contracts and their respective permissions.
    effect(() => {
      const companyId = this.companyId();
      const scopeReady = this.hasScope();
      const categoriesAllowed = this.canViewCategories();
      const brandsAllowed = this.canViewBrands();

      untracked(() => {
        this.cancelReferenceRequests();
        this.categories.set([]);
        this.brands.set([]);

        let filterChanged = false;

        if (!categoriesAllowed && this.categoryId() !== null) {
          this.categoryId.set(null);
          filterChanged = true;
        }

        if (!brandsAllowed && this.brandId() !== null) {
          this.brandId.set(null);
          filterChanged = true;
        }

        if (!scopeReady || !this.isValidId(companyId)) {
          return;
        }

        const version = this.referenceVersion;

        if (categoriesAllowed) {
          this.loadCategories(companyId, version);
        }

        if (brandsAllowed) {
          this.loadBrands(companyId, version);
        }

        if (filterChanged) {
          this.pageNumber.set(1);
          this.loadLabels();
        }
      });
    });

    effect(() => {
      const printAllowed = this.canPrint();
      const exportAllowed = this.canExport();

      untracked(() => {
        if (
          (!printAllowed && this.action() === 'print') ||
          (!exportAllowed && this.action() === 'export')
        ) {
          this.cancelAction();
        }

        if (!printAllowed) {
          this.closePrintWindow();
        }
      });
    });

    this.destroyRef.onDestroy(() => {
      this.cancelDirectoryRequest();
      this.cancelReferenceRequests();
      this.cancelAction();
      this.releaseDownloads();
      this.searchInput.complete();
    });
  }

  // =========================================================
  // Directory Loading and Server-side Search
  // =========================================================

  loadLabels(): void {
    this.cancelDirectoryRequest();

    const companyId = this.companyId();

    if (!this.hasScope() || !this.isValidId(companyId)) {
      this.clearDirectory();
      return;
    }

    const version = this.directoryVersion;
    const scope = this.scopeVersion;

    const query: ProductLabelListQuery = {
      search: this.searchTerm().trim() || undefined,
      categoryId: this.canViewCategories()
        ? this.categoryId() ?? undefined
        : undefined,
      brandId: this.canViewBrands()
        ? this.brandId() ?? undefined
        : undefined,
      readinessStatus: this.readinessStatus(),
      pageNumber: this.pageNumber(),
      pageSize: this.pageSize()
    };

    this.isLoadingLabels.set(true);
    this.directoryLoadFailed.set(false);

    this.directorySubscription = this.bulkService
      .getProductLabels(companyId, query)
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => {
          if (version === this.directoryVersion) {
            this.isLoadingLabels.set(false);
          }
        })
      )
      .subscribe({
        next: result => {
          if (!this.isCurrentDirectory(companyId, scope, version)) {
            return;
          }

          this.directoryItems.set(result.items);
          this.totalCount.set(result.totalCount);
          this.totalPages.set(result.totalPages);
          this.pageNumber.set(result.pageNumber);
          this.pageSize.set(result.pageSize);

          if (
            result.totalPages > 0 &&
            result.pageNumber > result.totalPages
          ) {
            this.pageNumber.set(result.totalPages);
            this.loadLabels();
          }
        },
        error: (error: HttpErrorResponse) => {
          if (!this.isCurrentDirectory(companyId, scope, version)) {
            return;
          }

          this.clearDirectory();
          this.directoryLoadFailed.set(true);

          this.notificationService.error(
            this.safeErrorMessage(
              error.status,
              'Unable to load product barcode labels.'
            ),
            { title: 'Label directory unavailable' }
          );
        }
      });
  }

  refreshDirectory(): void {
    if (!this.canEdit()) return;

    ++this.searchVersion;
    const term = this.searchDraft().trim();

    if (term !== this.searchTerm()) {
      this.pageNumber.set(1);
    }

    this.searchTerm.set(term);
    this.loadLabels();
  }

  onSearchInput(value: string): void {
    if (!this.canEdit()) return;

    const term = value.slice(
      0,
      this.limits.maximumSearchLength
    );

    this.searchDraft.set(term);
    this.searchInput.next({
      value: term,
      version: ++this.searchVersion,
      scopeVersion: this.scopeVersion
    });
  }

  searchLabels(): void {
    if (!this.canEdit()) return;

    ++this.searchVersion;
    this.applySearch(this.searchDraft(), true);
  }

  clearSearch(): void {
    if (!this.canEdit()) return;

    ++this.searchVersion;
    this.searchDraft.set('');
    this.applySearch('', true);
  }

  private applySearch(value: string, force = false): void {
    const term = value.trim().slice(0, this.limits.maximumSearchLength);

    if (!force && term === this.searchTerm()) {
      return;
    }

    this.searchTerm.set(term);
    this.pageNumber.set(1);
    this.loadLabels();
  }

  // =========================================================
  // Reference Data
  // =========================================================

  private loadCategories(companyId: number, version: number): void {
    const getPage = (pageNumber: number) =>
      this.categoryService.getProductCategories(companyId, {
        includeInactive: false,
        isActive: true,
        pageNumber,
        pageSize: 100,
        sortBy: 'name',
        sortDirection: 'asc'
      });

    this.isLoadingCategories.set(true);

    this.categorySubscription = getPage(1).pipe(
      expand(page =>
        page.pageNumber < page.totalPages
          ? getPage(page.pageNumber + 1)
          : EMPTY
      ),
      reduce(
        (items, page) => items.concat(
          page.items.map(item => ({ id: item.id, name: item.name }))
        ),
        [] as ReferenceOption[]
      ),
      takeUntilDestroyed(this.destroyRef),
      finalize(() => {
        if (version === this.referenceVersion) {
          this.isLoadingCategories.set(false);
        }
      })
    ).subscribe({
      next: items => {
        if (
          this.referenceIsCurrent(companyId, version) &&
          this.canViewCategories()
        ) {
          this.categories.set(items);
          const selected = this.categoryId();
          if (selected !== null && !items.some(item => item.id === selected)) {
            this.categoryId.set(null);
            this.pageNumber.set(1);
            this.loadLabels();
          }
        }
      },
      error: () => {
        if (
          this.referenceIsCurrent(companyId, version) &&
          this.canViewCategories()
        ) {
          this.notificationService.warning(
            'Unable to load categories. Product search is still available.',
            { title: 'Category filter unavailable' }
          );
        }
      }
    });
  }

  private loadBrands(companyId: number, version: number): void {
    const getPage = (pageNumber: number) =>
      this.brandService.getProductBrands(companyId, {
        includeInactive: false,
        isActive: true,
        pageNumber,
        pageSize: 100,
        sortBy: 'name',
        sortDirection: 'asc'
      });

    this.isLoadingBrands.set(true);

    this.brandSubscription = getPage(1).pipe(
      expand(page =>
        page.pageNumber < page.totalPages
          ? getPage(page.pageNumber + 1)
          : EMPTY
      ),
      reduce(
        (items, page) => items.concat(
          page.items.map(item => ({ id: item.id, name: item.name }))
        ),
        [] as ReferenceOption[]
      ),
      takeUntilDestroyed(this.destroyRef),
      finalize(() => {
        if (version === this.referenceVersion) {
          this.isLoadingBrands.set(false);
        }
      })
    ).subscribe({
      next: items => {
        if (
          this.referenceIsCurrent(companyId, version) &&
          this.canViewBrands()
        ) {
          this.brands.set(items);
          const selected = this.brandId();
          if (selected !== null && !items.some(item => item.id === selected)) {
            this.brandId.set(null);
            this.pageNumber.set(1);
            this.loadLabels();
          }
        }
      },
      error: () => {
        if (
          this.referenceIsCurrent(companyId, version) &&
          this.canViewBrands()
        ) {
          this.notificationService.warning(
            'Unable to load brands. Product search is still available.',
            { title: 'Brand filter unavailable' }
          );
        }
      }
    });
  }

  changeCategory(value: string): void {
    if (!this.canEdit() || !this.canViewCategories()) return;

    const id = Number(value);
    if (id !== 0 && !this.categories().some(item => item.id === id)) return;

    this.categoryId.set(id || null);
    this.applyFilters();
  }

  changeBrand(value: string): void {
    if (!this.canEdit() || !this.canViewBrands()) return;

    const id = Number(value);
    if (id !== 0 && !this.brands().some(item => item.id === id)) return;

    this.brandId.set(id || null);
    this.applyFilters();
  }

  changeReadiness(value: string): void {
    if (!this.canEdit()) return;

    const status = Number(value);
    if (!this.readinessOptions.some(item => item.value === status)) return;

    this.readinessStatus.set(status as ProductLabelReadinessStatus);
    this.applyFilters();
  }

  clearFilters(): void {
    if (!this.canEdit()) return;

    ++this.searchVersion;
    this.searchDraft.set('');
    this.searchTerm.set('');
    this.categoryId.set(null);
    this.brandId.set(null);
    this.readinessStatus.set(ProductLabelReadinessStatus.All);
    this.pageNumber.set(1);
    this.loadLabels();
  }

  private applyFilters(): void {
    ++this.searchVersion;
    this.searchTerm.set(this.searchDraft().trim());
    this.pageNumber.set(1);
    this.loadLabels();
  }

  previousPage(): void {
    if (!this.canEdit() || this.isLoadingLabels() || !this.hasPreviousPage()) return;

    this.pageNumber.update(page => page - 1);
    this.loadLabels();
  }

  nextPage(): void {
    if (!this.canEdit() || this.isLoadingLabels() || !this.hasNextPage()) return;

    this.pageNumber.update(page => page + 1);
    this.loadLabels();
  }

  changePageSize(value: string): void {
    if (!this.canEdit()) return;

    const size = Number(value);
    if (!this.pageSizeOptions.includes(size) || size === this.pageSize()) return;

    this.pageSize.set(size);
    this.pageNumber.set(1);
    this.loadLabels();
  }

  directoryRowKey(label: ProductLabel): string {
    return `${label.productId}:${label.productVariantId ?? 'none'}:${label.barcodeId ?? 'none'}`;
  }

  isPrintable(label: ProductLabel): boolean {
    return isPrintableProductLabel(label);
  }

  readinessLabel(label: ProductLabel): string {
    return this.readinessOptions.find(
      item => item.value === label.readinessStatus
    )?.label ?? 'Unavailable';
  }

  isSelected(label: ProductLabel): boolean {
    return label.barcodeId !== null &&
      this.selectedItemMap().has(label.barcodeId);
  }

  // =========================================================
  // Print Queue Actions
  // =========================================================

  toggleSelection(label: ProductLabel): void {
    if (!this.canEdit() || this.isLoadingLabels()) return;
    if (!this.labels().some(row => this.directoryRowKey(row) === this.directoryRowKey(label))) return;

    if (!isPrintableProductLabel(label)) {
      this.notificationService.warning(
        'This product does not have a printable barcode.',
        { title: 'Barcode unavailable' }
      );
      return;
    }

    if (this.isSelected(label)) {
      this.removeItem(label.barcodeId);
      return;
    }

    const current = this.selectedItems();

    if (
      current.length >= this.bulkLimits.maximumBatchItemCount ||
      this.remainingLabelCapacity() < 1
    ) {
      this.showBatchLimitWarning();
      return;
    }

    this.updateQueue([
      ...current,
      { label, quantity: 1 }
    ]);
  }

  toggleCurrentPage(): void {
    if (!this.canEdit() || this.isLoadingLabels()) return;

    const rows = this.selectableRows();
    if (!rows.length) return;

    if (this.allPageSelected()) {
      const pageIds = new Set(rows.map(row => row.barcodeId));
      this.updateQueue(
        this.selectedItems().filter(item => !pageIds.has(item.label.barcodeId))
      );
      return;
    }

    const additions = rows.filter(
      row => !this.selectedItemMap().has(row.barcodeId)
    );

    if (
      this.totalItemCount() + additions.length > this.bulkLimits.maximumBatchItemCount ||
      this.totalLabelCount() + additions.length > this.bulkLimits.maximumBatchLabelQuantity
    ) {
      this.showBatchLimitWarning();
      return;
    }

    this.updateQueue([
      ...this.selectedItems(),
      ...additions.map(label => ({ label, quantity: 1 }))
    ]);
  }

  removeItem(barcodeId: number): void {
    if (!this.canEdit()) return;

    this.updateQueue(
      this.selectedItems().filter(item => item.label.barcodeId !== barcodeId)
    );
  }

  changeQuantity(barcodeId: number, event: Event): void {
    const input = event.target as HTMLInputElement;
    const current = this.selectedItemMap().get(barcodeId);

    if (!current) return;

    const quantity = Number(input.value);

    if (!this.setQuantity(barcodeId, quantity)) {
      input.value = String(current.quantity);
    }
  }

  adjustQuantity(barcodeId: number, increment: number): void {
    const item = this.selectedItemMap().get(barcodeId);
    if (!item) return;

    this.setQuantity(barcodeId, item.quantity + increment);
  }

  private setQuantity(barcodeId: number, quantity: number): boolean {
    if (!this.canEdit()) return false;

    const current = this.selectedItemMap().get(barcodeId);
    if (!current) return false;

    if (!this.isValidQuantity(quantity)) {
      this.notificationService.warning(
        `Enter a whole number from 1 to ${this.bulkLimits.maximumItemQuantity}.`,
        { title: 'Invalid label quantity' }
      );
      return false;
    }

    if (
      this.totalLabelCount() - current.quantity + quantity >
      this.bulkLimits.maximumBatchLabelQuantity
    ) {
      this.showBatchLimitWarning();
      return false;
    }

    if (quantity !== current.quantity) {
      this.updateQueue(
        this.selectedItems().map(item =>
          item.label.barcodeId === barcodeId
            ? { label: item.label, quantity }
            : item
        )
      );
    }

    return true;
  }

  applyBulkQuantity(): void {
    if (!this.canEdit() || !this.totalItemCount()) return;

    const quantity = Number(this.bulkQuantityDraft());

    if (!this.isValidQuantity(quantity)) {
      this.notificationService.warning(
        `Enter a whole number from 1 to ${this.bulkLimits.maximumItemQuantity}.`,
        { title: 'Invalid bulk quantity' }
      );
      return;
    }

    if (
      this.totalItemCount() * quantity >
      this.bulkLimits.maximumBatchLabelQuantity
    ) {
      this.showBatchLimitWarning();
      return;
    }

    this.updateQueue(
      this.selectedItems().map(item => ({ label: item.label, quantity }))
    );

    this.notificationService.success(
      'The quantity has been updated for all selected barcode items.',
      { title: 'Print queue updated' }
    );
  }

  openClearQueueDialog(): void {
    if (!this.canEdit() || !this.totalItemCount()) return;

    const dialog = this.clearQueueDialog?.nativeElement;

    if (dialog && !dialog.open) {
      dialog.showModal();
    }
  }

  closeClearQueueDialog(): void {
    const dialog = this.clearQueueDialog?.nativeElement;
    if (dialog?.open) dialog.close();
  }

  confirmClearQueue(): void {
    if (!this.canEdit()) {
      this.closeClearQueueDialog();
      return;
    }

    this.updateQueue([]);
    this.closeClearQueueDialog();

    this.notificationService.info(
      'The print queue has been cleared.',
      { title: 'Print queue cleared' }
    );
  }

  private updateQueue(items: readonly BulkProductLabelSelection[]): void {
    this.cancelAction();
    this.queueState.set(items);
    this.invalidatePreview();
  }

  private isValidQuantity(quantity: number): boolean {
    return Number.isSafeInteger(quantity) &&
      quantity >= this.bulkLimits.minimumQuantity &&
      quantity <= this.bulkLimits.maximumItemQuantity;
  }

  private showBatchLimitWarning(): void {
    this.notificationService.warning(
      `A batch supports up to ${this.bulkLimits.maximumBatchItemCount} barcode items and ${this.bulkLimits.maximumBatchLabelQuantity} labels. Reduce the selection or quantities and try again.`,
      { title: 'Batch limit reached' }
    );
  }

  // =========================================================
  // Label Configuration
  // =========================================================

  changeLabelSizePreset(value: string): void {
    if (!this.canEdit()) return;

    if (value === 'custom') {
      this.selectedSizePreset.set('custom');
      this.advancedSettingsOpen.set(true);
      return;
    }

    const preset = this.labelSizePresets.find(item => item.value === value);
    if (!preset) return;

    this.labelForm.patchValue({
      widthMillimeters: preset.width,
      heightMillimeters: preset.height
    });
  }

  resetLabelConfiguration(): void {
    if (!this.canEdit()) return;

    this.labelForm.reset({
      ...DEFAULT_PRODUCT_LABEL_LAYOUT,
      ...DEFAULT_PRODUCT_LABEL_CONTENT
    });
  }

  private updateSelectedSizePreset(): void {
    const value = this.labelForm.getRawValue();

    this.selectedSizePreset.set(
      this.labelSizePresets.find(preset =>
        preset.width === value.widthMillimeters &&
        preset.height === value.heightMillimeters
      )?.value ?? 'custom'
    );
  }

  private readConfiguration(): {
    layout: ProductLabelLayoutOptions;
    content: ProductLabelContentOptions;
  } {
    const value = this.labelForm.getRawValue();

    return {
      layout: {
        widthMillimeters: value.widthMillimeters,
        heightMillimeters: value.heightMillimeters,
        paddingMillimeters: value.paddingMillimeters,
        printerDpi: value.printerDpi,
        barcodeFormat: value.barcodeFormat
      },
      content: {
        showCompanyName: value.showCompanyName,
        showProductName: value.showProductName,
        showSku: value.showSku,
        showSellingPrice: value.showSellingPrice,
        showBarcodeText: value.showBarcodeText
      }
    };
  }

  getLayoutValidationMessage(): string | null {
    const { layout, content } = this.readConfiguration();

    if (
      !Number.isFinite(layout.widthMillimeters) ||
      !Number.isFinite(layout.heightMillimeters) ||
      !Number.isFinite(layout.paddingMillimeters)
    ) {
      return 'Enter valid label dimensions.';
    }

    if (
      this.labelForm.invalid ||
      !this.printerResolutions.includes(layout.printerDpi) ||
      !this.barcodeFormats.some(option => option.value === layout.barcodeFormat)
    ) {
      return 'Review the label dimensions, padding, format and printer resolution.';
    }

    const availableWidth =
      layout.widthMillimeters - layout.paddingMillimeters * 2;

    if (
      availableWidth < this.limits.minimumBarcodeWidthMillimeters ||
      availableWidth > 200
    ) {
      return 'The selected label width and padding do not provide a supported barcode area.';
    }

    if (
      this.printService.calculateBarcodeHeight(layout, content) <
      this.limits.minimumBarcodeHeightMillimeters
    ) {
      return 'Increase the label height or reduce the displayed information to provide sufficient barcode space.';
    }

    return null;
  }

  // =========================================================
  // Batch Preview
  // =========================================================

  previewLabels(): void {
    const context = this.beginAction('preview');
    if (!context) return;

    this.invalidatePreview();

    this.actionSubscription = this.bulkService
      .previewBulkProductLabels(context.companyId, context.request)
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => this.finishAction(context))
      )
      .subscribe({
        next: batch => {
          if (!this.isCurrentAction(context)) return;

          if (!this.isMatchingBatch(batch, context, ProductLabelOperation.Preview)) {
            this.notificationService.error(
              'The server returned invalid batch preview information.',
              { title: 'Label preview unavailable' }
            );
            return;
          }

          this.preparedBatch.set(batch);
          this.previewIndex.set(0);

          const dialog = this.previewDialog?.nativeElement;

          if (dialog && !dialog.open) {
            dialog.showModal();
          }
        },
        error: (error: HttpErrorResponse) => {
          void this.handleActionError(error, context);
        }
      });
  }

  previousPreview(): void {
    this.previewIndex.update(index => Math.max(0, index - 1));
  }

  nextPreview(): void {
    const count = this.preparedBatch()?.items.length ?? 0;
    this.previewIndex.update(index => Math.min(Math.max(0, count - 1), index + 1));
  }

  closePreview(): void {
    if (this.isProcessing()) return;

    const dialog = this.previewDialog?.nativeElement;
    if (dialog?.open) dialog.close();
  }

  onPreviewCancel(event: Event): void {
    if (this.isProcessing()) {
      event.preventDefault();
    }
  }

  // =========================================================
  // Authorized Browser Batch Printing
  //
  // Open the popup synchronously from the user action.
  // A fresh print request is required even after preview.
  // Physical printer success cannot be inferred from window.print.
  // =========================================================

  printLabels(): void {
    if (!this.preparedBatch()) {
      this.previewLabels();
      return;
    }

    const context = this.beginAction('print');
    if (!context) return;

    let printWindow: Window | null = null;

    try {
      printWindow = window.open('', '_blank', 'width=900,height=720');

      if (!printWindow || printWindow.closed) {
        this.finishAction(context);

        this.notificationService.warning(
          'Allow browser popups and try printing again.',
          { title: 'Print window blocked' }
        );
        return;
      }

      printWindow.opener = null;

      this.activePrintWindow = printWindow;
      this.printService.initializePrintWindow(printWindow);

    } catch {
      this.closePrintWindow(printWindow);
      this.finishAction(context);

      this.notificationService.error(
        'Unable to initialize the print window.',
        { title: 'Printing unavailable' }
      );
      return;
    }

    const targetWindow = printWindow;

    this.actionSubscription = this.bulkService
      .prepareBulkProductLabelPrint(context.companyId, context.request)
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => this.finishAction(context))
      )
      .subscribe({
        next: batch => {
          if (!this.isCurrentAction(context)) {
            this.closePrintWindow(targetWindow);
            return;
          }

          if (!this.isMatchingBatch(batch, context, ProductLabelOperation.Print)) {
            this.closePrintWindow(targetWindow);

            this.notificationService.error(
              'The server returned invalid batch print information.',
              { title: 'Label printing failed' }
            );
            return;
          }

          if (targetWindow.closed) {
            this.closePrintWindow(targetWindow);

            this.notificationService.info(
              'The print window was closed.',
              { title: 'Printing cancelled' }
            );
            return;
          }

          try {
            this.printService.renderPrintDocument(
              targetWindow,
              batch.items
            );

            targetWindow.addEventListener(
              'afterprint',
              () => this.closePrintWindow(targetWindow),
              { once: true }
            );

            if (!this.isCurrentAction(context)) {
              this.closePrintWindow(targetWindow);
              return;
            }

            targetWindow.focus();
            targetWindow.print();

            if (this.isCurrentAction(context)) {
              this.notificationService.info(
                'Select the matching label size and use 100% scale with headers and footers disabled.',
                { title: 'Batch print prepared' }
              );
            }

          } catch {
            this.closePrintWindow(targetWindow);

            this.notificationService.error(
              'Unable to render or open the batch print dialog. Review the label dimensions.',
              { title: 'Label printing failed' }
            );
          }
        },
        error: (error: HttpErrorResponse) => {
          this.closePrintWindow(targetWindow);
          void this.handleActionError(error, context);
        }
      });
  }

  // =========================================================
  // Authorized A4 PDF Export
  // =========================================================

  exportPdf(): void {
    const context = this.beginAction('export');
    if (!context) return;

    this.actionSubscription = this.bulkService
      .exportBulkProductLabelPdf(context.companyId, context.request)
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => this.finishAction(context))
      )
      .subscribe({
        next: pdf => {
          if (!this.isCurrentAction(context)) return;

          if (
            pdf.size === 0 ||
            !pdf.type.toLowerCase().startsWith('application/pdf')
          ) {
            this.notificationService.error(
              'The server did not return a valid PDF document.',
              { title: 'PDF export failed' }
            );
            return;
          }

          try {
            const quantity = context.request.items.reduce(
              (total, item) => total + item.quantity,
              0
            );

            this.downloadPdf(
              pdf,
              `iPOS-Bulk-Labels-${context.companyId}-${quantity}.pdf`
            );

            this.notificationService.success(
              'The batch PDF is ready. Download initiated.',
              { title: 'PDF generated successfully' }
            );

          } catch {
            this.notificationService.error(
              'Unable to download the generated PDF document.',
              { title: 'PDF download failed' }
            );
          }
        },
        error: (error: HttpErrorResponse) => {
          void this.handleActionError(error, context);
        }
      });
  }

  // =========================================================
  // Operation Validation and Request Context
  // =========================================================

  private beginAction(action: BulkLabelAction): BulkOperationContext | null {
    if (this.isProcessing()) return null;

    const companyId = this.companyId();

    if (
      !this.hasScope() ||
      !this.isValidId(companyId) ||
      (action === 'print' && !this.canPrint()) ||
      (action === 'export' && !this.canExport())
    ) {
      this.notificationService.warning(
        'You do not have permission to perform this label operation in the current company.',
        { title: 'Access restricted' }
      );
      return null;
    }

    const queue = this.selectedItems();

    if (!queue.length) {
      this.notificationService.warning(
        'Select at least one product barcode.',
        { title: 'Product selection required' }
      );
      return null;
    }

    if (
      queue.length > this.bulkLimits.maximumBatchItemCount ||
      this.totalLabelCount() > this.bulkLimits.maximumBatchLabelQuantity
    ) {
      this.showBatchLimitWarning();
      return null;
    }

    const message = this.getLayoutValidationMessage();

    if (message) {
      this.labelForm.markAllAsTouched();

      this.notificationService.warning(
        message,
        { title: 'Review label configuration' }
      );
      return null;
    }

    const configuration = this.readConfiguration();

    if (action === 'export' && configuration.layout.widthMillimeters > 200) {
      this.notificationService.warning(
        'For A4 PDF export, select a label width of 200 mm or less.',
        { title: 'A4 label configuration' }
      );
      return null;
    }

    const barcodeIds = new Set<number>();

    for (const item of queue) {
      if (
        !isPrintableProductLabel(item.label) ||
        !this.isValidQuantity(item.quantity) ||
        barcodeIds.has(item.label.barcodeId)
      ) {
        this.notificationService.warning(
          'Review the selected product barcodes and their quantities.',
          { title: 'Invalid print queue' }
        );
        return null;
      }

      barcodeIds.add(item.label.barcodeId);
    }

    const request: BulkProductLabelPreparationRequest = {
      items: queue.map(item => ({
        productId: item.label.productId,
        productVariantId: item.label.productVariantId,
        barcodeId: item.label.barcodeId,
        quantity: item.quantity
      })),
      layout: configuration.layout,
      content: configuration.content
    };

    this.cancelAction();
    this.failedBarcodeId.set(null);
    this.failedItemMessage.set('');
    this.action.set(action);

    return {
      companyId,
      scopeVersion: this.scopeVersion,
      version: this.actionVersion,
      action,
      request
    };
  }

  private isCurrentAction(context: BulkOperationContext): boolean {
    return this.hasScope() &&
      context.companyId === this.companyId() &&
      context.scopeVersion === this.scopeVersion &&
      context.version === this.actionVersion &&
      (context.action !== 'print' || this.canPrint()) &&
      (context.action !== 'export' || this.canExport());
  }

  private finishAction(context: BulkOperationContext): void {
    if (context.version === this.actionVersion) {
      this.action.set(null);
    }
  }

  private isMatchingBatch(
    batch: PreparedBulkProductLabels,
    context: BulkOperationContext,
    operation: ProductLabelOperation
  ): boolean {
    const { request, companyId } = context;

    if (
      !batch ||
      batch.companyId !== companyId ||
      batch.operation !== operation ||
      typeof batch.companyName !== 'string' ||
      !batch.companyName.trim() ||
      !Array.isArray(batch.items) ||
      batch.items.length !== request.items.length ||
      batch.totalItemCount !== request.items.length ||
      batch.totalLabelCount !== request.items.reduce(
        (total, item) => total + item.quantity,
        0
      ) ||
      !this.sameLayout(batch.layout, request.layout) ||
      !this.sameContent(batch.content, request.content)
    ) {
      return false;
    }

    return request.items.every((item, index) => {
      const prepared = batch.items[index];

      return !!prepared &&
        prepared.companyName === batch.companyName &&
        this.printService.isMatchingPreparedLabel(
          prepared,
          companyId,
          {
            productId: item.productId,
            productVariantId: item.productVariantId,
            barcodeId: item.barcodeId,
            quantity: item.quantity,
            layout: request.layout,
            content: request.content
          },
          operation
        );
    });
  }

  private sameLayout(
    actual: ProductLabelLayoutOptions,
    expected: ProductLabelLayoutOptions
  ): boolean {
    return !!actual &&
      actual.widthMillimeters === expected.widthMillimeters &&
      actual.heightMillimeters === expected.heightMillimeters &&
      actual.paddingMillimeters === expected.paddingMillimeters &&
      actual.printerDpi === expected.printerDpi &&
      actual.barcodeFormat === expected.barcodeFormat;
  }

  private sameContent(
    actual: ProductLabelContentOptions,
    expected: ProductLabelContentOptions
  ): boolean {
    return !!actual &&
      actual.showCompanyName === expected.showCompanyName &&
      actual.showProductName === expected.showProductName &&
      actual.showSku === expected.showSku &&
      actual.showSellingPrice === expected.showSellingPrice &&
      actual.showBarcodeText === expected.showBarcodeText;
  }

  // =========================================================
  // User-facing Error Handling
  //
  // Do not expose raw HTTP exceptions or arbitrary API text.
  // Item-specific failures are linked to the original queue.
  // =========================================================

  private async handleActionError(
    error: HttpErrorResponse,
    context: BulkOperationContext
  ): Promise<void> {
    let response: unknown = error.error;

    if (
      response instanceof Blob &&
      response.size <= 16384
    ) {
      try {
        response = JSON.parse(await response.text()) as unknown;
      } catch {
        response = null;
      }
    }

    if (!this.isCurrentAction(context)) return;

    const failedItemNumber =
      typeof response === 'object' && response !== null &&
      'failedItemNumber' in response
        ? response.failedItemNumber
        : null;

    const message = this.safeErrorMessage(
      error.status,
      context.action === 'preview'
        ? 'Unable to prepare the selected batch preview.'
        : context.action === 'print'
          ? 'Unable to prepare the selected batch for printing.'
          : 'Unable to export the selected labels to PDF.'
    );

    if (
      (error.status === 400 || error.status === 404) &&
      typeof failedItemNumber === 'number' &&
      Number.isSafeInteger(failedItemNumber) &&
      failedItemNumber >= 1 &&
      failedItemNumber <= context.request.items.length
    ) {
      const failed = context.request.items[failedItemNumber - 1];

      if (failed) {
        this.failedBarcodeId.set(failed.barcodeId);
        this.failedItemMessage.set(message);
      }
    }

    this.notificationService.error(
      message,
      {
        title: context.action === 'preview'
          ? 'Preview failed'
          : context.action === 'print'
            ? 'Printing failed'
            : 'PDF export failed'
      }
    );
  }

  private safeErrorMessage(status: number, fallback: string): string {
    switch (status) {
      case 0:
        return 'Unable to connect to the server. Check your connection.';
      case 400:
        return 'Review the selected barcodes, quantities and label configuration, then try again.';
      case 401:
        return 'Your session is unavailable or has expired. Sign in again.';
      case 403:
        return 'You do not have permission to perform this label operation.';
      case 404:
        return 'A selected company, product, SKU or barcode is unavailable. Refresh the directory and review the queue.';
      case 409:
        return 'The selected product information has changed. Refresh and try again.';
      case 413:
        return 'The batch request is too large. Reduce the selection and try again.';
      case 429:
        return 'Too many requests. Please try again shortly.';
      default:
        return fallback;
    }
  }

  // =========================================================
  // PDF Download and Browser Resource Management
  // =========================================================

  private downloadPdf(pdf: Blob, fileName: string): void {
    const url = URL.createObjectURL(pdf);
    const anchor = document.createElement('a');

    anchor.href = url;
    anchor.download = fileName;
    anchor.rel = 'noopener';
    anchor.style.display = 'none';

    try {
      document.body.appendChild(anchor);
      anchor.click();
    } finally {
      anchor.remove();

      const timer = setTimeout(() => {
        URL.revokeObjectURL(url);
        this.downloadTimers.delete(url);
      }, 30000);

      this.downloadTimers.set(url, timer);
    }
  }

  private releaseDownloads(): void {
    for (const [url, timer] of this.downloadTimers) {
      clearTimeout(timer);
      URL.revokeObjectURL(url);
    }

    this.downloadTimers.clear();
  }

  private closePrintWindow(target: Window | null = this.activePrintWindow): void {
    if (!target) return;

    try {
      if (!target.closed) target.close();
    } catch {
      // Ignore a window already closed by the browser.
    }

    if (this.activePrintWindow === target) {
      this.activePrintWindow = null;
    }
  }

  // =========================================================
  // Scope, Cancellation and Reset
  // =========================================================

  private isCurrentDirectory(
    companyId: number,
    scope: number,
    version: number
  ): boolean {
    return this.hasScope() &&
      companyId === this.companyId() &&
      scope === this.scopeVersion &&
      version === this.directoryVersion;
  }

  private referenceIsCurrent(companyId: number, version: number): boolean {
    return this.hasScope() &&
      companyId === this.companyId() &&
      version === this.referenceVersion;
  }

  private cancelDirectoryRequest(): void {
    ++this.directoryVersion;
    this.directorySubscription?.unsubscribe();
    this.directorySubscription = undefined;
    this.isLoadingLabels.set(false);
  }

  private cancelReferenceRequests(): void {
    ++this.referenceVersion;
    this.categorySubscription?.unsubscribe();
    this.brandSubscription?.unsubscribe();
    this.categorySubscription = undefined;
    this.brandSubscription = undefined;
    this.isLoadingCategories.set(false);
    this.isLoadingBrands.set(false);
  }

  private cancelAction(): void {
    ++this.actionVersion;
    this.actionSubscription?.unsubscribe();
    this.actionSubscription = undefined;
    this.action.set(null);
    this.closePrintWindow();
  }

  private invalidatePreview(): void {
    this.preparedBatch.set(null);
    this.previewIndex.set(0);
    this.failedBarcodeId.set(null);
    this.failedItemMessage.set('');

    const dialog = this.previewDialog?.nativeElement;

    if (dialog?.open) {
      dialog.close();
    }
  }

  private clearDirectory(): void {
    this.directoryItems.set([]);
    this.totalCount.set(0);
    this.totalPages.set(0);
  }

  private resetWorkspace(): void {
    ++this.scopeVersion;
    ++this.searchVersion;

    this.scopeCompanyId.set(null);
    this.scopeSession.set(null);

    this.cancelDirectoryRequest();
    this.cancelReferenceRequests();
    this.cancelAction();
    this.releaseDownloads();

    this.clearDirectory();
    this.directoryLoadFailed.set(false);

    this.queueState.set([]);
    this.invalidatePreview();
    this.closeClearQueueDialog();

    this.searchDraft.set('');
    this.searchTerm.set('');
    this.categoryId.set(null);
    this.brandId.set(null);
    this.categories.set([]);
    this.brands.set([]);

    this.readinessStatus.set(ProductLabelReadinessStatus.Ready);
    this.pageNumber.set(1);
    this.pageSize.set(20);

    this.bulkQuantityDraft.set('1');
    this.selectedSizePreset.set('50x30');
    this.advancedSettingsOpen.set(false);

    this.labelForm.reset(
      {
        ...DEFAULT_PRODUCT_LABEL_LAYOUT,
        ...DEFAULT_PRODUCT_LABEL_CONTENT
      },
      { emitEvent: false }
    );

    this.formRevision.update(value => value + 1);
  }

  formatPrice(value: number): string {
    return this.printService.formatPrice(value);
  }

  private isValidId(value: number | null): value is number {
    return value !== null &&
      Number.isSafeInteger(value) &&
      value > 0;
  }
}