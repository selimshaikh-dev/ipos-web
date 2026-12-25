import { A11yModule } from '@angular/cdk/a11y';
import { DecimalPipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import {
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  signal,
  untracked
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import {
  AbstractControl,
  FormArray,
  FormBuilder,
  FormControl,
  FormGroup,
  ReactiveFormsModule,
  ValidationErrors,
  Validators
} from '@angular/forms';
import {
  debounceTime,
  finalize,
  map,
  Observable,
  Subject,
  Subscription
} from 'rxjs';

import {
  ChangeProductBundleStatusRequest,
  CreateProductBundleRequest,
  EligibleProductBundleVariant,
  EligibleProductBundleVariantListQuery,
  ProductBundle,
  ProductBundleDetails,
  ProductBundleItemInput,
  ProductBundleListQuery,
  ProductBundleVariantSelectionType,
  UpdateProductBundleRequest
} from '../../models/product-bundle.model';
import { ProductBundleService } from '../../service/product-bundle.service';

import { AuthService } from '../../../../../../core/auth/services/auth.service';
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

type ProductBundleActiveView = 'directory' | 'details';
type ProductBundleEditorMode = 'create' | 'edit';
type ProductBundleSortBy = NonNullable<ProductBundleListQuery['sortBy']>;
type ProductBundleSortDirection = 'asc' | 'desc';
type ProductBundleMutation = 'create' | 'update' | 'activate' | 'deactivate';

interface BundleRequestScope {
  companyId: number;
  sessionGeneration: number;
  permissionSignature: string;
}

interface BundleSearchInput {
  scope: BundleRequestScope;
  version: number;
}

interface BundleRequestSlot {
  version: number;
  subscription: Subscription | null;
}

type BundleVariantSummary = Pick<
  EligibleProductBundleVariant,
  'productVariantId' | 'productId' | 'productCode' | 'productName' | 'sku' | 'sellingPrice'
>;

interface BundleComponentSummary {
  productVariantId: number;
  productId: number;
  productCode: string;
  productName: string;
  sku: string;
  sellingPrice: number;
  unitOfMeasureId: number;
  unitOfMeasureName: string;
  unitOfMeasureSymbol: string;
  isProductActive: boolean;
  isProductVariantActive: boolean;
  isUnitOfMeasureActive: boolean;
}

type BundleItemForm = FormGroup<{
  variant: FormControl<BundleComponentSummary>;
  quantity: FormControl<string>;
}>;

interface BundlePriceSummary {
  componentsTotal: number;
  bundleSellingPrice: number;
  difference: number;
  savingsPercentage: number | null;
}

interface BundlePriceItem {
  sellingPrice: number;
  quantity: string | number;
}

interface BundleStatusConfirmation {
  bundleId: number;
  productName: string;
  sku: string;
  isActive: boolean;
  rowVersion: string;
}

// =========================================================
// Bundle Quantity Validation
//
// Preserve the entered decimal text until submission.
// Do not silently round quantities when converting to JSON.
// =========================================================

function parseBundleQuantity(value: string): number | null {
  const text = value.trim();

  if (!/^\d+(?:\.\d{1,4})?$/.test(text)) {
    return null;
  }

  const [whole = '', fraction = ''] = text.split('.');
  const integerPart = whole.replace(/^0+(?=\d)/, '');
  const decimalPart = fraction.replace(/0+$/, '');
  const normalized = decimalPart
    ? `${integerPart}.${decimalPart}`
    : integerPart;

  const quantity = Number(normalized);

  if (
    !Number.isFinite(quantity) ||
    quantity <= 0 ||
    !Number.isSafeInteger(Math.round(quantity * 10000)) ||
    String(quantity) !== normalized
  ) {
    return null;
  }

  return quantity;
}

function bundleQuantityValidator(control: AbstractControl): ValidationErrors | null {
  const value: unknown = control.value;

  return typeof value === 'string' && parseBundleQuantity(value) !== null
    ? null
    : { bundleQuantity: true };
}

// =========================================================
// Bundle Price Comparison
//
// Compare current catalog selling prices only. Round each
// extended component amount to two decimal places before
// summing, using integer arithmetic to avoid floating-point
// rounding errors. These values are display-only and do not
// change the product price, tax, stock or save request.
// =========================================================

function getLineTotalMinorUnits(
  sellingPrice: number,
  quantity: string | number
): bigint | null {
  if (!Number.isFinite(sellingPrice) || sellingPrice < 0) {
    return null;
  }

  const parsedQuantity = parseBundleQuantity(String(quantity));
  if (parsedQuantity === null) {
    return null;
  }

  const priceText = String(sellingPrice);

  if (!/^\d+(?:\.\d+)?$/.test(priceText)) {
    return null;
  }

  const [whole = '0', fraction = ''] = priceText.split('.');
  const priceUnits = BigInt(whole + fraction);
  const quantityUnits = BigInt(Math.round(parsedQuantity * 10000));

  const denominator = 10n ** BigInt(fraction.length) * 10000n;
  const numerator = priceUnits * quantityUnits * 100n;

  // Round positive amounts half up to the nearest minor unit.
  const minorUnits = (numerator + denominator / 2n) / denominator;

  return minorUnits <= BigInt(Number.MAX_SAFE_INTEGER)
    ? minorUnits
    : null;
}

function calculateBundlePriceSummary(
  sellingPrice: number,
  items: readonly BundlePriceItem[]
): BundlePriceSummary | null {
  if (!items.length) {
    return null;
  }

  const bundleMinorUnits = getLineTotalMinorUnits(sellingPrice, 1);
  if (bundleMinorUnits === null) {
    return null;
  }

  let componentsMinorUnits = 0n;

  for (const item of items) {
    const amount = getLineTotalMinorUnits(item.sellingPrice, item.quantity);

    if (amount === null) {
      return null;
    }

    componentsMinorUnits += amount;

    if (componentsMinorUnits > BigInt(Number.MAX_SAFE_INTEGER)) {
      return null;
    }
  }

  const differenceMinorUnits = componentsMinorUnits - bundleMinorUnits;

  return {
    componentsTotal: Number(componentsMinorUnits) / 100,
    bundleSellingPrice: Number(bundleMinorUnits) / 100,
    difference: Number(differenceMinorUnits) / 100,
    savingsPercentage: componentsMinorUnits > 0n && differenceMinorUnits > 0n
      ? Number(differenceMinorUnits) / Number(componentsMinorUnits) * 100
      : null
  };
}

@Component({
  selector: 'app-product-bundles',
  imports: [ReactiveFormsModule, DecimalPipe, A11yModule],
  templateUrl: './product-bundles.html',
  styleUrl: './product-bundles.scss'
})
export class ProductBundles {

  // =========================================================
  // Dependencies
  // =========================================================

  private readonly formBuilder = inject(FormBuilder);
  private readonly bundleService = inject(ProductBundleService);
  private readonly notificationService = inject(NotificationService);
  private readonly workspaceContext = inject(WorkspaceContextService);
  private readonly permissionService = inject(EffectivePermissionService);
  private readonly auth = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);

  // =========================================================
  // Workspace and Permissions
  // =========================================================

  readonly companyId = this.workspaceContext.companyId;
  readonly companyDisplayName = this.workspaceContext.companyDisplayName;
  readonly permissionStatus = this.permissionService.companyStatus;

  readonly canView = computed(() =>
    this.permissionService.hasCompanyPermission(PermissionCodes.productBundles.view)
  );

  readonly canCreate = computed(() =>
    this.permissionService.hasCompanyPermission(PermissionCodes.productBundles.create)
  );

  readonly canUpdate = computed(() =>
    this.permissionService.hasCompanyPermission(PermissionCodes.productBundles.update)
  );

  readonly canActivate = computed(() =>
    this.permissionService.hasCompanyPermission(PermissionCodes.productBundles.activate)
  );

  readonly canDeactivate = computed(() =>
    this.permissionService.hasCompanyPermission(PermissionCodes.productBundles.deactivate)
  );

  private readonly permissionSignature = computed(() =>
    [
      this.canView(),
      this.canCreate(),
      this.canUpdate(),
      this.canActivate(),
      this.canDeactivate()
    ].join(':')
  );

  // =========================================================
  // Directory State
  // =========================================================

  readonly activeView = signal<ProductBundleActiveView>('directory');
  readonly bundles = signal<ProductBundle[]>([]);
  readonly isLoadingBundles = signal(false);
  readonly directoryFailed = signal(false);
  readonly totalCount = signal(0);
  readonly totalPages = signal(0);
  readonly pageNumber = signal(1);
  readonly pageSize = signal(20);
  readonly pageSizeOptions = [10, 20, 50, 100] as const;

  readonly searchTerm = signal('');
  readonly selectedIsActive = signal<boolean | null>(null);
  readonly sortBy = signal<ProductBundleSortBy>('name');
  readonly sortDirection = signal<ProductBundleSortDirection>('asc');

  readonly hasPreviousPage = computed(() => this.pageNumber() > 1);
  readonly hasNextPage = computed(() => this.pageNumber() < this.totalPages());
  readonly firstRecord = computed(() =>
    this.totalCount() === 0 ? 0 : (this.pageNumber() - 1) * this.pageSize() + 1
  );
  readonly lastRecord = computed(() =>
    Math.min(this.pageNumber() * this.pageSize(), this.totalCount())
  );

  private readonly searchInput = new Subject<BundleSearchInput>();
  private searchInputVersion = 0;

  // =========================================================
  // Details State
  // =========================================================

  readonly selectedBundle = signal<ProductBundleDetails | null>(null);
  readonly selectedBundleId = signal<number | null>(null);
  readonly isLoadingBundleDetails = signal(false);
  readonly detailsFailed = signal(false);

  readonly detailsPriceSummary = computed(() => {
    const bundle = this.selectedBundle();

    return bundle
      ? calculateBundlePriceSummary(bundle.sellingPrice, bundle.items)
      : null;
  });

  // =========================================================
  // Create and Edit State
  //
  // A single draft represents either a new bundle or an edit.
  // The associated sellable SKU is immutable during editing.
  // =========================================================

  readonly editorMode = signal<ProductBundleEditorMode | null>(null);
  readonly isCreateOpen = computed(() => this.editorMode() === 'create');
  readonly isEditOpen = computed(() => this.editorMode() === 'edit');
  readonly isEditorOpen = computed(() => this.editorMode() !== null);

  readonly selectedBundleVariant = signal<BundleVariantSummary | null>(null);
  readonly bundleForm = this.formBuilder.group({
    items: new FormArray<BundleItemForm>([], Validators.required)
  });
  readonly componentItems = this.bundleForm.controls.items;

  private readonly draftComponentValues = toSignal(
    this.componentItems.valueChanges.pipe(
      map(() => this.componentItems.getRawValue())
    ),
    { initialValue: this.componentItems.getRawValue() }
  );

  readonly editorPriceSummary = computed(() => {
    const variant = this.selectedBundleVariant();

    if (!variant) {
      return null;
    }

    const items = this.draftComponentValues().map(item => ({
      sellingPrice: item.variant.sellingPrice,
      quantity: item.quantity
    }));

    return calculateBundlePriceSummary(variant.sellingPrice, items);
  });

  readonly isSubmitted = signal(false);
  readonly requiresRefresh = signal(false);

  private readonly editRowVersion = signal<string | null>(null);
  private readonly editingBundleId = signal<number | null>(null);

  // =========================================================
  // Eligible Variant Lookup
  // =========================================================

  readonly selectionTypes = ProductBundleVariantSelectionType;
  readonly lookupType = signal<ProductBundleVariantSelectionType | null>(null);
  readonly isLookupOpen = computed(() => this.lookupType() !== null);
  readonly eligibleVariants = signal<EligibleProductBundleVariant[]>([]);
  readonly isLoadingEligibleVariants = signal(false);
  readonly lookupFailed = signal(false);
  readonly lookupSearch = signal('');
  readonly lookupPageNumber = signal(1);
  readonly lookupPageSize = signal(20);
  readonly lookupTotalCount = signal(0);
  readonly lookupTotalPages = signal(0);
  readonly hasPreviousLookupPage = computed(() => this.lookupPageNumber() > 1);
  readonly hasNextLookupPage = computed(() =>
    this.lookupPageNumber() < this.lookupTotalPages()
  );

  private readonly lookupSearchInput = new Subject<BundleSearchInput>();
  private lookupSearchVersion = 0;

  // =========================================================
  // Mutation and Confirmation State
  // =========================================================

  private readonly mutation = signal<ProductBundleMutation | null>(null);
  readonly isCreating = computed(() => this.mutation() === 'create');
  readonly isUpdating = computed(() => this.mutation() === 'update');
  readonly isChangingStatus = computed(() =>
    this.mutation() === 'activate' || this.mutation() === 'deactivate'
  );
  readonly isSaving = computed(() => this.mutation() !== null);

  readonly pendingStatus = signal<BundleStatusConfirmation | null>(null);
  readonly pendingDiscard = signal(false);
  readonly isStatusConfirmationOpen = computed(() => this.pendingStatus() !== null);
  readonly isConfirmationOpen = computed(() =>
    this.isStatusConfirmationOpen() || this.pendingDiscard()
  );

  readonly canEditSelected = computed(() => {
    const bundle = this.selectedBundle();
    return this.canView() && this.canUpdate() && !!bundle &&
      bundle.companyId === this.companyId() && !bundle.isActive &&
      !!bundle.rowVersion && !this.isLoadingBundleDetails() &&
      !this.isSaving() && !this.isEditorOpen() && !this.isConfirmationOpen();
  });

  readonly canChangeSelectedStatus = computed(() => {
    const bundle = this.selectedBundle();
    return this.canView() && !!bundle && bundle.companyId === this.companyId() &&
      !!bundle.rowVersion && !this.isLoadingBundleDetails() &&
      !this.isSaving() && !this.isEditorOpen() && !this.isConfirmationOpen() &&
      (bundle.isActive ? this.canDeactivate() : this.canActivate());
  });

  // =========================================================
  // Request Lifecycle
  // =========================================================

  private requestScope: BundleRequestScope | null = null;
  private readonly directoryRequest: BundleRequestSlot = { version: 0, subscription: null };
  private readonly detailsRequest: BundleRequestSlot = { version: 0, subscription: null };
  private readonly lookupRequest: BundleRequestSlot = { version: 0, subscription: null };
  private readonly mutationRequest: BundleRequestSlot = { version: 0, subscription: null };

  constructor() {
    this.searchInput
      .pipe(debounceTime(300), takeUntilDestroyed(this.destroyRef))
      .subscribe(({ scope, version }) => {
        if (this.isCurrentScope(scope) && version === this.searchInputVersion) {
          this.pageNumber.set(1);
          this.loadBundles();
        }
      });

    this.lookupSearchInput
      .pipe(debounceTime(300), takeUntilDestroyed(this.destroyRef))
      .subscribe(({ scope, version }) => {
        if (this.isCurrentScope(scope) && version === this.lookupSearchVersion) {
          this.lookupPageNumber.set(1);
          this.loadEligibleVariants();
        }
      });

    effect(() => {
      const companyId = this.companyId();
      const sessionGeneration = this.auth.sessionGenerationSignal();
      const initialized = this.workspaceContext.isInitialized();
      const authenticated = this.auth.isAuthenticated();
      const permissionStatus = this.permissionStatus();
      const permissionSignature = this.permissionSignature();
      const canView = this.canView();

      untracked(() => {
        this.resetForWorkspaceChange();

        if (
          !initialized || !authenticated || !canView ||
          permissionStatus !== 'ready' || !this.isValidId(companyId)
        ) {
          return;
        }

        this.requestScope = { companyId, sessionGeneration, permissionSignature };
        this.loadBundles();
      });
    });

    this.destroyRef.onDestroy(() => {
      this.requestScope = null;
      this.cancelAllRequests();
    });
  }

  // =========================================================
  // Directory
  // =========================================================

  loadBundles(): void {
    const scope = this.getScope();

    if (!scope) {
      return;
    }

    ++this.searchInputVersion;

    const requestedPage = this.pageNumber();
    const isActive = this.selectedIsActive();
    const query: ProductBundleListQuery = {
      search: this.searchTerm().trim() || undefined,
      isActive: isActive ?? undefined,
      includeInactive: isActive !== true,
      sortBy: this.sortBy(),
      sortDirection: this.sortDirection(),
      pageNumber: requestedPage,
      pageSize: this.pageSize()
    };

    this.isLoadingBundles.set(true);
    this.directoryFailed.set(false);

    this.runRequest(
      this.directoryRequest,
      scope,
      this.bundleService.getProductBundles(scope.companyId, query),
      result => {
        if (result.items.some(item =>
          item.companyId !== scope.companyId || !this.isValidId(item.id)
        )) {
          this.clearDirectory();
          this.directoryFailed.set(true);
          this.notificationService.error('Unable to verify the product bundle directory.');
          return;
        }

        if (result.totalPages > 0 && requestedPage > result.totalPages) {
          this.pageNumber.set(result.totalPages);
          this.loadBundles();
          return;
        }

        this.bundles.set(result.items);
        this.totalCount.set(result.totalCount);
        this.totalPages.set(result.totalPages);
        this.pageNumber.set(result.totalCount === 0 ? 1 : result.pageNumber);
        this.pageSize.set(result.pageSize);
      },
      error => {
        this.clearDirectory();
        this.directoryFailed.set(true);
        this.notifyError(error, 'Unable to load product bundles.', 'Product bundles unavailable');
      },
      () => this.isLoadingBundles.set(false)
    );
  }

  refreshDirectory(): void {
    if (this.isSaving() || this.isEditorOpen()) {
      return;
    }

    this.loadBundles();
  }

  refreshPermissions(): void {
    this.permissionService.refresh();
  }

  onSearchInput(value: string): void {
    const scope = this.getScope();
    if (!scope) return;

    this.searchTerm.set(value);
    this.searchInput.next({ scope, version: ++this.searchInputVersion });
  }

  searchBundles(): void {
    this.pageNumber.set(1);
    this.loadBundles();
  }

  filterByStatus(value: string): void {
    this.selectedIsActive.set(value === 'active' ? true : value === 'inactive' ? false : null);
    this.pageNumber.set(1);
    this.loadBundles();
  }

  sortBundles(column: ProductBundleSortBy): void {
    if (this.sortBy() === column) {
      this.sortDirection.update(value => value === 'asc' ? 'desc' : 'asc');
    } else {
      this.sortBy.set(column);
      this.sortDirection.set('asc');
    }

    this.pageNumber.set(1);
    this.loadBundles();
  }

  changePageSize(value: string | number): void {
    const size = Number(value);
    if (!this.pageSizeOptions.some(option => option === size)) return;

    this.pageSize.set(size);
    this.pageNumber.set(1);
    this.loadBundles();
  }

  goToPage(page: number): void {
    if (!Number.isInteger(page) || page < 1 || page > this.totalPages() ||
        page === this.pageNumber() || this.isLoadingBundles()) return;

    this.pageNumber.set(page);
    this.loadBundles();
  }

  previousPage(): void {
    this.goToPage(this.pageNumber() - 1);
  }

  nextPage(): void {
    this.goToPage(this.pageNumber() + 1);
  }

  clearFilters(): void {
    this.searchTerm.set('');
    this.selectedIsActive.set(null);
    this.sortBy.set('name');
    this.sortDirection.set('asc');
    this.pageNumber.set(1);
    this.loadBundles();
  }

  // =========================================================
  // Details and Navigation
  // =========================================================

  openBundle(bundle: ProductBundle): void {
    const scope = this.getScope();
    if (!scope || bundle.companyId !== scope.companyId ||
        !this.isValidId(bundle.id) || this.isSaving() ||
        this.isEditorOpen() || this.isConfirmationOpen()) return;

    this.loadBundleDetails(bundle.id);
  }

  refreshBundleDetails(): void {
    const id = this.selectedBundleId();
    if (this.isValidId(id) && !this.isSaving() && !this.isEditorOpen() &&
        !this.isConfirmationOpen()) {
      this.loadBundleDetails(id);
    }
  }

  showDirectory(): void {
    if (this.isSaving() || this.isEditorOpen() || this.isConfirmationOpen()) return;

    this.cancelRequest(this.detailsRequest);
    this.selectedBundle.set(null);
    this.selectedBundleId.set(null);
    this.detailsFailed.set(false);
    this.isLoadingBundleDetails.set(false);
    this.activeView.set('directory');
  }

  private loadBundleDetails(bundleId: number): void {
    const scope = this.getScope();
    if (!scope || !this.isValidId(bundleId)) return;

    this.selectedBundleId.set(bundleId);
    this.selectedBundle.set(null);
    this.activeView.set('details');
    this.isLoadingBundleDetails.set(true);
    this.detailsFailed.set(false);

    this.runRequest(
      this.detailsRequest,
      scope,
      this.bundleService.getProductBundleById(scope.companyId, bundleId),
      bundle => {
        if (bundle.companyId !== scope.companyId || bundle.id !== bundleId) {
          this.detailsFailed.set(true);
          this.notificationService.error('Unable to verify the requested product bundle.');
          return;
        }

        this.selectedBundle.set(bundle);
      },
      error => {
        this.detailsFailed.set(true);
        this.notifyError(error, 'Unable to load product bundle details.', 'Bundle details unavailable');
      },
      () => this.isLoadingBundleDetails.set(false)
    );
  }

  // =========================================================
  // Create and Edit
  // =========================================================

  openCreateBundle(): void {
    if (!this.getScope() || !this.canCreate() || this.isSaving() ||
        this.isEditorOpen() || this.isConfirmationOpen()) return;

    this.resetEditor();
    this.editorMode.set('create');
    this.openVariantLookup(ProductBundleVariantSelectionType.Bundle);
  }

  openEditBundle(): void {
    const bundle = this.selectedBundle();
    if (!this.getScope() || !bundle || !this.canEditSelected()) return;

    this.resetEditor();
    this.editorMode.set('edit');
    this.editingBundleId.set(bundle.id);
    this.editRowVersion.set(bundle.rowVersion);
    this.selectedBundleVariant.set({
      productVariantId: bundle.productVariantId,
      productId: bundle.productId,
      productCode: bundle.productCode,
      productName: bundle.productName,
      sku: bundle.sku,
      sellingPrice: bundle.sellingPrice
    });

    for (const item of bundle.items) {
      this.componentItems.push(this.createItemForm({
        productVariantId: item.componentProductVariantId,
        productId: item.productId,
        productCode: item.productCode,
        productName: item.productName,
        sku: item.sku,
        sellingPrice: item.sellingPrice,
        unitOfMeasureId: item.unitOfMeasureId,
        unitOfMeasureName: item.unitOfMeasureName,
        unitOfMeasureSymbol: item.unitOfMeasureSymbol,
        isProductActive: item.isProductActive,
        isProductVariantActive: item.isProductVariantActive,
        isUnitOfMeasureActive: item.isUnitOfMeasureActive
      }, String(item.quantity)));
    }

    this.bundleForm.markAsPristine();
    this.bundleForm.markAsUntouched();
  }

  closeEditor(): void {
    if (!this.isEditorOpen() || this.isSaving() || this.isConfirmationOpen()) return;

    if (this.bundleForm.dirty) {
      this.pendingDiscard.set(true);
      return;
    }

    this.discardEditor();
  }

  cancelDiscard(): void {
    this.pendingDiscard.set(false);
  }

  confirmDiscard(): void {
    if (!this.pendingDiscard() || this.isSaving()) return;
    this.discardEditor();
  }

  private discardEditor(): void {
    const refresh = this.requiresRefresh();
    const editedId = this.editingBundleId();
    this.resetEditor();

    if (refresh || this.isValidId(editedId)) {
      this.loadBundles();
      if (this.isValidId(editedId)) this.loadBundleDetails(editedId);
    }
  }

  // =========================================================
  // Variant Selection
  // =========================================================

  openVariantLookup(type: ProductBundleVariantSelectionType): void {
    if (!this.canModifyDraft() || this.isConfirmationOpen()) return;

    if (type === ProductBundleVariantSelectionType.Bundle) {
      if (!this.isCreateOpen()) return;
      if (this.componentItems.length > 0) {
        this.notificationService.warning('Remove the selected component products before changing the bundle product.');
        return;
      }
    } else if (type === ProductBundleVariantSelectionType.Component) {
      if (!this.selectedBundleVariant()) {
        this.notificationService.info('Select the bundle product before adding component products.');
        return;
      }
    } else {
      return;
    }

    this.resetLookup();
    this.lookupType.set(type);
    this.loadEligibleVariants();
  }

  closeVariantLookup(): void {
    if (!this.isSaving()) this.resetLookup();
  }

  onLookupSearchInput(value: string): void {
    const scope = this.getScope();
    if (!scope || !this.isLookupOpen() || !this.canModifyDraft()) return;

    this.lookupSearch.set(value);
    this.cancelRequest(this.lookupRequest);
    this.eligibleVariants.set([]);
    this.isLoadingEligibleVariants.set(true);
    this.lookupSearchInput.next({ scope, version: ++this.lookupSearchVersion });
  }

  searchEligibleVariants(): void {
    this.lookupPageNumber.set(1);
    this.loadEligibleVariants();
  }

  loadEligibleVariants(): void {
    const scope = this.getScope();
    const type = this.lookupType();
    if (!scope || type === null || !this.canModifyDraft()) return;

    ++this.lookupSearchVersion;

    const query: EligibleProductBundleVariantListQuery = {
      selectionType: type,
      search: this.lookupSearch().trim() || undefined,
      pageNumber: this.lookupPageNumber(),
      pageSize: this.lookupPageSize()
    };

    if (type === ProductBundleVariantSelectionType.Component) {
      if (this.isEditOpen()) {
        const id = this.editingBundleId();
        if (!this.isValidId(id)) return;
        query.bundleId = id;
      } else {
        const id = this.selectedBundleVariant()?.productVariantId ?? null;
        if (!this.isValidId(id)) return;
        query.bundleProductVariantId = id;
      }
    }

    this.isLoadingEligibleVariants.set(true);
    this.lookupFailed.set(false);
    this.eligibleVariants.set([]);

    this.runRequest(
      this.lookupRequest,
      scope,
      this.bundleService.getEligibleVariants(scope.companyId, query),
      result => {
        if (result.totalPages > 0 && this.lookupPageNumber() > result.totalPages) {
          this.lookupPageNumber.set(result.totalPages);
          this.loadEligibleVariants();
          return;
        }

        this.eligibleVariants.set(result.items);
        this.lookupTotalCount.set(result.totalCount);
        this.lookupTotalPages.set(result.totalPages);
        this.lookupPageNumber.set(result.totalCount === 0 ? 1 : result.pageNumber);
        this.lookupPageSize.set(result.pageSize);
      },
      error => {
        this.eligibleVariants.set([]);
        this.lookupTotalCount.set(0);
        this.lookupTotalPages.set(0);
        this.lookupFailed.set(true);
        this.notifyError(error, 'Unable to load eligible product variants.', 'Variant search failed');
      },
      () => this.isLoadingEligibleVariants.set(false)
    );
  }

  goToLookupPage(page: number): void {
    if (!Number.isInteger(page) || page < 1 || page > this.lookupTotalPages() ||
        page === this.lookupPageNumber() || this.isLoadingEligibleVariants()) return;

    this.lookupPageNumber.set(page);
    this.loadEligibleVariants();
  }

  previousLookupPage(): void {
    this.goToLookupPage(this.lookupPageNumber() - 1);
  }

  nextLookupPage(): void {
    this.goToLookupPage(this.lookupPageNumber() + 1);
  }

  isComponentSelected(variantId: number): boolean {
    return this.componentItems.controls.some(
      item => item.controls.variant.value.productVariantId === variantId
    );
  }

  selectEligibleVariant(variant: EligibleProductBundleVariant): void {
    const type = this.lookupType();
    if (!this.canModifyDraft() || type === null || this.isConfirmationOpen() ||
        this.isLoadingEligibleVariants() || this.lookupFailed()) return;

    const selected = this.eligibleVariants().find(
      item => item.productVariantId === variant.productVariantId
    );
    if (!selected || !this.isValidId(selected.productVariantId)) return;

    if (type === ProductBundleVariantSelectionType.Bundle) {
      if (!this.isCreateOpen() || this.componentItems.length > 0) return;

      this.selectedBundleVariant.set(selected);
      this.bundleForm.markAsDirty();
      this.resetLookup();
      return;
    }

    if (selected.productVariantId === this.selectedBundleVariant()?.productVariantId ||
        this.isComponentSelected(selected.productVariantId)) {
      this.notificationService.info('This product variant is already selected or is the bundle product.');
      return;
    }

    if (!selected.isUnitOfMeasureActive) {
      this.notificationService.warning('The component unit of measurement is inactive.');
      return;
    }

    this.componentItems.push(this.createItemForm({
      productVariantId: selected.productVariantId,
      productId: selected.productId,
      productCode: selected.productCode,
      productName: selected.productName,
      sku: selected.sku,
      sellingPrice: selected.sellingPrice,
      unitOfMeasureId: selected.unitOfMeasureId,
      unitOfMeasureName: selected.unitOfMeasureName,
      unitOfMeasureSymbol: selected.unitOfMeasureSymbol,
      isProductActive: true,
      isProductVariantActive: true,
      isUnitOfMeasureActive: selected.isUnitOfMeasureActive
    }, '1'));

    this.bundleForm.markAsDirty();
    // Keep the lookup open so several components can be selected quickly.
  }

  removeComponent(index: number): void {
    if (!this.canModifyDraft() || this.isConfirmationOpen() ||
        !Number.isInteger(index) || index < 0 || index >= this.componentItems.length) return;

    this.componentItems.removeAt(index);
    this.bundleForm.markAsDirty();
  }

  componentLineTotal(
    sellingPrice: number,
    quantity: string | number
  ): number | null {
    const minorUnits = getLineTotalMinorUnits(sellingPrice, quantity);

    return minorUnits === null ? null : Number(minorUnits) / 100;
  }

  private createItemForm(variant: BundleComponentSummary, quantity: string): BundleItemForm {
    return this.formBuilder.nonNullable.group({
      variant: this.formBuilder.nonNullable.control(variant),
      quantity: this.formBuilder.nonNullable.control(quantity, [
        Validators.required,
        bundleQuantityValidator
      ])
    });
  }

  // =========================================================
  // Save Bundle
  // =========================================================

  saveBundle(): void {
    const scope = this.getScope();
    const variant = this.selectedBundleVariant();
    if (!scope || !this.canModifyDraft() || this.isConfirmationOpen()) return;

    this.isSubmitted.set(true);
    this.bundleForm.markAllAsTouched();

    if (!variant || !this.isValidId(variant.productVariantId)) {
      this.notificationService.warning('Select the product that will be sold as the bundle.');
      return;
    }

    if (this.componentItems.length === 0) {
      this.notificationService.warning('Add at least one component to the bundle.');
      return;
    }

    const items = this.buildItems(variant.productVariantId);
    if (this.bundleForm.invalid || !items) {
      this.notificationService.warning('Review the component quantities and selections before saving.');
      return;
    }

    this.resetLookup();

    if (this.isCreateOpen() && this.canCreate()) {
      const request: CreateProductBundleRequest = {
        productVariantId: variant.productVariantId,
        items
      };

      this.executeMutation(scope, 'create', this.bundleService.createProductBundle(scope.companyId, request));
      return;
    }

    const id = this.editingBundleId();
    const rowVersion = this.editRowVersion();
    const bundle = this.selectedBundle();

    if (!this.isEditOpen() || !this.canUpdate() || !this.isValidId(id) || !rowVersion ||
        !bundle || bundle.isActive || bundle.id !== id || bundle.companyId !== scope.companyId ||
        bundle.rowVersion !== rowVersion) return;

    const request: UpdateProductBundleRequest = { items, rowVersion };
    this.executeMutation(scope, 'update', this.bundleService.updateProductBundle(scope.companyId, id, request), id);
  }

  private buildItems(parentVariantId: number): ProductBundleItemInput[] | null {
    const items: ProductBundleItemInput[] = [];
    const seen = new Set<number>();

    for (const control of this.componentItems.controls) {
      const { variant, quantity } = control.getRawValue();
      const id = variant.productVariantId;
      const parsedQuantity = parseBundleQuantity(quantity);

      if (!this.isValidId(id) || id === parentVariantId || seen.has(id) || parsedQuantity === null) {
        return null;
      }

      seen.add(id);
      items.push({ componentProductVariantId: id, quantity: parsedQuantity });
    }

    return items;
  }

  // =========================================================
  // Status Confirmation
  // =========================================================

  openStatusConfirmation(): void {
    const bundle = this.selectedBundle();
    if (!this.getScope() || !bundle || !this.canChangeSelectedStatus()) return;

    this.pendingStatus.set({
      bundleId: bundle.id,
      productName: bundle.productName,
      sku: bundle.sku,
      isActive: !bundle.isActive,
      rowVersion: bundle.rowVersion
    });
  }

  cancelStatusConfirmation(): void {
    if (!this.isChangingStatus()) this.pendingStatus.set(null);
  }

  confirmStatusChange(): void {
    const scope = this.getScope();
    const pending = this.pendingStatus();
    const bundle = this.selectedBundle();

    if (!scope || !pending || !bundle || this.isSaving() || this.isEditorOpen() ||
        bundle.companyId !== scope.companyId || bundle.id !== pending.bundleId ||
        bundle.rowVersion !== pending.rowVersion || bundle.isActive === pending.isActive ||
        !(pending.isActive ? this.canActivate() : this.canDeactivate())) return;

    const request: ChangeProductBundleStatusRequest = { rowVersion: pending.rowVersion };

    const operation = pending.isActive
      ? this.bundleService.activateProductBundle(scope.companyId, bundle.id, request)
      : this.bundleService.deactivateProductBundle(scope.companyId, bundle.id, request);

    this.executeMutation(scope, pending.isActive ? 'activate' : 'deactivate', operation, bundle.id);
  }

  // =========================================================
  // Mutation Execution
  //
  // Reload the authoritative details after a successful write.
  // Never merge a new RowVersion into stale component data.
  // =========================================================

  private executeMutation(
    scope: BundleRequestScope,
    type: ProductBundleMutation,
    operation: Observable<{ id: number; companyId: number }>,
    expectedId?: number
  ): void {
    if (!this.isCurrentScope(scope) || this.isSaving()) return;

    this.mutation.set(type);
    const isEditorMutation = type === 'create' || type === 'update';
    if (isEditorMutation) this.bundleForm.disable();

    this.runRequest(
      this.mutationRequest,
      scope,
      operation,
      result => {
        if (result.companyId !== scope.companyId || !this.isValidId(result.id) ||
            (expectedId !== undefined && result.id !== expectedId)) {
          this.handleUnconfirmedMutation(isEditorMutation, expectedId);
          return;
        }

        const message = {
          create: 'Product bundle created successfully. Activate it when it is ready for use.',
          update: 'Product bundle updated successfully.',
          activate: 'Product bundle activated successfully.',
          deactivate: 'Product bundle deactivated successfully.'
        }[type];

        this.pendingStatus.set(null);
        this.resetEditor();
        this.notificationService.success(message, { title: 'Product bundles' });

        if (type === 'create') {
          // New bundles are inactive. Ensure the directory includes them.
          this.searchTerm.set('');
          this.selectedIsActive.set(null);
          this.pageNumber.set(1);
        }

        this.loadBundles();
        this.loadBundleDetails(result.id);
      },
      error => {
        if (error.status === 0 || error.status >= 500) {
          this.handleUnconfirmedMutation(isEditorMutation, expectedId);
          return;
        }

        this.pendingStatus.set(null);
        this.notifyError(error, 'Unable to complete the product bundle operation.', 'Product bundle operation failed');

        if (!isEditorMutation && (error.status === 404 || error.status === 409)) {
          this.loadBundles();
          if (expectedId !== undefined && this.isValidId(expectedId)) {
            this.loadBundleDetails(expectedId);
          }
        }
      },
      () => {
        this.mutation.set(null);
        if (isEditorMutation) this.bundleForm.enable();
      }
    );
  }

  private handleUnconfirmedMutation(isEditorMutation: boolean, expectedId?: number): void {
    this.pendingStatus.set(null);
    this.notificationService.warning(
      'The server did not confirm the outcome. Refresh and verify the bundle before retrying.',
      { title: 'Operation outcome unconfirmed' }
    );

    if (isEditorMutation) {
      // Preserve the draft, but prevent a potentially duplicate submission.
      this.requiresRefresh.set(true);
      return;
    }

    this.loadBundles();
    if (expectedId !== undefined && this.isValidId(expectedId)) this.loadBundleDetails(expectedId);
  }

  // =========================================================
  // Workspace Reset and Request Cancellation
  // =========================================================

  private resetForWorkspaceChange(): void {
    this.requestScope = null;
    this.cancelAllRequests();
    this.mutation.set(null);
    this.resetEditor();
    this.pendingStatus.set(null);

    this.activeView.set('directory');
    this.selectedBundle.set(null);
    this.selectedBundleId.set(null);
    this.isLoadingBundleDetails.set(false);
    this.detailsFailed.set(false);

    this.searchTerm.set('');
    this.selectedIsActive.set(null);
    this.sortBy.set('name');
    this.sortDirection.set('asc');
    this.pageNumber.set(1);
    this.pageSize.set(20);
    this.clearDirectory();
    this.isLoadingBundles.set(false);
    this.directoryFailed.set(false);
  }

  private resetEditor(): void {
    this.resetLookup();
    this.pendingDiscard.set(false);
    this.editorMode.set(null);
    this.editingBundleId.set(null);
    this.editRowVersion.set(null);
    this.selectedBundleVariant.set(null);
    this.componentItems.clear();
    this.bundleForm.enable();
    this.bundleForm.markAsPristine();
    this.bundleForm.markAsUntouched();
    this.isSubmitted.set(false);
    this.requiresRefresh.set(false);
  }

  private resetLookup(): void {
    this.cancelRequest(this.lookupRequest);
    ++this.lookupSearchVersion;
    this.lookupType.set(null);
    this.eligibleVariants.set([]);
    this.lookupSearch.set('');
    this.lookupPageNumber.set(1);
    this.lookupPageSize.set(20);
    this.lookupTotalCount.set(0);
    this.lookupTotalPages.set(0);
    this.lookupFailed.set(false);
    this.isLoadingEligibleVariants.set(false);
  }

  private clearDirectory(): void {
    this.bundles.set([]);
    this.totalCount.set(0);
    this.totalPages.set(0);
  }

  private cancelAllRequests(): void {
    ++this.searchInputVersion;
    ++this.lookupSearchVersion;
    this.cancelRequest(this.directoryRequest);
    this.cancelRequest(this.detailsRequest);
    this.cancelRequest(this.lookupRequest);
    this.cancelRequest(this.mutationRequest);
  }

  private cancelRequest(slot: BundleRequestSlot): void {
    ++slot.version;
    slot.subscription?.unsubscribe();
    slot.subscription = null;
  }

  private runRequest<T>(
    slot: BundleRequestSlot,
    scope: BundleRequestScope,
    operation: Observable<T>,
    onSuccess: (result: T) => void,
    onError: (error: HttpErrorResponse) => void,
    onFinished: () => void
  ): void {
    this.cancelRequest(slot);
    const version = slot.version;
    const subscription = new Subscription();
    slot.subscription = subscription;

    const isCurrent = () => version === slot.version && this.isCurrentScope(scope);

    subscription.add(operation
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => {
          if (isCurrent()) {
            slot.subscription = null;
            onFinished();
          }
        })
      )
      .subscribe({
        next: result => {
          if (isCurrent()) onSuccess(result);
        },
        error: (error: HttpErrorResponse) => {
          if (isCurrent()) onError(error);
        }
      }));
  }

  // =========================================================
  // Utilities
  // =========================================================

  private getScope(): BundleRequestScope | null {
    const scope = this.requestScope;
    return scope && this.isCurrentScope(scope) ? scope : null;
  }

  private isCurrentScope(scope: BundleRequestScope): boolean {
    return this.requestScope === scope &&
      this.companyId() === scope.companyId &&
      this.auth.getSessionGeneration() === scope.sessionGeneration &&
      this.auth.isAuthenticated() && this.workspaceContext.isInitialized() &&
      this.permissionStatus() === 'ready' && this.canView() &&
      this.permissionSignature() === scope.permissionSignature;
  }

  private canModifyDraft(): boolean {
    return !!this.getScope() && !this.isSaving() && !this.requiresRefresh() &&
      (this.isCreateOpen() ? this.canCreate() : this.isEditOpen() && this.canUpdate());
  }

  private isValidId(value: number | null): value is number {
    return value !== null && Number.isSafeInteger(value) && value > 0;
  }

  private notifyError(error: HttpErrorResponse, fallback: string, title: string): void {
    this.notificationService.error(this.getErrorMessage(error, fallback), { title });
  }

  private getErrorMessage(error: HttpErrorResponse, fallback: string): string {
    if (error.status === 0) {
      return 'Unable to connect to the server. Check your connection.';
    }

    if (error.status === 401 || error.status === 403) {
      return 'You do not have permission to perform this action.';
    }

    if (error.status === 400 || error.status === 404 || error.status === 409) {
      const body: unknown = error.error;
      if (typeof body === 'object' && body !== null && 'message' in body &&
          typeof body.message === 'string' && body.message.trim()) {
        return body.message.trim();
      }

      if (error.status === 400) return 'Invalid request. Review the information and try again.';
      if (error.status === 404) return 'The requested company or product bundle was not found.';
      return 'The bundle has changed or conflicts with another record. Refresh and try again.';
    }

    return fallback;
  }
}