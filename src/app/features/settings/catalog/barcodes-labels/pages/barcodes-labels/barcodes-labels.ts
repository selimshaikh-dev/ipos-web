import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  signal,
  untracked
} from '@angular/core';

import { Router } from '@angular/router';
import { ProductCategoryService } from '../../../product-categories/service/product-category.service';
import { ProductBrandService } from '../../../product-brands/service/product-brand.service';
import { DecimalPipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';

import {
  FormBuilder,
  ReactiveFormsModule,
  Validators
} from '@angular/forms';

import {
  debounceTime,
  expand,
  EMPTY,
  reduce,
  finalize,
  Subject,
  Subscription
} from 'rxjs';

import {
  DEFAULT_PRODUCT_LABEL_CONTENT,
  DEFAULT_PRODUCT_LABEL_LAYOUT,
  PRODUCT_LABEL_LIMITS,
  PreparedProductLabel,
  ProductLabel,
  PrintableProductLabel,
  ProductLabelReadinessStatus,
  PRODUCT_LABEL_READINESS_OPTIONS,
  isPrintableProductLabel,
  ProductLabelBarcodeFormat,
  ProductLabelContentOptions,
  ProductLabelLayoutOptions,
  ProductLabelListQuery,
  ProductLabelOperation,
  ProductLabelPreparationRequest,
  ProductLabelPrinterDpi
} from '../../models/product-label.model';

import {
  ProductLabelService
} from '../../service/product-label.service';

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

type ProductLabelAction = 'preview' | 'print' | 'export';

interface ProductLabelSearchInput {
  term: string;
  companyId: number | null;
  version: number;
}

interface ProductLabelSizePreset {
  value: string;
  label: string;
  width: number;
  height: number;
}

interface ProductLabelOperationContext {
  companyId: number;
  request: ProductLabelPreparationRequest;
  version: number;
}

@Component({
  selector: 'app-barcodes-labels',
  standalone: true,
  imports: [
    ReactiveFormsModule,
    DecimalPipe
  ],
  templateUrl: './barcodes-labels.html',
  styleUrl: './barcodes-labels.scss',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class BarcodesLabels {

  // =========================================================
  // Dependencies
  // =========================================================

  private readonly router = inject(Router);
  private readonly categoryService = inject(ProductCategoryService);
  private readonly brandService = inject(ProductBrandService);
  private categorySubscription?: Subscription;
  private brandSubscription?: Subscription;
  private readonly formBuilder = inject(FormBuilder);
  private readonly productLabelService = inject(ProductLabelService);
  private readonly notificationService = inject(NotificationService);
  private readonly workspaceContext = inject(WorkspaceContextService);
  private readonly permissionService = inject(EffectivePermissionService);
  private readonly destroyRef = inject(DestroyRef);

  // =========================================================
  // Workspace
  //
  // The selected company is not an authorization boundary.
  // Every API operation is authorized by the backend.
  // =========================================================

  readonly companyId = this.workspaceContext.companyId;

  // =========================================================
  // Permissions
  // =========================================================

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

  // =========================================================
  // Label Configuration
  // =========================================================

  readonly limits = PRODUCT_LABEL_LIMITS;

  readonly barcodeFormats = [
    {
      value: ProductLabelBarcodeFormat.Auto,
      label: 'Automatic detection'
    },
    {
      value: ProductLabelBarcodeFormat.Ean13,
      label: 'EAN-13'
    },
    {
      value: ProductLabelBarcodeFormat.Code128,
      label: 'Code 128'
    }
  ];

  readonly printerResolutions: ProductLabelPrinterDpi[] = [
    203,
    300,
    600
  ];

  readonly labelSizePresets: ProductLabelSizePreset[] = [
    {
      value: '40x25',
      label: '40 × 25 mm',
      width: 40,
      height: 25
    },
    {
      value: '50x30',
      label: '50 × 30 mm — Standard',
      width: 50,
      height: 30
    },
    {
      value: '60x40',
      label: '60 × 40 mm',
      width: 60,
      height: 40
    },
    {
      value: '70x50',
      label: '70 × 50 mm',
      width: 70,
      height: 50
    },
    {
      value: '100x50',
      label: '100 × 50 mm',
      width: 100,
      height: 50
    }
  ];

  readonly selectedSizePreset = signal('50x30');

  // =========================================================
  // Directory State
  // =========================================================

  readonly labels = signal<ProductLabel[]>([]);

  readonly isLoadingLabels = signal(false);
  readonly directoryLoadFailed = signal(false);

  readonly searchTerm = signal('');
  readonly searchDraft = signal('');
  readonly readinessOptions = PRODUCT_LABEL_READINESS_OPTIONS.map(option => ({
    ...option,
    label: option.value === ProductLabelReadinessStatus.NoActiveSku
      ? 'No active product variant'
      : option.label
  }));
  readonly readinessStatus = signal(ProductLabelReadinessStatus.All);
  readonly categoryId = signal<number | null>(null);
  readonly brandId = signal<number | null>(null);
  readonly categories = signal<{ id: number; name: string }[]>([]);
  readonly brands = signal<{ id: number; name: string }[]>([]);
  readonly canViewCategories = computed(() => this.canView() &&
    this.permissionService.hasCompanyPermission(PermissionCodes.productCategories.view));
  readonly canViewBrands = computed(() => this.canView() &&
    this.permissionService.hasCompanyPermission(PermissionCodes.productBrands.view));
  readonly canManageSku = computed(() => this.canView() &&
    this.permissionService.hasCompanyPermission(PermissionCodes.products.view) &&
    this.permissionService.hasCompanyPermission(PermissionCodes.productVariants.view));
  readonly canManageBarcode = computed(() => this.canManageSku() &&
    this.permissionService.hasCompanyPermission(PermissionCodes.productBarcodes.view));
  readonly isLoadingCategories = signal(false);
  readonly isLoadingBrands = signal(false);
  readonly hasFilters = computed(() => this.categoryId() !== null ||
    this.brandId() !== null || this.readinessStatus() !== ProductLabelReadinessStatus.All);


  readonly pageNumber = signal(1);
  readonly pageSize = signal(20);

  readonly totalCount = signal(0);
  readonly totalPages = signal(0);

  readonly pageSizeOptions = [10, 20, 50, 100];

  readonly hasPreviousPage = computed(() =>
    this.pageNumber() > 1
  );

  readonly hasNextPage = computed(() =>
    this.pageNumber() < this.totalPages()
  );

  readonly firstRecord = computed(() =>
    this.labels().length === 0
      ? 0
      : (this.pageNumber() - 1) * this.pageSize() + 1
  );

  readonly lastRecord = computed(() =>
    this.labels().length === 0
      ? 0
      : Math.min(
          this.pageNumber() * this.pageSize(),
          this.totalCount()
        )
  );

  // =========================================================
  // Product Selection
  // =========================================================

  readonly selectedLabel = signal<PrintableProductLabel | null>(null);

  readonly hasSelectedLabel = computed(() =>
    this.selectedLabel() !== null
  );

  // =========================================================
  // Preview State
  // =========================================================

  readonly preparedLabel =
    signal<PreparedProductLabel | null>(null);

  readonly isPreparingPreview = signal(false);

  readonly previewFailed = signal(false);

  readonly previewBarcodeFormat = computed(() => {

    const format =
      this.preparedLabel()?.barcodeRendering.format;

    switch (format) {
      case ProductLabelBarcodeFormat.Ean13:
        return 'EAN-13';

      case ProductLabelBarcodeFormat.Code128:
        return 'Code 128';

      default:
        return 'Barcode';
    }
  });

  readonly previewBarcodeViewBox = computed(() => {

    const rendering =
      this.preparedLabel()?.barcodeRendering;

    return rendering
      ? `0 0 ${rendering.widthDots} 100`
      : '0 0 1 100';
  });

  readonly previewBarcodeHeight = computed(() => {

    const label = this.preparedLabel();

    return label
      ? this.calculateBarcodeHeight(
          label.layout,
          label.content
        )
      : 0;
  });

  // =========================================================
  // Print / Export State
  // =========================================================

  readonly isPrinting = signal(false);
  readonly isExporting = signal(false);

  readonly isProcessing = computed(() =>
    this.isPrinting() || this.isExporting()
  );

  readonly canExecutePrint = computed(() =>
    this.canPrint() &&
    this.preparedLabel() !== null &&
    !this.isPreparingPreview() &&
    !this.isProcessing()
  );

  readonly canExecuteExport = computed(() =>
    this.canExport() &&
    this.preparedLabel() !== null &&
    !this.isPreparingPreview() &&
    !this.isProcessing()
  );

  // =========================================================
  // Label Configuration Form
  // =========================================================

  readonly labelForm = this.formBuilder.nonNullable.group({

    widthMillimeters: [
      DEFAULT_PRODUCT_LABEL_LAYOUT.widthMillimeters,
      [
        Validators.required,
        Validators.min(
          PRODUCT_LABEL_LIMITS.minimumWidthMillimeters
        ),
        Validators.max(
          PRODUCT_LABEL_LIMITS.maximumWidthMillimeters
        )
      ]
    ],

    heightMillimeters: [
      DEFAULT_PRODUCT_LABEL_LAYOUT.heightMillimeters,
      [
        Validators.required,
        Validators.min(
          PRODUCT_LABEL_LIMITS.minimumHeightMillimeters
        ),
        Validators.max(
          PRODUCT_LABEL_LIMITS.maximumHeightMillimeters
        )
      ]
    ],

    paddingMillimeters: [
      DEFAULT_PRODUCT_LABEL_LAYOUT.paddingMillimeters,
      [
        Validators.required,
        Validators.min(
          PRODUCT_LABEL_LIMITS.minimumPaddingMillimeters
        ),
        Validators.max(
          PRODUCT_LABEL_LIMITS.maximumPaddingMillimeters
        )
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

    quantity: [
      1,
      [
        Validators.required,
        Validators.min(
          PRODUCT_LABEL_LIMITS.minimumQuantity
        ),
        Validators.max(
          PRODUCT_LABEL_LIMITS.maximumQuantity
        ),
        Validators.pattern(/^\d+$/)
      ]
    ],

    showCompanyName: [
      DEFAULT_PRODUCT_LABEL_CONTENT.showCompanyName
    ],

    showProductName: [
      DEFAULT_PRODUCT_LABEL_CONTENT.showProductName
    ],

    showSku: [
      DEFAULT_PRODUCT_LABEL_CONTENT.showSku
    ],

    showSellingPrice: [
      DEFAULT_PRODUCT_LABEL_CONTENT.showSellingPrice
    ],

    showBarcodeText: [
      DEFAULT_PRODUCT_LABEL_CONTENT.showBarcodeText
    ]
  });

  // =========================================================
  // Request Subscriptions
  // =========================================================

  private directorySubscription: Subscription | null = null;
  private previewSubscription: Subscription | null = null;
  private printSubscription: Subscription | null = null;
  private exportSubscription: Subscription | null = null;

  // =========================================================
  // Request Versions
  //
  // Prevent stale responses from updating another company
  // workspace or a previously selected product label.
  // =========================================================

  private directoryRequestVersion = 0;
  private previewRequestVersion = 0;
  private printRequestVersion = 0;
  private exportRequestVersion = 0;

  private searchInputVersion = 0;
  private configurationVersion = 0;

  private readonly searchInput =
    new Subject<ProductLabelSearchInput>();

  private readonly configurationInput =
    new Subject<number>();

  private activePrintWindow: Window | null = null;

  private readonly downloadUrls = new Set<string>();

  private readonly downloadTimers =
    new Set<ReturnType<typeof setTimeout>>();

  // =========================================================
  // Lifecycle
  // =========================================================

  constructor() {

    // ---------------------------------------------------------
    // Debounced directory search
    // ---------------------------------------------------------

    this.searchInput
      .pipe(
        debounceTime(300),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe(({ term, companyId, version }) => {

        if (
          version !== this.searchInputVersion ||
          companyId !== this.companyId() ||
          !this.isValidId(companyId) ||
          !this.canView()
        ) {
          return;
        }

        this.applySearch(term);
      });

    // ---------------------------------------------------------
    // Automatic label preview refresh
    // ---------------------------------------------------------

    this.labelForm.valueChanges
      .pipe(
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe(() => {

        this.updateSelectedSizePreset();

        this.cancelPreviewRequest();
        this.cancelPrintRequest();
        this.cancelExportRequest();

        this.preparedLabel.set(null);
        this.previewFailed.set(false);

        this.configurationInput.next(
          ++this.configurationVersion
        );
      });

    this.configurationInput
      .pipe(
        debounceTime(400),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe(version => {

        if (
          version !== this.configurationVersion ||
          !this.selectedLabel() ||
          !this.canView() ||
          this.labelForm.invalid ||
          this.getLayoutValidationMessage() !== null ||
          this.isProcessing()
        ) {
          return;
        }

        this.loadPreview(false);
      });

    // ---------------------------------------------------------
    // Workspace and permission changes
    // ---------------------------------------------------------

    effect(() => {

      const companyId = this.companyId();
      const canView = this.canView();

      untracked(() => {

        this.resetForCompanyChange();

        if (
          !this.isValidId(companyId) ||
          !canView
        ) {
          return;
        }

        this.loadLabels();
      });
    });

    effect(() => {
      const companyId = this.companyId();
      const allowed = this.canViewCategories();
      untracked(() => {
        this.categorySubscription?.unsubscribe();
        this.categories.set([]);
        this.isLoadingCategories.set(false);
        if (this.isValidId(companyId) && allowed) {
          this.loadCategories(companyId);
        } else if (this.categoryId() !== null) {
          this.categoryId.set(null);
          this.pageNumber.set(1);
          this.loadLabels();
        }
      });
    });

    effect(() => {
      const companyId = this.companyId();
      const allowed = this.canViewBrands();
      untracked(() => {
        this.brandSubscription?.unsubscribe();
        this.brands.set([]);
        this.isLoadingBrands.set(false);
        if (this.isValidId(companyId) && allowed) {
          this.loadBrands(companyId);
        } else if (this.brandId() !== null) {
          this.brandId.set(null);
          this.pageNumber.set(1);
          this.loadLabels();
        }
      });
    });

    effect(() => {

      const canPrint = this.canPrint();
      const canExport = this.canExport();

      untracked(() => {

        if (!canPrint) {
          this.cancelPrintRequest();
        }

        if (!canExport) {
          this.cancelExportRequest();
        }
      });
    });

    // ---------------------------------------------------------
    // Component cleanup
    // ---------------------------------------------------------

    this.destroyRef.onDestroy(() => {

      this.categorySubscription?.unsubscribe();
      this.brandSubscription?.unsubscribe();
      this.cancelAllRequests();
      this.releaseDownloadResources();

      this.searchInput.complete();
      this.configurationInput.complete();
    });
  }

  // =========================================================
  // Product Label Directory
  // =========================================================

  loadLabels(): void {

    const companyId = this.companyId();

    this.cancelDirectoryRequest();

    const version = this.directoryRequestVersion;

    if (
      !this.isValidId(companyId) ||
      !this.canView()
    ) {
      this.clearDirectory();
      return;
    }

    const query: ProductLabelListQuery = {
      search: this.searchTerm().trim() || undefined,
      categoryId: this.canViewCategories() ? this.categoryId() ?? undefined : undefined,
      brandId: this.canViewBrands() ? this.brandId() ?? undefined : undefined,
      readinessStatus: this.readinessStatus(),
      pageNumber: this.pageNumber(),
      pageSize: this.pageSize()
    };

    this.isLoadingLabels.set(true);
    this.directoryLoadFailed.set(false);

    this.directorySubscription = this.productLabelService
      .getProductLabels(companyId, query)
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => {

          if (
            version === this.directoryRequestVersion
          ) {
            this.isLoadingLabels.set(false);
          }
        })
      )
      .subscribe({

        next: result => {

          if (
            version !== this.directoryRequestVersion ||
            companyId !== this.companyId() ||
            !this.canView()
          ) {
            return;
          }

          this.labels.set(result.items);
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

          if (
            version !== this.directoryRequestVersion ||
            companyId !== this.companyId() ||
            !this.canView()
          ) {
            return;
          }

          this.clearDirectory();
          this.clearSelection();

          this.directoryLoadFailed.set(true);

          this.notificationService.error(
            this.getErrorMessage(
              error,
              'Unable to load product barcode labels.'
            ),
            { title: 'Label directory unavailable' }
          );
        }
      });
  }

  refreshDirectory(): void {

    if (
      this.isProcessing() ||
      !this.canView()
    ) {
      return;
    }

    ++this.searchInputVersion;

    this.searchTerm.set(this.searchDraft().trim());
    this.clearSelection();
    this.loadLabels();
  }

  // =========================================================
  // Unified Search
  // =========================================================

  onSearchInput(value: string): void {

    this.searchDraft.set(value.slice(0, PRODUCT_LABEL_LIMITS.maximumSearchLength));

    this.searchInput.next({
      term: value.slice(
        0,
        PRODUCT_LABEL_LIMITS.maximumSearchLength
      ),
      companyId: this.companyId(),
      version: ++this.searchInputVersion
    });
  }

  searchLabels(value: string): void {

    ++this.searchInputVersion;

    this.searchDraft.set(value.slice(0, PRODUCT_LABEL_LIMITS.maximumSearchLength));
    this.applySearch(value, true);
  }

  clearSearch(): void {

    ++this.searchInputVersion;

    this.searchDraft.set('');
    this.searchTerm.set('');
    this.clearSelection();
    this.pageNumber.set(1);

    this.loadLabels();
  }

  private applySearch(
    value: string,
    force = false
  ): void {

    const term = value
      .trim()
      .slice(
        0,
        PRODUCT_LABEL_LIMITS.maximumSearchLength
      );

    if (
      !force &&
      term === this.searchTerm()
    ) {
      return;
    }

    this.searchTerm.set(term);
    this.clearSelection();
    this.pageNumber.set(1);

    this.loadLabels();
  }

  // =========================================================
  // Reference filters and catalog shortcuts
  // =========================================================

  private loadCategories(companyId: number): void {
    const getPage = (pageNumber: number) => this.categoryService.getProductCategories(companyId, {
      includeInactive: false, isActive: true, pageNumber, pageSize: 100,
      sortBy: 'name', sortDirection: 'asc'
    });
    this.isLoadingCategories.set(true);
    this.categorySubscription = getPage(1).pipe(
      expand(page => page.pageNumber < page.totalPages ? getPage(page.pageNumber + 1) : EMPTY),
      reduce((items, page) => items.concat(page.items.map(item => ({ id: item.id, name: item.name }))), [] as { id: number; name: string }[]),
      takeUntilDestroyed(this.destroyRef),
      finalize(() => this.isLoadingCategories.set(false))
    ).subscribe({
      next: items => {
        if (companyId === this.companyId() && this.canViewCategories()) this.categories.set(items);
      },
      error: () => {
        if (companyId === this.companyId() && this.canViewCategories()) {
          this.notificationService.warning('Unable to load categories. Product search remains available.', { title: 'Category filter unavailable' });
        }
      }
    });
  }

  private loadBrands(companyId: number): void {
    const getPage = (pageNumber: number) => this.brandService.getProductBrands(companyId, {
      includeInactive: false, isActive: true, pageNumber, pageSize: 100,
      sortBy: 'name', sortDirection: 'asc'
    });
    this.isLoadingBrands.set(true);
    this.brandSubscription = getPage(1).pipe(
      expand(page => page.pageNumber < page.totalPages ? getPage(page.pageNumber + 1) : EMPTY),
      reduce((items, page) => items.concat(page.items.map(item => ({ id: item.id, name: item.name }))), [] as { id: number; name: string }[]),
      takeUntilDestroyed(this.destroyRef),
      finalize(() => this.isLoadingBrands.set(false))
    ).subscribe({
      next: items => {
        if (companyId === this.companyId() && this.canViewBrands()) this.brands.set(items);
      },
      error: () => {
        if (companyId === this.companyId() && this.canViewBrands()) {
          this.notificationService.warning('Unable to load brands. Product search remains available.', { title: 'Brand filter unavailable' });
        }
      }
    });
  }

  changeCategory(value: string | number | null): void {
    if (!this.canViewCategories() || this.isProcessing()) return;
    const id = Number(value);
    if (id !== 0 && !this.categories().some(item => item.id === id)) return;
    this.categoryId.set(id || null);
    this.applyFilters();
  }

  changeBrand(value: string | number | null): void {
    if (!this.canViewBrands() || this.isProcessing()) return;
    const id = Number(value);
    if (id !== 0 && !this.brands().some(item => item.id === id)) return;
    this.brandId.set(id || null);
    this.applyFilters();
  }

  changeReadiness(value: string | number): void {
    if (!this.canView() || this.isProcessing()) return;
    const status = Number(value);
    if (!this.readinessOptions.some(item => item.value === status)) return;
    this.readinessStatus.set(status);
    this.applyFilters();
  }

  clearFilters(): void {
    if (!this.canView() || this.isProcessing()) return;
    this.categoryId.set(null);
    this.brandId.set(null);
    this.readinessStatus.set(ProductLabelReadinessStatus.All);
    this.applyFilters();
  }

  resetDirectoryFilters(): void {
    if (!this.canView() || this.isProcessing()) {
      return;
    }

    ++this.searchInputVersion;
    this.searchDraft.set('');
    this.searchTerm.set('');
    this.clearFilters();
  }

  private applyFilters(): void {
    ++this.searchInputVersion;
    this.searchTerm.set(this.searchDraft().trim());
    this.clearSelection();
    this.pageNumber.set(1);
    this.loadLabels();
  }

  isPrintable(label: ProductLabel): boolean {
    return isPrintableProductLabel(label);
  }

  readinessLabel(label: ProductLabel): string {
    return this.readinessOptions.find(option => option.value === label.readinessStatus)?.label ?? 'Unavailable';
  }

  directoryRowKey(label: ProductLabel): string {
    return `${label.productId}:${label.productVariantId ?? 'none'}:${label.barcodeId ?? 'none'}`;
  }

  manageSku(label: ProductLabel): void {
    if (!this.canManageSku()) return;
    this.openCatalog(label, 'sku');
  }

  manageBarcode(label: ProductLabel): void {
    if (!this.canManageBarcode() || !this.isValidId(label.productVariantId)) return;
    this.openCatalog(label, 'barcode');
  }

  private openCatalog(label: ProductLabel, section: 'sku' | 'barcode'): void {
    if (!this.canView() || this.isProcessing() || !this.isValidId(this.companyId()) ||
        !this.labels().some(item => this.directoryRowKey(item) === this.directoryRowKey(label))) return;
    this.clearSelection();
    this.notificationService.info(
      `Find ${label.productName} (${label.productCode}) in Product Catalog to ${section === 'sku' ? 'manage its variants' : 'manage its barcode'}.`,
      { title: 'Opening Product Catalog' }
    );

    void this.router.navigate(['/settings/catalog/products'], {
      queryParams: { productId: label.productId, productVariantId: label.productVariantId, section }
    }).then(navigated => {
      if (!navigated) this.notificationService.warning('Unable to open Product Catalog.', { title: 'Navigation unavailable' });
    }).catch(() => this.notificationService.error('Unable to open Product Catalog.', { title: 'Navigation failed' }));
  }

  // =========================================================
  // Pagination
  // =========================================================

  previousPage(): void {

    if (
      this.isLoadingLabels() ||
      !this.hasPreviousPage()
    ) {
      return;
    }

    this.pageNumber.update(page =>
      Math.max(1, page - 1)
    );

    this.loadLabels();
  }

  nextPage(): void {

    if (
      this.isLoadingLabels() ||
      !this.hasNextPage()
    ) {
      return;
    }

    this.pageNumber.update(page => page + 1);

    this.loadLabels();
  }

  changePageSize(size: number): void {

    if (
      !Number.isInteger(size) ||
      size < 1 ||
      size > PRODUCT_LABEL_LIMITS.maximumPageSize
    ) {
      return;
    }

    this.pageSize.set(size);
    this.pageNumber.set(1);

    this.loadLabels();
  }

  // =========================================================
  // Product and Barcode Selection
  // =========================================================

  selectLabel(label: ProductLabel): void {

    if (this.isLoadingLabels() || !isPrintableProductLabel(label)) {
      return;
    }

    const companyId = this.companyId();

    if (
      !this.isValidId(companyId) ||
      !this.canView() ||
      this.isProcessing() ||
      !this.isValidId(label.productId) ||
      !this.isValidId(label.productVariantId) ||
      !this.isValidId(label.barcodeId)
    ) {
      return;
    }

    const currentLabel = this.labels().find(item =>
      item.productId === label.productId &&
      item.productVariantId === label.productVariantId &&
      item.barcodeId === label.barcodeId
    );

    if (!isPrintableProductLabel(currentLabel)) {
      return;
    }

    this.cancelPreviewRequest();

    ++this.configurationVersion;

    this.selectedLabel.set(currentLabel);
    this.preparedLabel.set(null);
    this.previewFailed.set(false);

    this.loadPreview();

    if (typeof window !== 'undefined' && window.matchMedia('(max-width: 767px)').matches) {
      document.getElementById('selected-label-panel')?.scrollIntoView({ block: 'start' });
    }
  }

  clearSelection(): void {

    ++this.configurationVersion;

    this.cancelPreviewRequest();
    this.cancelPrintRequest();
    this.cancelExportRequest();

    this.selectedLabel.set(null);
    this.preparedLabel.set(null);
    this.previewFailed.set(false);
  }

  isSelected(label: ProductLabel): boolean {

    const selected = this.selectedLabel();

    return (
      selected !== null &&
      selected.productId === label.productId &&
      selected.productVariantId === label.productVariantId &&
      selected.barcodeId === label.barcodeId
    );
  }

  // =========================================================
  // Label Configuration
  // =========================================================

  changeLabelSizePreset(value: string): void {

    if (this.isProcessing()) {
      return;
    }

    if (value === 'custom') {

      this.selectedSizePreset.set('custom');
      return;
    }

    const preset = this.labelSizePresets.find(
      item => item.value === value
    );

    if (!preset) {
      return;
    }

    this.selectedSizePreset.set(preset.value);

    this.labelForm.patchValue({
      widthMillimeters: preset.width,
      heightMillimeters: preset.height
    });
  }

  resetLabelConfiguration(): void {

    if (this.isProcessing()) {
      return;
    }

    this.resetForm();

    this.notificationService.success(
      'Default label configuration restored.',
      { title: 'Label settings reset' }
    );
  }

  private resetForm(): void {

    this.labelForm.reset({
      ...DEFAULT_PRODUCT_LABEL_LAYOUT,
      ...DEFAULT_PRODUCT_LABEL_CONTENT,
      quantity: 1
    });

    this.selectedSizePreset.set('50x30');
  }

  private updateSelectedSizePreset(): void {

    const value = this.labelForm.getRawValue();

    const preset = this.labelSizePresets.find(item =>
      item.width === value.widthMillimeters &&
      item.height === value.heightMillimeters
    );

    this.selectedSizePreset.set(
      preset?.value ?? 'custom'
    );
  }

  // =========================================================
  // Live Label Preview
  // =========================================================

  refreshPreview(): void {

    if (this.isProcessing()) {
      return;
    }

    ++this.configurationVersion;

    this.loadPreview();
  }

  loadPreview(showValidationFeedback = true): void {

    if (this.isProcessing()) {
      return;
    }

    this.cancelPreviewRequest();

    this.preparedLabel.set(null);
    this.previewFailed.set(false);

    const companyId = this.companyId();

    const request = this.buildPreparationRequest(
      'preview',
      showValidationFeedback
    );

    if (
      !this.isValidId(companyId) ||
      !request
    ) {
      return;
    }

    const version = this.previewRequestVersion;

    this.isPreparingPreview.set(true);

    this.previewSubscription = this.productLabelService
      .previewProductLabel(companyId, request)
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => {

          if (
            version === this.previewRequestVersion
          ) {
            this.isPreparingPreview.set(false);
          }
        })
      )
      .subscribe({

        next: prepared => {

          if (
            !this.isCurrentPreview(
              companyId,
              request,
              version
            )
          ) {
            return;
          }

          if (
            !this.isMatchingPreparedLabel(
              prepared,
              companyId,
              request,
              ProductLabelOperation.Preview
            )
          ) {
            this.previewFailed.set(true);

            this.notificationService.error(
              'The server returned invalid label information.',
              { title: 'Preview unavailable' }
            );

            return;
          }

          this.preparedLabel.set(prepared);
          this.previewFailed.set(false);
        },

        error: (error: HttpErrorResponse) => {

          if (
            !this.isCurrentPreview(
              companyId,
              request,
              version
            )
          ) {
            return;
          }

          this.preparedLabel.set(null);
          this.previewFailed.set(true);

          this.notificationService.error(
            this.getErrorMessage(
              error,
              'Unable to prepare the barcode label preview.'
            ),
            { title: 'Label preview failed' }
          );
        }
      });
  }

  // =========================================================
  // Thermal Label Printing
  //
  // Fresh server-side print authorization is required.
  // Preview data alone is not used to authorize printing.
  //
  // Browser printing requires a correctly configured printer
  // driver, matching paper dimensions and actual-size scaling.
  // =========================================================

  printLabel(): void {

    if (this.isProcessing()) {
      return;
    }

    const companyId = this.companyId();

    const request = this.buildPreparationRequest(
      'print'
    );

    if (
      !this.isValidId(companyId) ||
      !request
    ) {
      return;
    }

    this.cancelPrintRequest();

    // Open synchronously from the user action to avoid
    // browser popup restrictions.

    const printWindow = window.open(
      '',
      '_blank',
      'width=820,height=680'
    );

    if (!printWindow) {

      this.notificationService.error(
        'Allow browser popups and try printing again.',
        { title: 'Print window blocked' }
      );

      return;
    }

    printWindow.opener = null;

    this.activePrintWindow = printWindow;

    this.initializePrintWindow(printWindow);

    const version = this.printRequestVersion;

    this.isPrinting.set(true);

    this.printSubscription = this.productLabelService
      .prepareProductLabelPrint(companyId, request)
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => {

          if (
            version === this.printRequestVersion
          ) {
            this.isPrinting.set(false);
          }
        })
      )
      .subscribe({

        next: prepared => {

          if (
            !this.isCurrentPrint(
              companyId,
              request,
              version
            )
          ) {
            this.closePrintWindow(printWindow);
            return;
          }

          if (
            !this.isMatchingPreparedLabel(
              prepared,
              companyId,
              request,
              ProductLabelOperation.Print
            )
          ) {
            this.closePrintWindow(printWindow);

            this.notificationService.error(
              'The server returned invalid print information.',
              { title: 'Label printing failed' }
            );

            return;
          }

          if (printWindow.closed) {

            this.activePrintWindow = null;

            this.notificationService.info(
              'The print window was closed.',
              { title: 'Printing cancelled' }
            );

            return;
          }

          try {

            this.renderPrintDocument(
              printWindow,
              prepared
            );

            printWindow.addEventListener(
              'afterprint',
              () => this.closePrintWindow(printWindow),
              { once: true }
            );

            // Revalidate immediately before opening
            // the browser print dialog.

            if (
              !this.isCurrentPrint(
                companyId,
                request,
                version
              )
            ) {
              this.closePrintWindow(printWindow);
              return;
            }

            printWindow.focus();
            printWindow.print();

            this.notificationService.info(
              'Select the printer and matching label size. Use 100% scale with headers and footers disabled.',
              { title: 'Label print prepared' }
            );

          } catch {

            this.closePrintWindow(printWindow);

            this.notificationService.error(
              'Unable to open the product label print dialog.',
              { title: 'Label printing failed' }
            );
          }
        },

        error: (error: HttpErrorResponse) => {

          this.closePrintWindow(printWindow);

          if (
            !this.isCurrentPrint(
              companyId,
              request,
              version
            )
          ) {
            return;
          }

          this.notificationService.error(
            this.getErrorMessage(
              error,
              'Unable to prepare the product label for printing.'
            ),
            { title: 'Label printing failed' }
          );
        }
      });
  }

  // =========================================================
  // PDF Export
  //
  // The backend regenerates the PDF from current authorized
  // company-scoped product and barcode information.
  // =========================================================

  exportPdf(): void {

    if (this.isProcessing()) {
      return;
    }

    const companyId = this.companyId();

    const request = this.buildPreparationRequest(
      'export'
    );

    if (
      !this.isValidId(companyId) ||
      !request
    ) {
      return;
    }

    this.cancelExportRequest();

    const version = this.exportRequestVersion;

    this.isExporting.set(true);

    this.exportSubscription = this.productLabelService
      .exportProductLabelPdf(companyId, request)
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => {

          if (
            version === this.exportRequestVersion
          ) {
            this.isExporting.set(false);
          }
        })
      )
      .subscribe({

        next: pdf => {

          if (
            !this.isCurrentExport(
              companyId,
              request,
              version
            )
          ) {
            return;
          }

          if (
            pdf.size === 0 ||
            !pdf.type.toLowerCase().startsWith(
              'application/pdf'
            )
          ) {
            this.notificationService.error(
              'The server did not return a valid PDF document.',
              { title: 'PDF export failed' }
            );

            return;
          }

          try {

            const fileName =
              `iPOS-Labels-${companyId}-` +
              `${request.productVariantId}-` +
              `${request.barcodeId}.pdf`;

            this.downloadPdf(
              pdf,
              fileName
            );

            this.notificationService.success(
              'Your product label PDF is ready. Download initiated.',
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

          const context: ProductLabelOperationContext = {
            companyId,
            request,
            version
          };

          void this.handlePdfExportError(
            error,
            context
          );
        }
      });
  }

  private async handlePdfExportError(
    error: HttpErrorResponse,
    context: ProductLabelOperationContext
  ): Promise<void> {

    let message = this.getErrorMessage(
      error,
      'Unable to export the product label PDF.'
    );

    // Binary API requests may return JSON errors as Blob.

    if (
      error.status === 400 &&
      error.error instanceof Blob &&
      error.error.size <= 16384
    ) {
      try {

        const response = JSON.parse(
          await error.error.text()
        ) as {
          message?: unknown;
        };

        if (
          typeof response.message === 'string' &&
          response.message.trim()
        ) {
          message = response.message
            .trim()
            .slice(0, 500);
        }

      } catch {
        // Preserve the safe fallback message.
      }
    }

    if (
      !this.isCurrentExport(
        context.companyId,
        context.request,
        context.version
      )
    ) {
      return;
    }

    this.notificationService.error(
      message,
      { title: 'PDF export failed' }
    );
  }

  // =========================================================
  // Label Request Preparation
  // =========================================================

  private buildPreparationRequest(
    action: ProductLabelAction,
    showFeedback = true
  ): ProductLabelPreparationRequest | null {

    const companyId = this.companyId();
    const selected = this.selectedLabel();

    if (
      !this.isValidId(companyId) ||
      !this.canView()
    ) {

      if (showFeedback) {

        this.notificationService.error(
          'Select an authorized company workspace.',
          { title: 'Company access required' }
        );
      }

      return null;
    }

    if (
      (action === 'print' && !this.canPrint()) ||
      (action === 'export' && !this.canExport())
    ) {

      if (showFeedback) {

        this.notificationService.error(
          'You do not have permission to perform this label operation.',
          { title: 'Access restricted' }
        );
      }

      return null;
    }

    if (!selected) {

      if (showFeedback) {

        this.notificationService.warning(
          'Select a product barcode before continuing.',
          { title: 'Product selection required' }
        );
      }

      return null;
    }

    if (this.labelForm.invalid) {

      if (showFeedback) {
        this.labelForm.markAllAsTouched();
      }

      return null;
    }

    const validationMessage =
      this.getLayoutValidationMessage();

    if (validationMessage) {

      if (showFeedback) {

        this.notificationService.warning(
          validationMessage,
          { title: 'Review label configuration' }
        );
      }

      return null;
    }

    const value = this.labelForm.getRawValue();

    if (
      action === 'export' &&
      value.widthMillimeters > 200
    ) {

      if (showFeedback) {

        this.notificationService.warning(
          'The selected label width exceeds the A4 printable area. Select a width of 200 mm or less.',
          { title: 'A4 label configuration' }
        );
      }

      return null;
    }

    return {
      productId: selected.productId,
      productVariantId: selected.productVariantId,
      barcodeId: selected.barcodeId,

      quantity: value.quantity,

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

  // =========================================================
  // Physical Layout Validation
  //
  // Aligned with the current backend PDF layout policy.
  // Server-side validation remains authoritative.
  // =========================================================

  getLayoutValidationMessage(): string | null {

    const value = this.labelForm.getRawValue();

    if (
      !Number.isFinite(value.widthMillimeters) ||
      !Number.isFinite(value.heightMillimeters) ||
      !Number.isFinite(value.paddingMillimeters)
    ) {
      return 'Enter valid label dimensions.';
    }

    if (
      value.widthMillimeters <
        PRODUCT_LABEL_LIMITS.minimumWidthMillimeters ||
      value.widthMillimeters >
        PRODUCT_LABEL_LIMITS.maximumWidthMillimeters ||
      value.heightMillimeters <
        PRODUCT_LABEL_LIMITS.minimumHeightMillimeters ||
      value.heightMillimeters >
        PRODUCT_LABEL_LIMITS.maximumHeightMillimeters ||
      value.paddingMillimeters <
        PRODUCT_LABEL_LIMITS.minimumPaddingMillimeters ||
      value.paddingMillimeters >
        PRODUCT_LABEL_LIMITS.maximumPaddingMillimeters
    ) {
      return 'Label dimensions are outside the supported range.';
    }

    if (
      !Number.isInteger(value.quantity) ||
      value.quantity <
        PRODUCT_LABEL_LIMITS.minimumQuantity ||
      value.quantity >
        PRODUCT_LABEL_LIMITS.maximumQuantity
    ) {
      return 'Label quantity must be a whole number between 1 and 500.';
    }

    if (
      !this.printerResolutions.includes(
        value.printerDpi
      )
    ) {
      return 'Select a supported printer resolution.';
    }

    if (
      !this.barcodeFormats.some(
        item => item.value === value.barcodeFormat
      )
    ) {
      return 'Select a supported barcode format.';
    }

    const availableWidth =
      value.widthMillimeters -
      (value.paddingMillimeters * 2);

    if (
      availableWidth <
      PRODUCT_LABEL_LIMITS.minimumBarcodeWidthMillimeters
    ) {
      return 'The selected label width and padding do not provide sufficient barcode space.';
    }

    if (
      availableWidth > 200
    ) {
      return 'The available barcode width cannot exceed 200 mm.';
    }

    const barcodeHeight = this.calculateBarcodeHeight(
      value,
      value
    );

    if (
      barcodeHeight <
      PRODUCT_LABEL_LIMITS.minimumBarcodeHeightMillimeters
    ) {
      return 'Increase the label height or reduce the displayed information to provide sufficient barcode space.';
    }

    return null;
  }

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
  // Response and Request Scope Validation
  // =========================================================

  private isCurrentPreview(
    companyId: number,
    request: ProductLabelPreparationRequest,
    version: number
  ): boolean {

    return (
      version === this.previewRequestVersion &&
      this.canView() &&
      this.isCurrentSelection(companyId, request)
    );
  }

  private isCurrentPrint(
    companyId: number,
    request: ProductLabelPreparationRequest,
    version: number
  ): boolean {

    return (
      version === this.printRequestVersion &&
      this.canPrint() &&
      this.isCurrentSelection(companyId, request)
    );
  }

  private isCurrentExport(
    companyId: number,
    request: ProductLabelPreparationRequest,
    version: number
  ): boolean {

    return (
      version === this.exportRequestVersion &&
      this.canExport() &&
      this.isCurrentSelection(companyId, request)
    );
  }

  private isCurrentSelection(
    companyId: number,
    request: ProductLabelPreparationRequest
  ): boolean {

    const selected = this.selectedLabel();

    return (
      this.companyId() === companyId &&
      selected !== null &&
      selected.productId === request.productId &&
      selected.productVariantId ===
        request.productVariantId &&
      selected.barcodeId === request.barcodeId
    );
  }

  private isMatchingPreparedLabel(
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
  //
  // Product information is inserted using textContent.
  // Barcode geometry is rendered using SVG DOM elements.
  //
  // No innerHTML, document.write or sanitizer bypass is used.
  // =========================================================

  private initializePrintWindow(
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

  private renderPrintDocument(
    printWindow: Window,
    label: PreparedProductLabel
  ): void {

    const document = printWindow.document;

    const layout = label.layout;

    document.title = 'Product Barcode Labels | iPOS';

    document.documentElement.lang = 'en';

    document.head.replaceChildren();
    document.body.replaceChildren();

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
  // PDF Download
  // =========================================================

  private downloadPdf(
    pdf: Blob,
    fileName: string
  ): void {

    const url = URL.createObjectURL(pdf);

    this.downloadUrls.add(url);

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

        this.downloadUrls.delete(url);
        this.downloadTimers.delete(timer);

      }, 30000);

      this.downloadTimers.add(timer);
    }
  }

  private releaseDownloadResources(): void {

    for (const timer of this.downloadTimers) {
      clearTimeout(timer);
    }

    for (const url of this.downloadUrls) {
      URL.revokeObjectURL(url);
    }

    this.downloadTimers.clear();
    this.downloadUrls.clear();
  }

  // =========================================================
  // Workspace Reset
  // =========================================================

  private resetForCompanyChange(): void {

    this.cancelAllRequests();
    this.releaseDownloadResources();

    ++this.searchInputVersion;
    ++this.configurationVersion;

    this.searchDraft.set('');
    this.searchTerm.set('');
    this.categoryId.set(null);
    this.brandId.set(null);
    this.readinessStatus.set(ProductLabelReadinessStatus.All);

    this.pageNumber.set(1);
    this.pageSize.set(20);

    this.clearDirectory();

    this.selectedLabel.set(null);
    this.preparedLabel.set(null);

    this.directoryLoadFailed.set(false);
    this.previewFailed.set(false);

    this.labelForm.reset(
      {
        ...DEFAULT_PRODUCT_LABEL_LAYOUT,
        ...DEFAULT_PRODUCT_LABEL_CONTENT,
        quantity: 1
      },
      {
        emitEvent: false
      }
    );

    this.selectedSizePreset.set('50x30');
  }

  private clearDirectory(): void {

    this.labels.set([]);
    this.totalCount.set(0);
    this.totalPages.set(0);
  }

  // =========================================================
  // Request Cancellation
  // =========================================================

  private cancelAllRequests(): void {

    this.cancelDirectoryRequest();
    this.cancelPreviewRequest();
    this.cancelPrintRequest();
    this.cancelExportRequest();
  }

  private cancelDirectoryRequest(): void {

    ++this.directoryRequestVersion;

    this.directorySubscription?.unsubscribe();
    this.directorySubscription = null;

    this.isLoadingLabels.set(false);
  }

  private cancelPreviewRequest(): void {

    ++this.previewRequestVersion;

    this.previewSubscription?.unsubscribe();
    this.previewSubscription = null;

    this.isPreparingPreview.set(false);
  }

  private cancelPrintRequest(): void {

    ++this.printRequestVersion;

    this.printSubscription?.unsubscribe();
    this.printSubscription = null;

    this.isPrinting.set(false);

    if (this.activePrintWindow) {

      this.closePrintWindow(
        this.activePrintWindow
      );
    }
  }

  private cancelExportRequest(): void {

    ++this.exportRequestVersion;

    this.exportSubscription?.unsubscribe();
    this.exportSubscription = null;

    this.isExporting.set(false);
  }

  private closePrintWindow(
    printWindow: Window
  ): void {

    if (!printWindow.closed) {
      printWindow.close();
    }

    if (
      this.activePrintWindow === printWindow
    ) {
      this.activePrintWindow = null;
    }
  }

  // =========================================================
  // Presentation Utilities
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

  private isValidId(
    value: number | null
  ): value is number {

    return (
      value !== null &&
      Number.isSafeInteger(value) &&
      value > 0
    );
  }

  // =========================================================
  // Global Notification Error Mapping
  //
  // Technical exception details are not displayed.
  // Expected validation messages are presented as toast.
  // =========================================================

  private getErrorMessage(
    error: HttpErrorResponse,
    fallback: string
  ): string {

    if (error.status === 0) {
      return 'Unable to connect to the server. Check your connection.';
    }

    if (error.status === 400) {

      const message = error.error?.message;

      return (
        typeof message === 'string' &&
        message.trim()
      )
        ? message.trim().slice(0, 500)
        : 'Invalid label configuration. Review the information and try again.';
    }

    if (error.status === 401) {
      return 'Your session is unavailable or has expired. Sign in again.';
    }

    if (error.status === 403) {
      return 'You do not have permission to perform this label operation.';
    }

    if (error.status === 404) {
      return 'The selected company, product, SKU or barcode is unavailable.';
    }

    if (error.status === 409) {
      return 'The selected product information has changed. Refresh and try again.';
    }

    if (error.status === 429) {
      return 'Too many requests. Please try again shortly.';
    }

    return fallback;
  }
}